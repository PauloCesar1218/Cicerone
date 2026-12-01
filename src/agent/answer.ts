import { z } from "zod";

import type { FileCheck } from "../protocol/file-check.ts";
import type { EvidenceLedger } from "./ledger.ts";
import type { ModelTool } from "./model.ts";

/** Ferramenta com que o modelo entrega a resposta final. Não faz parte do servidor MCP. */
export const ANSWER_TOOL_NAME = "responder";

/**
 * Parte mínima das linhas citadas que precisa ter sido entregue ao modelo para
 * a citação ser marcada como verificada, em porcentagem.
 */
export const MIN_VERIFIED_COVERAGE_PERCENT = 80;

const CitationSchema = z.object({
  path: z.string().min(1).describe("Caminho relativo à raiz do repositório."),
  start_line: z.number().int().min(1).describe("Primeira linha citada."),
  end_line: z.number().int().min(1).describe("Última linha citada, inclusive."),
});

const ClaimSchema = z.object({
  text: z.string().min(1).describe("Uma afirmação, em português."),
  citations: z.array(CitationSchema).describe("Onde a afirmação está comprovada."),
});

export const AnswerInputSchema = z.object({
  abstain: z.boolean().describe("true quando não há evidência suficiente para responder."),
  reason: z.string().optional().describe("Quando abstain é true: o que faltou, em português."),
  claims: z.array(ClaimSchema).describe("As afirmações da resposta. Vazio quando abstain é true."),
});

export type AnswerInput = z.infer<typeof AnswerInputSchema>;

export const answerTool: ModelTool = {
  name: ANSWER_TOOL_NAME,
  description:
    "Entrega a resposta final e encerra a conversa. Divida a resposta em afirmações e cite, " +
    "em cada uma, linhas que as ferramentas mostraram nesta conversa. Um programa confere cada " +
    "citação no disco e contra o que foi mostrado: citações de linhas que você não viu não " +
    "contam, e uma afirmação sem nenhuma citação verificada é descartada. Sem evidência " +
    "suficiente, use abstain.",
  input_schema: z.toJSONSchema(AnswerInputSchema) as ModelTool["input_schema"],
};

/**
 * Estado de uma citação depois da conferência, feita só por código:
 *
 * - "invalid": o caminho não pôde ser verificado pelas ferramentas, as linhas
 *   passam do fim do arquivo, ou o intervalo está invertido. "Não verificável"
 *   não quer dizer inexistente: a conferência não distingue um arquivo que não
 *   existe de um que as ferramentas se recusam a ler.
 * - "not_read": o arquivo e as linhas existem, mas menos de 80% das linhas
 *   citadas foram entregues ao modelo.
 * - "verified": o arquivo e as linhas existem e pelo menos 80% das linhas
 *   citadas foram entregues ao modelo.
 */
export type CitationState = "verified" | "not_read" | "invalid";

export type InvalidReason =
  | "inverted_range"
  | "file_unavailable"
  | "lines_out_of_range"
  /** A conferência no disco falhou. Sem ela, a citação não pode ser dada como válida. */
  | "check_failed";

export interface CheckedCitation {
  readonly path: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly state: CitationState;
  /** Total de linhas citadas. */
  readonly citedLines: number;
  /**
   * Linhas citadas que foram entregues ao modelo nesta execução, segundo o
   * livro de evidências. Vale também para citações inválidas: um arquivo
   * apagado ou encurtado depois da leitura continua tendo sido entregue.
   *
   * `undefined` quando a contagem não se aplica ou não pode ser conhecida: o
   * intervalo está invertido, ou o servidor não confirmou o caminho e o livro
   * de evidências não tem nenhuma linha sob o caminho como foi citado.
   */
  readonly deliveredLines: number | undefined;
  /** Por que a citação é inválida. Só tem valor no estado "invalid". */
  readonly invalidReason: InvalidReason | undefined;
  /** Linhas que o arquivo tem no disco, quando ele pôde ser conferido. */
  readonly fileLineCount: number | undefined;
}

export interface CheckedClaim {
  readonly text: string;
  readonly citations: readonly CheckedCitation[];
}

export type AbstentionCause =
  /** O próprio modelo declarou não ter evidência. */
  | "model"
  /** Nenhuma afirmação tinha citação verificada. */
  | "no_verified_citations"
  | "step_limit"
  /** O modelo não usou a ferramenta de resposta. */
  | "no_structured_answer"
  /** A resposta do modelo foi cortada por tamanho. */
  | "truncated"
  /** O modelo se recusou a responder. */
  | "refusal";

export type AgentOutcome =
  | {
      readonly kind: "answer";
      /** Afirmações com pelo menos uma citação verificada. */
      readonly claims: readonly CheckedClaim[];
      /** Afirmações sem nenhuma citação verificada. Não fazem parte da resposta. */
      readonly discarded: readonly CheckedClaim[];
    }
  | {
      readonly kind: "abstention";
      readonly cause: AbstentionCause;
      readonly reason: string;
      readonly discarded: readonly CheckedClaim[];
    };

export function abstention(cause: AbstentionCause, reason: string): AgentOutcome {
  return { kind: "abstention", cause, reason, discarded: [] };
}

/** Confere um arquivo no disco. No agente, quem responde é o servidor MCP. */
export type FileChecker = (path: string) => Promise<FileCheck>;

/**
 * Confere cada citação da resposta, sem usar nenhum modelo.
 *
 * Primeiro valida no disco o arquivo e as linhas; depois mede, no livro de
 * evidências, que parte das linhas citadas foi entregue ao modelo. Uma
 * afirmação entra na resposta quando tem pelo menos uma citação verificada.
 * Sem nenhuma afirmação assim, o resultado é uma abstenção.
 *
 * Isso prova que a citação existe e foi lida, não que ela sustenta a afirmação.
 */
export async function verifyAnswer(
  input: AnswerInput,
  ledger: EvidenceLedger,
  checkFile: FileChecker,
): Promise<AgentOutcome> {
  if (input.abstain) {
    return abstention("model", input.reason?.trim() || "O modelo não encontrou evidência suficiente.");
  }

  // Cada arquivo é conferido uma vez, mesmo que seja citado várias vezes.
  const checks = new Map<string, Promise<FileCheck | undefined>>();
  const checkOnce = (path: string): Promise<FileCheck | undefined> => {
    let pending = checks.get(path);
    if (pending === undefined) {
      pending = checkFile(path).catch(() => undefined);
      checks.set(path, pending);
    }
    return pending;
  };

  const claims: CheckedClaim[] = [];
  const discarded: CheckedClaim[] = [];

  for (const claim of input.claims) {
    const citations: CheckedCitation[] = [];
    for (const cited of claim.citations) {
      citations.push(
        await checkCitation(
          { path: cited.path.replace(/^(\.\/)+/, ""), startLine: cited.start_line, endLine: cited.end_line },
          ledger,
          checkOnce,
        ),
      );
    }
    const checked = { text: claim.text, citations };
    if (citations.some((citation) => citation.state === "verified")) claims.push(checked);
    else discarded.push(checked);
  }

  if (claims.length === 0) {
    return {
      kind: "abstention",
      cause: "no_verified_citations",
      reason: "Nenhuma afirmação da resposta tinha citação verificada.",
      discarded,
    };
  }
  return { kind: "answer", claims, discarded };
}

async function checkCitation(
  cited: { readonly path: string; readonly startLine: number; readonly endLine: number },
  ledger: EvidenceLedger,
  checkOnce: (path: string) => Promise<FileCheck | undefined>,
): Promise<CheckedCitation> {
  const invalid = (
    reason: InvalidReason,
    deliveredLines: number | undefined,
    fileLineCount?: number,
  ): CheckedCitation => ({
    ...cited,
    state: "invalid",
    citedLines: Math.max(0, cited.endLine - cited.startLine + 1),
    deliveredLines,
    invalidReason: reason,
    fileLineCount,
  });

  // Sem um intervalo válido não há linhas a contar.
  if (cited.endLine < cited.startLine) return invalid("inverted_range", undefined);

  // 1. O arquivo e as linhas existem no disco, agora?
  const check = await checkOnce(cited.path);
  if (check === undefined || !check.available) {
    // O servidor não confirmou o caminho, então o livro de evidências é
    // consultado com o caminho como foi citado. Se há linhas sob ele, o modelo
    // as recebeu, e isso continua verdade mesmo que o arquivo tenha sido
    // apagado depois. Zero não é informado: o arquivo pode ter sido lido sob
    // outra forma do mesmo caminho, e o campo não deve afirmar o que não se sabe.
    const underCitedPath = ledger.deliveredLines(cited);
    return invalid(
      check === undefined ? "check_failed" : "file_unavailable",
      underCitedPath > 0 ? underCitedPath : undefined,
    );
  }

  // 2. Que parte das linhas citadas foi entregue ao modelo? O caminho usado é o
  // que o servidor devolve, igual ao das ferramentas de leitura.
  const citedLines = cited.endLine - cited.startLine + 1;
  const deliveredLines = ledger.deliveredLines({ ...cited, path: check.path });
  // Um arquivo encurtado depois da leitura torna a citação inválida, mas não
  // muda o que foi entregue: a contagem é a real.
  if (cited.endLine > check.lineCount) return invalid("lines_out_of_range", deliveredLines, check.lineCount);

  // Comparação com inteiros, para o limite de 80% ser exato.
  const enough = deliveredLines * 100 >= citedLines * MIN_VERIFIED_COVERAGE_PERCENT;

  return {
    ...cited,
    path: check.path,
    state: enough ? "verified" : "not_read",
    citedLines,
    deliveredLines,
    invalidReason: undefined,
    fileLineCount: check.lineCount,
  };
}

import { z } from "zod";

import type { EvidenceRange } from "../protocol/evidence.ts";
import type { EvidenceLedger } from "./ledger.ts";
import type { ModelTool } from "./model.ts";

/** Ferramenta com que o modelo entrega a resposta final. Não faz parte do servidor MCP. */
export const ANSWER_TOOL_NAME = "responder";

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
    "citação: as que apontam para linhas não mostradas são descartadas, e uma afirmação sem " +
    "nenhuma citação válida é descartada inteira. Sem evidência suficiente, use abstain.",
  input_schema: z.toJSONSchema(AnswerInputSchema) as ModelTool["input_schema"],
};

export interface VerifiedClaim {
  readonly text: string;
  readonly citations: readonly EvidenceRange[];
}

export interface RejectedCitation {
  readonly claim: string;
  readonly citation: EvidenceRange;
  readonly problem: "inverted_range" | "not_shown";
}

export type AbstentionCause =
  /** O próprio modelo declarou não ter evidência. */
  | "model"
  /** Nenhuma afirmação sobrou depois da conferência das citações. */
  | "no_valid_citations"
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
      readonly claims: readonly VerifiedClaim[];
      readonly rejected: readonly RejectedCitation[];
    }
  | {
      readonly kind: "abstention";
      readonly cause: AbstentionCause;
      readonly reason: string;
      readonly rejected: readonly RejectedCitation[];
    };

export function abstention(cause: AbstentionCause, reason: string): AgentOutcome {
  return { kind: "abstention", cause, reason, rejected: [] };
}

/**
 * Confere cada citação contra o que foi mostrado ao modelo nesta execução.
 *
 * Uma citação vale quando todas as suas linhas foram mostradas. Uma afirmação
 * vale quando sobra pelo menos uma citação válida. Sem afirmações válidas, o
 * resultado é uma abstenção.
 *
 * Isso prova que a citação existe e foi lida, não que ela sustenta a afirmação.
 */
export function verifyAnswer(input: AnswerInput, ledger: EvidenceLedger): AgentOutcome {
  if (input.abstain) {
    return abstention("model", input.reason?.trim() || "O modelo não encontrou evidência suficiente.");
  }

  const claims: VerifiedClaim[] = [];
  const rejected: RejectedCitation[] = [];

  for (const claim of input.claims) {
    const valid: EvidenceRange[] = [];
    for (const cited of claim.citations) {
      const citation: EvidenceRange = {
        path: cited.path.replace(/^(\.\/)+/, ""),
        startLine: cited.start_line,
        endLine: cited.end_line,
      };
      if (citation.endLine < citation.startLine) {
        rejected.push({ claim: claim.text, citation, problem: "inverted_range" });
      } else if (!ledger.covers(citation)) {
        rejected.push({ claim: claim.text, citation, problem: "not_shown" });
      } else {
        valid.push(citation);
      }
    }
    if (valid.length > 0) claims.push({ text: claim.text, citations: valid });
  }

  if (claims.length === 0) {
    return {
      kind: "abstention",
      cause: "no_valid_citations",
      reason: "Nenhuma afirmação da resposta tinha citação de linhas realmente lidas.",
      rejected,
    };
  }
  return { kind: "answer", claims, rejected };
}

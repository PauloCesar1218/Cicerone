import { MIN_VERIFIED_COVERAGE_PERCENT } from "./agent/answer.ts";
import type { CheckedCitation, CitationState } from "./agent/answer.ts";
import type { AgentRun, CallStatus } from "./agent/loop.ts";
import type { EvidenceRange } from "./protocol/evidence.ts";

// Textos em português usados tanto pela linha de comando quanto pela página
// web, para as duas mostrarem as etapas e as citações com as mesmas palavras.

export const CALL_STATUS_LABELS: Readonly<Record<CallStatus, string>> = {
  executed: "executada",
  failed: "executada, a ferramenta devolveu erro",
  skipped_parallel_limit: "não executada: limite de chamadas por rodada",
  omitted_round_chars: "resultado omitido: limite de caracteres por rodada",
  answer: "resposta final",
  invalid_answer: "resposta final com formato inválido, devolvida ao modelo",
  skipped_with_answer: "não executada: veio junto com a resposta final",
};

/** Ordem em que os estados aparecem. Cada citação é mostrada sob o rótulo do seu estado. */
export const CITATION_STATES: readonly { readonly state: CitationState; readonly label: string }[] = [
  { state: "verified", label: "verificada" },
  { state: "not_read", label: "não lida" },
  { state: "invalid", label: "inválida" },
];

/**
 * A regra do estado "verificada", mostrada junto de toda resposta. A segunda
 * frase diz o limite da regra: ela filtra o que não foi conferido, mas não
 * prova que as linhas citadas sustentam a afirmação.
 */
export const COVERAGE_RULE =
  `Verificada: arquivo e linhas existem no disco e pelo menos ${MIN_VERIFIED_COVERAGE_PERCENT}% das linhas citadas ` +
  "foram entregues ao modelo. É um filtro: não prova que as linhas sustentam a afirmação.";

const MAX_INPUT_PREVIEW = 120;

/** Entrada de uma chamada de ferramenta em uma linha curta. */
export function inputPreview(input: unknown): string {
  const text = JSON.stringify(input) ?? "";
  return text.length > MAX_INPUT_PREVIEW ? `${text.slice(0, MAX_INPUT_PREVIEW)}…` : text;
}

export function formatCitation(citation: EvidenceRange): string {
  return `${citation.path}:${citation.startLine}-${citation.endLine}`;
}

/** Por que a citação está no estado em que está. */
export function citationDetail(citation: CheckedCitation): string {
  switch (citation.invalidReason) {
    case "inverted_range":
      return "intervalo de linhas invertido";
    case "file_unavailable":
      // Não se afirma que o arquivo não existe. A conferência responde do mesmo
      // jeito para arquivo inexistente, de fora, credencial ou escondido.
      return "caminho não verificável pelas ferramentas";
    case "lines_out_of_range":
      return `o arquivo tem ${citation.fileLineCount ?? 0} linha(s)`;
    case "check_failed":
      return "não foi possível conferir o arquivo no disco";
    case undefined:
      // Sem motivo de invalidez, a contagem sempre existe.
      return `${citation.deliveredLines ?? 0} de ${citation.citedLines} linha(s) entregue(s) ao modelo`;
  }
}

/** Título de uma etapa. A etapa zero é a recuperação fixa da linha de base, feita sem o modelo. */
export function stepTitle(step: number): string {
  return step === 0 ? "Recuperação" : `Rodada ${step}`;
}

/** Rodadas usadas e tokens gastos, em uma linha. */
export function usageLine(run: AgentRun): string {
  const modelRounds = run.steps.filter((step) => step.step >= 1).length;
  return (
    `Rodadas: ${modelRounds} de ${run.limits.maxSteps} | ` +
    `Tokens: ${run.usage.inputTokens} de entrada, ${run.usage.outputTokens} de saída`
  );
}

/** Quantas citações há em cada estado, em uma frase. */
export function citationCounts(citations: readonly CheckedCitation[]): string {
  return CITATION_STATES.map(({ state, label }) => {
    const count = citations.filter((citation) => citation.state === state).length;
    return `${count} ${label}${count === 1 ? "" : "s"}`;
  }).join(", ");
}

/** Linhas e arquivos do livro de evidências. */
export function ledgerSize(delivered: readonly EvidenceRange[]): { readonly lines: number; readonly files: number } {
  return {
    lines: delivered.reduce((sum, range) => sum + range.endLine - range.startLine + 1, 0),
    files: new Set(delivered.map((range) => range.path)).size,
  };
}

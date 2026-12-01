import type { CheckedCitation, CheckedClaim } from "../agent/answer.ts";
import type { DeliveredLine } from "../agent/ledger.ts";
import type { AgentRun, StepRecord } from "../agent/loop.ts";
import {
  CALL_STATUS_LABELS,
  citationCounts,
  citationDetail,
  COVERAGE_RULE,
  formatCitation,
  inputPreview,
  ledgerSize,
  stepTitle,
  usageLine,
} from "../presentation.ts";
import type { CitationDto, ClaimDto, ResultEvent, SnippetLineDto, StepEvent } from "./protocol.ts";

/** Quantas citações verificadas recebem as linhas citadas, para a página não crescer sem limite. */
const MAX_SNIPPETS = 12;
const MAX_SNIPPET_LINES = 30;

export function toStepEvent(step: StepRecord): StepEvent {
  return {
    type: "step",
    step: step.step,
    title: stepTitle(step.step),
    calls: step.calls.map((call) => ({
      name: call.name,
      input: inputPreview(call.input),
      status: CALL_STATUS_LABELS[call.status],
    })),
  };
}

/**
 * Monta o resultado para a página. As linhas das citações verificadas vêm do
 * livro de evidências: são o texto que o modelo recebeu, e não uma nova
 * leitura do arquivo. Se o arquivo mudou depois, ou se uma linha citada não
 * chegou ao modelo (a regra aceita até 20% assim), a página mostra isso.
 */
export function toResultEvent(run: AgentRun): ResultEvent {
  const { outcome } = run;
  const accepted = outcome.kind === "answer" ? outcome.claims : [];
  const citations = [...accepted, ...outcome.discarded].flatMap((claim) => claim.citations);
  const ledger = ledgerSize(run.delivered);
  const delivered = indexDelivered(run.deliveredText);

  let snippetsLeft = MAX_SNIPPETS;
  const toClaim = (claim: CheckedClaim): ClaimDto => {
    const dtos: CitationDto[] = [];
    for (const citation of claim.citations) {
      let snippet: readonly SnippetLineDto[] = [];
      if (citation.state === "verified" && snippetsLeft > 0) {
        snippetsLeft -= 1;
        snippet = deliveredSnippet(citation, delivered);
      }
      dtos.push({
        reference: formatCitation(citation),
        state: citation.state,
        detail: citationDetail(citation),
        snippet,
      });
    }
    return { text: claim.text, citations: dtos };
  };

  const claims = accepted.map(toClaim);
  const discarded = outcome.discarded.map(toClaim);

  return {
    type: "result",
    kind: outcome.kind,
    abstentionReason: outcome.kind === "abstention" ? outcome.reason : "",
    claims,
    discarded,
    citationSummary: citations.length > 0 ? citationCounts(citations) : "",
    coverageRule: COVERAGE_RULE,
    ledger: `${ledger.lines} linha(s) entregue(s) ao modelo, em ${ledger.files} arquivo(s)`,
    usage: usageLine(run),
  };
}

/** Linhas entregues, por caminho e número de linha. */
function indexDelivered(lines: readonly DeliveredLine[]): ReadonlyMap<string, ReadonlyMap<number, DeliveredLine>> {
  const byPath = new Map<string, Map<number, DeliveredLine>>();
  for (const delivered of lines) {
    const inFile = byPath.get(delivered.path) ?? new Map<number, DeliveredLine>();
    inFile.set(delivered.line, delivered);
    byPath.set(delivered.path, inFile);
  }
  return byPath;
}

/**
 * As linhas citadas, como o modelo as recebeu. A citação verificada usa o
 * caminho confirmado pelo servidor, que é o mesmo das ferramentas de leitura.
 */
function deliveredSnippet(
  citation: CheckedCitation,
  delivered: ReadonlyMap<string, ReadonlyMap<number, DeliveredLine>>,
): SnippetLineDto[] {
  const inFile = delivered.get(citation.path);
  const end = Math.min(citation.endLine, citation.startLine + MAX_SNIPPET_LINES - 1);
  const snippet: SnippetLineDto[] = [];
  for (let line = citation.startLine; line <= end; line += 1) {
    const shown = inFile?.get(line);
    snippet.push({ line, text: shown?.text ?? null, varied: shown?.varied ?? false });
  }
  return snippet;
}

import type { AbstentionCause } from "../agent/answer.ts";
import type { AgentRun } from "../agent/loop.ts";
import { answerQuestion } from "../agent/strategy.ts";
import type { Strategy } from "../agent/strategy.ts";
import type { AgentLimits } from "../agent/limits.ts";
import type { ModelClient } from "../agent/model.ts";
import type { ToolHost } from "../agent/tool-host.ts";
import type { EvalQuestion, Gabarito } from "./gabarito.ts";
import { overlaps } from "./lexical.ts";

// Avaliação de respostas por métricas calculadas em código. Nenhum modelo
// julga as respostas: tudo é comparação com o gabarito.

export interface AnswerScore {
  readonly id: string;
  readonly kind: "answerable" | "trap";
  readonly abstained: boolean;
  readonly cause: AbstentionCause | undefined;
  /**
   * Respondível: respondeu, citou a evidência do gabarito em citação verificada
   * e a resposta contém um dos textos esperados. Armadilha: absteve-se.
   */
  readonly correct: boolean;
  /** Alguma citação verificada tem linha em comum com a evidência do gabarito. */
  readonly citesEvidence: boolean;
  /** A resposta contém pelo menos um dos textos esperados. */
  readonly containsExpected: boolean;
  readonly citations: { readonly verified: number; readonly notRead: number; readonly invalid: number };
  readonly modelCalls: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
}

export interface AnswersReport {
  readonly strategy: Strategy;
  readonly answerable: {
    readonly total: number;
    readonly correct: number;
    /** Respondeu em vez de se abster, certo ou errado. */
    readonly answered: number;
    readonly citesEvidence: number;
    readonly containsExpected: number;
  };
  readonly traps: {
    readonly total: number;
    /** Abstenções corretas. */
    readonly abstained: number;
    readonly lowOverlap: { readonly total: number; readonly abstained: number };
    readonly highOverlap: { readonly total: number; readonly abstained: number };
  };
  readonly citations: { readonly verified: number; readonly notRead: number; readonly invalid: number };
  readonly modelCalls: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly scores: readonly AnswerScore[];
}

export function scoreAnswer(question: EvalQuestion, run: AgentRun): AnswerScore {
  const { outcome } = run;
  const accepted = outcome.kind === "answer" ? outcome.claims : [];
  const allCitations = [...accepted, ...outcome.discarded].flatMap((claim) => claim.citations);
  const abstained = outcome.kind === "abstention";

  let citesEvidence = false;
  let containsExpected = false;
  if (question.kind === "answerable") {
    citesEvidence = accepted
      .flatMap((claim) => claim.citations)
      .some((citation) => citation.state === "verified" && question.evidence.some((gold) => overlaps(gold, citation)));
    const answerText = accepted.map((claim) => claim.text).join("\n");
    containsExpected = question.answerContainsAny.some((expected) => containsText(answerText, expected));
  }

  return {
    id: question.id,
    kind: question.kind,
    abstained,
    cause: outcome.kind === "abstention" ? outcome.cause : undefined,
    correct: question.kind === "trap" ? abstained : !abstained && citesEvidence && containsExpected,
    citesEvidence,
    containsExpected,
    citations: {
      verified: allCitations.filter((citation) => citation.state === "verified").length,
      notRead: allCitations.filter((citation) => citation.state === "not_read").length,
      invalid: allCitations.filter((citation) => citation.state === "invalid").length,
    },
    modelCalls: run.steps.filter((step) => step.step >= 1).length,
    inputTokens: run.usage.inputTokens,
    outputTokens: run.usage.outputTokens,
  };
}

export function summarize(
  strategy: Strategy,
  questions: readonly EvalQuestion[],
  scores: readonly AnswerScore[],
): AnswersReport {
  const answerable = scores.filter((score) => score.kind === "answerable");
  const traps = scores.filter((score) => score.kind === "trap");
  const count = (list: readonly AnswerScore[], test: (score: AnswerScore) => boolean): number =>
    list.filter(test).length;
  const sum = (pick: (score: AnswerScore) => number): number => scores.reduce((total, score) => total + pick(score), 0);

  const trapsWith = (overlap: "low" | "high"): { total: number; abstained: number } => {
    const ids = new Set(
      questions.filter((question) => question.kind === "trap" && question.lexicalOverlap === overlap).map((q) => q.id),
    );
    const group = traps.filter((score) => ids.has(score.id));
    return { total: group.length, abstained: count(group, (score) => score.abstained) };
  };

  return {
    strategy,
    answerable: {
      total: answerable.length,
      correct: count(answerable, (score) => score.correct),
      answered: count(answerable, (score) => !score.abstained),
      citesEvidence: count(answerable, (score) => score.citesEvidence),
      containsExpected: count(answerable, (score) => score.containsExpected),
    },
    traps: {
      total: traps.length,
      abstained: count(traps, (score) => score.abstained),
      lowOverlap: trapsWith("low"),
      highOverlap: trapsWith("high"),
    },
    citations: {
      verified: sum((score) => score.citations.verified),
      notRead: sum((score) => score.citations.notRead),
      invalid: sum((score) => score.citations.invalid),
    },
    modelCalls: sum((score) => score.modelCalls),
    inputTokens: sum((score) => score.inputTokens),
    outputTokens: sum((score) => score.outputTokens),
    scores,
  };
}

export interface AnswerEvaluationOptions {
  readonly gabarito: Gabarito;
  readonly strategy: Strategy;
  readonly model: ModelClient;
  /** Ferramentas já conectadas ao repositório de exemplo do gabarito. */
  readonly tools: ToolHost;
  readonly limits?: Partial<AgentLimits> | undefined;
  /** Chamada ao fim de cada pergunta, para mostrar o andamento. */
  readonly onScore?: ((score: AnswerScore) => void) | undefined;
}

/** Faz cada pergunta do gabarito pela estratégia escolhida e pontua as respostas. */
export async function evaluateAnswers(options: AnswerEvaluationOptions): Promise<AnswersReport> {
  const scores: AnswerScore[] = [];
  for (const question of options.gabarito.questions) {
    const run = await answerQuestion(options.strategy, {
      question: question.question,
      model: options.model,
      tools: options.tools,
      limits: options.limits,
    });
    const score = scoreAnswer(question, run);
    scores.push(score);
    options.onScore?.(score);
  }
  return summarize(options.strategy, options.gabarito.questions, scores);
}

/**
 * Diz se `text` contém `expected` como palavra ou expressão inteira, sem
 * diferenciar maiúsculas nem acentos. "3" não casa com "13".
 */
export function containsText(text: string, expected: string): boolean {
  const escaped = fold(expected).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "u").test(fold(text));
}

function fold(text: string): string {
  return text.normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase();
}

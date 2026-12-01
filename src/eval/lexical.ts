import { ensureIndex } from "../index/indexer.ts";
import { searchIndex } from "../index/search.ts";
import type { EvidenceRange } from "../protocol/evidence.ts";
import { Workspace } from "../workspace/workspace.ts";
import type { Gabarito } from "./gabarito.ts";

// Avaliação lexical: mede só a busca BM25, sem nenhum modelo.
//
// Para cada pergunta respondível, confere em que posição aparece o primeiro
// trecho que contém a evidência do gabarito. Para as armadilhas, mostra que a
// busca devolve trechos mesmo quando o repositório não tem a resposta.

export const DEFAULT_LEXICAL_K = 5;

export interface LexicalQuestionResult {
  readonly id: string;
  readonly kind: "answerable" | "trap";
  /** Posição, a partir de 1, do primeiro trecho com a evidência. `undefined` se não apareceu ou se é armadilha. */
  readonly rank: number | undefined;
  /** Quantos trechos a busca devolveu. */
  readonly hits: number;
  readonly topScore: number | undefined;
}

export interface LexicalReport {
  readonly k: number;
  readonly answerable: {
    readonly total: number;
    /** Perguntas cuja evidência apareceu no primeiro trecho, nos três primeiros e nos k primeiros. */
    readonly hitAt1: number;
    readonly hitAt3: number;
    readonly hitAtK: number;
    /** Média de 1/posição da evidência; zero quando ela não aparece. */
    readonly meanReciprocalRank: number;
  };
  readonly traps: {
    readonly total: number;
    /** Armadilhas para as quais a busca devolveu algum trecho. */
    readonly withHits: number;
  };
  readonly questions: readonly LexicalQuestionResult[];
}

export interface LexicalOptions {
  readonly cacheDir?: string | undefined;
  readonly k?: number | undefined;
}

export async function evaluateLexical(gabarito: Gabarito, options: LexicalOptions = {}): Promise<LexicalReport> {
  const k = options.k ?? DEFAULT_LEXICAL_K;
  const workspace = await Workspace.open(gabarito.corpusRoot);
  await ensureIndex(workspace, { cacheDir: options.cacheDir });

  const questions: LexicalQuestionResult[] = [];
  for (const question of gabarito.questions) {
    const { hits } = await searchIndex(workspace, question.question, { limit: k, cacheDir: options.cacheDir });
    const position =
      question.kind === "answerable"
        ? hits.findIndex((hit) => question.evidence.some((gold) => overlaps(gold, hit)))
        : -1;
    questions.push({
      id: question.id,
      kind: question.kind,
      rank: position === -1 ? undefined : position + 1,
      hits: hits.length,
      topScore: hits[0]?.score,
    });
  }

  const answerable = questions.filter((result) => result.kind === "answerable");
  const traps = questions.filter((result) => result.kind === "trap");
  const within = (limit: number): number =>
    answerable.filter((result) => result.rank !== undefined && result.rank <= limit).length;
  const reciprocalSum = answerable.reduce((sum, result) => sum + (result.rank === undefined ? 0 : 1 / result.rank), 0);

  return {
    k,
    answerable: {
      total: answerable.length,
      hitAt1: within(1),
      hitAt3: within(3),
      hitAtK: within(k),
      meanReciprocalRank: answerable.length === 0 ? 0 : reciprocalSum / answerable.length,
    },
    traps: { total: traps.length, withHits: traps.filter((result) => result.hits > 0).length },
    questions,
  };
}

/** Dois intervalos de linhas do mesmo arquivo com pelo menos uma linha em comum. */
export function overlaps(a: EvidenceRange, b: EvidenceRange): boolean {
  return a.path === b.path && a.startLine <= b.endLine && b.startLine <= a.endLine;
}

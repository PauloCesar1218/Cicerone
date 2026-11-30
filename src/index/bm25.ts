/** Saturação da frequência do termo. Valor usual na literatura. */
export const BM25_K1 = 1.2;
/** Peso da normalização pelo tamanho do trecho. Valor usual na literatura. */
export const BM25_B = 0.75;

export interface ChunkLocation {
  /** Posição do arquivo na lista de arquivos indexados. */
  readonly file: number;
  readonly startLine: number;
  readonly endLine: number;
}

export interface ChunkRef extends ChunkLocation {
  /** Quantidade de termos do trecho. */
  readonly length: number;
}

export interface Bm25Index {
  readonly chunks: readonly ChunkRef[];
  /** Para cada termo, pares consecutivos: número do trecho e frequência do termo nele. */
  readonly postings: ReadonlyMap<string, readonly number[]>;
}

export interface ScoredChunk {
  readonly chunk: number;
  readonly score: number;
}

export class Bm25Builder {
  readonly #chunks: ChunkRef[] = [];
  // Map, e não objeto simples: termos como "constructor" e "__proto__" são comuns em código.
  readonly #postings = new Map<string, number[]>();

  /** Acrescenta um trecho. Trechos sem termos não entram no índice. */
  add(location: ChunkLocation, tokens: readonly string[]): void {
    if (tokens.length === 0) return;

    const chunk = this.#chunks.length;
    this.#chunks.push({ ...location, length: tokens.length });

    const frequencies = new Map<string, number>();
    for (const token of tokens) frequencies.set(token, (frequencies.get(token) ?? 0) + 1);

    for (const [term, frequency] of frequencies) {
      let list = this.#postings.get(term);
      if (list === undefined) {
        list = [];
        this.#postings.set(term, list);
      }
      list.push(chunk, frequency);
    }
  }

  build(): Bm25Index {
    return { chunks: this.#chunks, postings: this.#postings };
  }
}

/**
 * Ordena os trechos pela pontuação BM25 para os termos da consulta.
 * Só devolve trechos que contêm pelo menos um termo. Empates são resolvidos
 * pela ordem de indexação, para o resultado ser sempre o mesmo.
 */
export function rank(index: Bm25Index, queryTerms: readonly string[]): ScoredChunk[] {
  const total = index.chunks.length;
  if (total === 0) return [];

  let totalLength = 0;
  for (const chunk of index.chunks) totalLength += chunk.length;
  const averageLength = totalLength / total;

  const scores = new Map<number, number>();
  for (const term of new Set(queryTerms)) {
    const list = index.postings.get(term);
    if (list === undefined) continue;

    const chunksWithTerm = list.length / 2;
    // Variante do IDF que nunca fica negativa, mesmo para termos muito comuns.
    const idf = Math.log(1 + (total - chunksWithTerm + 0.5) / (chunksWithTerm + 0.5));

    for (let position = 0; position + 1 < list.length; position += 2) {
      const chunk = list[position];
      const frequency = list[position + 1];
      const ref = chunk === undefined ? undefined : index.chunks[chunk];
      if (chunk === undefined || frequency === undefined || ref === undefined) continue;

      const lengthNorm = 1 - BM25_B + BM25_B * (ref.length / averageLength);
      const gain = (idf * frequency * (BM25_K1 + 1)) / (frequency + BM25_K1 * lengthNorm);
      scores.set(chunk, (scores.get(chunk) ?? 0) + gain);
    }
  }

  return [...scores]
    .map(([chunk, score]) => ({ chunk, score }))
    .sort((a, b) => b.score - a.score || a.chunk - b.chunk);
}

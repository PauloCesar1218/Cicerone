import { splitLines } from "../workspace/text-file.ts";

export interface Chunk {
  /** Primeira linha do trecho, contada a partir de 1. */
  readonly startLine: number;
  /** Última linha do trecho, inclusive. */
  readonly endLine: number;
  readonly text: string;
}

/** Divide o texto em trechos consecutivos, sem sobreposição, de até `linesPerChunk` linhas. */
export function chunkByLines(text: string, linesPerChunk: number): Chunk[] {
  const lines = splitLines(text);
  const chunks: Chunk[] = [];
  for (let start = 0; start < lines.length; start += linesPerChunk) {
    const slice = lines.slice(start, start + linesPerChunk);
    chunks.push({ startLine: start + 1, endLine: start + slice.length, text: slice.join("\n") });
  }
  return chunks;
}

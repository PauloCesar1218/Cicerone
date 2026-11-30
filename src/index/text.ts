import { createHash } from "node:crypto";

export interface Chunk {
  /** Primeira linha do trecho, contada a partir de 1. */
  readonly startLine: number;
  /** Última linha do trecho, inclusive. */
  readonly endLine: number;
  readonly text: string;
}

const BINARY_PROBE_BYTES = 8192;

/** Devolve o texto do arquivo, ou `undefined` se ele for binário ou não for UTF-8 válido. */
export function decodeText(bytes: Uint8Array): string | undefined {
  if (bytes.subarray(0, BINARY_PROBE_BYTES).includes(0)) return undefined;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

/** Identifica o conteúdo exato de um arquivo, para detectar mudanças depois da indexação. */
export function hashContent(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Divide o texto em linhas. Uma quebra de linha no fim do arquivo não cria uma linha extra. */
export function splitLines(text: string): string[] {
  const lines = text.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  return lines;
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

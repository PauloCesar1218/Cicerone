import { readFile } from "node:fs/promises";

import { confinePath } from "../repo/confinement.ts";
import type { RepoRoot } from "../repo/confinement.ts";
import { rank } from "./bm25.ts";
import { loadCache, resolveCacheDirectory } from "./cache.ts";
import type { IndexedFile } from "./cache.ts";
import { decodeText, hashContent, splitLines } from "./text.ts";
import { tokenize } from "./tokenize.ts";

export const DEFAULT_SEARCH_LIMIT = 10;

export interface SearchOptions {
  /** Quantidade máxima de trechos devolvidos. */
  readonly limit?: number | undefined;
  readonly cacheDir?: string | undefined;
}

export interface SearchHit {
  /** Caminho relativo à raiz do repositório. */
  readonly path: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly score: number;
  /** Linhas do trecho, lidas do arquivo no momento da busca. */
  readonly lines: readonly string[];
}

export interface SearchOutcome {
  readonly hits: readonly SearchHit[];
  /** Arquivos com trechos relevantes que mudaram desde a indexação e por isso foram omitidos. */
  readonly staleFiles: readonly string[];
  readonly indexedAt: string;
  readonly queryTerms: readonly string[];
}

/**
 * Busca no índice gravado por `buildIndex`. Não usa rede nem API de modelo.
 *
 * Um trecho só é devolvido se o arquivo ainda tem exatamente o conteúdo que foi
 * indexado. Assim, os números de linha devolvidos sempre correspondem ao arquivo atual.
 */
export async function searchIndex(
  root: RepoRoot,
  query: string,
  options: SearchOptions = {},
): Promise<SearchOutcome> {
  const limit = options.limit ?? DEFAULT_SEARCH_LIMIT;
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError("O limite de resultados deve ser um inteiro positivo.");
  }

  const cache = await loadCache(await resolveCacheDirectory(root, options.cacheDir), root);
  const queryTerms = [...new Set(tokenize(query))];

  const hits: SearchHit[] = [];
  const staleFiles = new Set<string>();
  const linesByFile = new Map<number, readonly string[] | undefined>();

  for (const { chunk, score } of rank(cache.index, queryTerms)) {
    if (hits.length >= limit) break;

    const ref = cache.index.chunks[chunk];
    const file = ref === undefined ? undefined : cache.files[ref.file];
    if (ref === undefined || file === undefined) continue;

    if (!linesByFile.has(ref.file)) {
      linesByFile.set(ref.file, await readUnchangedLines(root, file));
    }
    const lines = linesByFile.get(ref.file);
    if (lines === undefined) {
      staleFiles.add(file.path);
      continue;
    }

    hits.push({
      path: file.path,
      startLine: ref.startLine,
      endLine: ref.endLine,
      score,
      lines: lines.slice(ref.startLine - 1, ref.endLine),
    });
  }

  return { hits, staleFiles: [...staleFiles].sort(), indexedAt: cache.createdAt, queryTerms };
}

/** Primeiras linhas de um trecho que contêm algum termo da consulta, com o número de cada uma. */
export function matchingLines(
  hit: SearchHit,
  terms: ReadonlySet<string>,
  max: number,
): { readonly line: number; readonly text: string }[] {
  const matches: { line: number; text: string }[] = [];
  for (const [offset, text] of hit.lines.entries()) {
    if (matches.length >= max) break;
    if (tokenize(text).some((token) => terms.has(token))) {
      matches.push({ line: hit.startLine + offset, text });
    }
  }
  return matches;
}

/** Lê as linhas atuais do arquivo, ou `undefined` se ele mudou, sumiu ou saiu do repositório. */
async function readUnchangedLines(
  root: RepoRoot,
  file: IndexedFile,
): Promise<readonly string[] | undefined> {
  // O caminho vem do cache, que fica fora do repositório: é conferido como qualquer entrada externa.
  const confined = await confinePath(root, file.path);
  if (!confined.ok) return undefined;

  const bytes = await readFile(confined.absolutePath).catch(() => undefined);
  if (bytes === undefined || hashContent(bytes) !== file.hash) return undefined;

  const text = decodeText(bytes);
  return text === undefined ? undefined : splitLines(text);
}

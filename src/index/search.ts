import { splitLines } from "../workspace/text-file.ts";
import type { Workspace, WorkspaceListing } from "../workspace/workspace.ts";
import { rank } from "./bm25.ts";
import { loadCache, resolveCacheDirectory } from "./cache.ts";
import type { IndexedFile } from "./cache.ts";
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
  workspace: Workspace,
  query: string,
  options: SearchOptions = {},
): Promise<SearchOutcome> {
  const limit = options.limit ?? DEFAULT_SEARCH_LIMIT;
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError("O limite de resultados deve ser um inteiro positivo.");
  }

  const cache = await loadCache(await resolveCacheDirectory(workspace, options.cacheDir), workspace);
  const queryTerms = [...new Set(tokenize(query))];
  // Uma listagem só para toda a busca: é ela que diz o que ainda pode ser lido.
  const listing = await workspace.list();
  const maxBytes = cache.settings.maxFileBytes;

  const hits: SearchHit[] = [];
  const staleFiles = new Set<string>();
  const linesByFile = new Map<number, readonly string[] | undefined>();

  for (const { chunk, score } of rank(cache.index, queryTerms)) {
    if (hits.length >= limit) break;

    const ref = cache.index.chunks[chunk];
    const file = ref === undefined ? undefined : cache.files[ref.file];
    if (ref === undefined || file === undefined) continue;

    if (!linesByFile.has(ref.file)) {
      linesByFile.set(ref.file, await readUnchangedLines(workspace, listing, file, maxBytes));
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

/**
 * Lê as linhas atuais do arquivo, ou `undefined` se ele mudou, sumiu ou deixou
 * de poder ser lido. O caminho vem do cache, que fica fora do repositório, e por
 * isso passa pelo Workspace como qualquer entrada externa.
 */
async function readUnchangedLines(
  workspace: Workspace,
  listing: WorkspaceListing,
  indexed: IndexedFile,
  maxBytes: number,
): Promise<readonly string[] | undefined> {
  const current = await workspace.read(indexed.path, maxBytes, listing);
  if (typeof current === "string" || current.file.hash !== indexed.hash) return undefined;
  return splitLines(current.file.text);
}

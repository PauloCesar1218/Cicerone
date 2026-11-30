import path from "node:path";

import { resolveIndexSettings } from "../index/settings.ts";
import type { IndexSettings } from "../index/settings.ts";
import { confinePath } from "../repo/confinement.ts";
import type { RepoRoot } from "../repo/confinement.ts";
import { listRepoFiles } from "../repo/files.ts";

/** Tempo máximo de uma busca com expressão regular antes de ser interrompida. */
export const DEFAULT_GREP_TIMEOUT_MS = 2000;

/** Tudo de que as ferramentas precisam. Nada aqui vem do modelo. */
export interface ToolContext {
  readonly root: RepoRoot;
  readonly settings: IndexSettings;
  readonly cacheDir: string | undefined;
  readonly grepTimeoutMs: number;
}

export interface ToolContextOptions {
  readonly settings?: Partial<IndexSettings> | undefined;
  readonly cacheDir?: string | undefined;
  readonly grepTimeoutMs?: number | undefined;
}

export function createToolContext(root: RepoRoot, options: ToolContextOptions = {}): ToolContext {
  return {
    root,
    settings: resolveIndexSettings(options.settings),
    cacheDir: options.cacheDir,
    grepTimeoutMs: options.grepTimeoutMs ?? DEFAULT_GREP_TIMEOUT_MS,
  };
}

export interface AllowedFile {
  readonly absolutePath: string;
  readonly relativePath: string;
}

/**
 * Resolve um caminho pedido pelo modelo para um arquivo que as ferramentas
 * podem ler: dentro da raiz, não ignorado e sem nome de segredo. A mesma
 * listagem decide o que é indexado, listado, buscado e lido.
 */
export async function resolveAllowedFile(
  context: ToolContext,
  requested: string,
): Promise<AllowedFile | undefined> {
  const confined = await confinePath(context.root, requested);
  if (!confined.ok) return undefined;

  const listing = await listRepoFiles(context.root);
  if (!listing.files.includes(confined.relativePath)) return undefined;
  return { absolutePath: confined.absolutePath, relativePath: confined.relativePath };
}

/**
 * Normaliza uma pasta pedida pelo modelo, só pelo texto, sem tocar no disco.
 * Devolve "" para a raiz e `undefined` para pedidos que tentam sair dela.
 */
export function normalizeDirectory(requested: string | undefined): string | undefined {
  const value = requested ?? ".";
  if (value.includes("\0") || path.isAbsolute(value)) return undefined;

  const segments = value.split("/").filter((segment) => segment !== "" && segment !== ".");
  if (segments.includes("..")) return undefined;
  return segments.join("/");
}

/** Arquivos da listagem que são `scope` ou estão abaixo dele. `scope` vazio é a raiz. */
export function filesUnder(files: readonly string[], scope: string): string[] {
  if (scope === "") return [...files];
  return files.filter((file) => file === scope || file.startsWith(`${scope}/`));
}

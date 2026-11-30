import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { isMissingFileError, isPathInside, resolveLinks } from "../repo/confinement.ts";
import type { RepoRoot } from "../repo/confinement.ts";
import type { Bm25Index } from "./bm25.ts";
import type { IndexSettings } from "./settings.ts";

export const APP_NAME = "cicerone";
/**
 * Versão do formato e do conteúdo do índice. Deve aumentar sempre que mudar a
 * forma de dividir o texto em trechos ou em termos: um índice de outra versão
 * nunca é reaproveitado.
 */
export const CACHE_VERSION = 1;
const CACHE_FILE_NAME = "index.json";

export function cacheFilePath(directory: string): string {
  return path.join(directory, CACHE_FILE_NAME);
}
const CACHE_DIR_VARIABLE = "CICERONE_CACHE_DIR";

export interface IndexedFile {
  readonly path: string;
  /** SHA-256 do conteúdo no momento da indexação. */
  readonly hash: string;
}

export interface IndexCache {
  readonly createdAt: string;
  readonly settings: IndexSettings;
  readonly files: readonly IndexedFile[];
  readonly index: Bm25Index;
}

/** O índice não existe ou não pode ser usado. A mensagem diz ao usuário o que fazer. */
export class IndexUnavailableError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "IndexUnavailableError";
  }
}

/** O destino pedido para o cache fica dentro do repositório analisado. */
export class CacheLocationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CacheLocationError";
  }
}

/** Formato gravado em disco. Arrays compactos no lugar de objetos, para o arquivo ficar menor. */
interface SerializedCache {
  readonly version: number;
  readonly root: string;
  readonly createdAt: string;
  readonly settings: IndexSettings;
  readonly files: readonly IndexedFile[];
  readonly chunks: readonly (readonly [file: number, startLine: number, endLine: number, length: number])[];
  readonly postings: readonly (readonly [term: string, list: readonly number[]])[];
}

/**
 * Decide a pasta de cache deste repositório, sem criar nada em disco.
 * Ordem de escolha: `override`, variável de ambiente, pasta de cache do usuário.
 * Recusa qualquer destino dentro do repositório analisado, mesmo através de link simbólico.
 */
export async function resolveCacheDirectory(root: RepoRoot, override?: string): Promise<string> {
  const base = override || process.env[CACHE_DIR_VARIABLE] || defaultCacheBase();
  const repositoryKey = createHash("sha256").update(root.absolutePath).digest("hex").slice(0, 16);
  const resolvedBase = await resolveLinks(path.resolve(base));
  const directory = path.join(resolvedBase.path, repositoryKey);

  if (isPathInside(root.absolutePath, directory)) {
    throw new CacheLocationError(
      `O cache não pode ficar dentro do repositório analisado: ${directory}`,
    );
  }
  return directory;
}

export async function saveCache(directory: string, root: RepoRoot, cache: IndexCache): Promise<string> {
  const serialized: SerializedCache = {
    version: CACHE_VERSION,
    root: root.absolutePath,
    createdAt: cache.createdAt,
    settings: cache.settings,
    files: cache.files,
    chunks: cache.index.chunks.map((chunk) => [chunk.file, chunk.startLine, chunk.endLine, chunk.length]),
    postings: [...cache.index.postings],
  };

  await mkdir(directory, { recursive: true });
  const target = cacheFilePath(directory);
  // Grava em arquivo temporário e renomeia: uma busca simultânea nunca lê um arquivo pela metade.
  const temporary = `${target}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify(serialized));
  await rename(temporary, target);
  return target;
}

export async function loadCache(directory: string, root: RepoRoot): Promise<IndexCache> {
  let raw: string;
  try {
    raw = await readFile(cacheFilePath(directory), "utf8");
  } catch (error) {
    if (isMissingFileError(error)) {
      throw new IndexUnavailableError("Índice não encontrado. Execute `index` antes de `search`.");
    }
    throw error;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new IndexUnavailableError("O cache do índice está corrompido. Execute `index` novamente.", {
      cause: error,
    });
  }

  if (!isSerializedCache(parsed)) {
    throw new IndexUnavailableError("O cache do índice tem formato desconhecido. Execute `index` novamente.");
  }
  if (parsed.version !== CACHE_VERSION || parsed.root !== root.absolutePath) {
    throw new IndexUnavailableError(
      "O cache do índice é de outra versão ou de outro repositório. Execute `index` novamente.",
    );
  }

  return {
    createdAt: parsed.createdAt,
    settings: parsed.settings,
    files: parsed.files,
    index: {
      chunks: parsed.chunks.map(([file, startLine, endLine, length]) => ({
        file,
        startLine,
        endLine,
        length,
      })),
      postings: new Map(parsed.postings),
    },
  };
}

function defaultCacheBase(): string {
  const userCache = process.env["XDG_CACHE_HOME"] || path.join(os.homedir(), ".cache");
  return path.join(userCache, APP_NAME);
}

/** Confere só a estrutura de primeiro nível. O conteúdo é gravado por esta própria ferramenta. */
function isSerializedCache(value: unknown): value is SerializedCache {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate["version"] === "number" &&
    typeof candidate["root"] === "string" &&
    typeof candidate["createdAt"] === "string" &&
    typeof candidate["settings"] === "object" &&
    candidate["settings"] !== null &&
    Array.isArray(candidate["files"]) &&
    Array.isArray(candidate["chunks"]) &&
    Array.isArray(candidate["postings"])
  );
}

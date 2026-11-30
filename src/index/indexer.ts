import { lstat, readFile } from "node:fs/promises";
import path from "node:path";

import type { RepoRoot } from "../repo/confinement.ts";
import { listRepoFiles } from "../repo/files.ts";
import { Bm25Builder } from "./bm25.ts";
import { resolveCacheDirectory, saveCache } from "./cache.ts";
import type { IndexedFile } from "./cache.ts";
import { resolveIndexSettings } from "./settings.ts";
import type { IndexSettings } from "./settings.ts";
import { chunkByLines, decodeText, hashContent } from "./text.ts";
import { tokenize } from "./tokenize.ts";

export interface IndexOptions {
  readonly settings?: Partial<IndexSettings> | undefined;
  /** Pasta base do cache. Sem ela, vale a variável de ambiente ou a pasta de cache do usuário. */
  readonly cacheDir?: string | undefined;
}

export interface IndexReport {
  readonly cacheFile: string;
  readonly listedBy: "git" | "walk";
  readonly settings: IndexSettings;
  readonly indexedFiles: number;
  readonly indexedBytes: number;
  readonly chunks: number;
  readonly terms: number;
  readonly skipped: {
    /** Nome indica que o arquivo guarda segredos. */
    readonly sensitive: number;
    readonly tooLarge: number;
    /** Binário ou texto que não é UTF-8 válido. */
    readonly notText: number;
    /** Não pôde ser lido ou não é um arquivo comum (link simbólico, submódulo). */
    readonly unreadable: number;
  };
  /** Arquivos que nem foram examinados porque um limite foi atingido. Acima de zero, o índice está incompleto. */
  readonly notExamined: number;
}

/**
 * Indexa o repositório e grava o índice no cache. Só lê o repositório analisado;
 * a única escrita acontece na pasta de cache, que fica fora dele.
 */
export async function buildIndex(root: RepoRoot, options: IndexOptions = {}): Promise<IndexReport> {
  const settings = resolveIndexSettings(options.settings);
  // Resolvido antes de qualquer leitura: com destino de cache inválido, nada é feito.
  const cacheDirectory = await resolveCacheDirectory(root, options.cacheDir);
  const listing = await listRepoFiles(root);

  const builder = new Bm25Builder();
  const files: IndexedFile[] = [];
  const skipped = { sensitive: listing.sensitiveSkipped, tooLarge: 0, notText: 0, unreadable: 0 };
  let indexedBytes = 0;
  let notExamined = 0;

  for (const [position, relativePath] of listing.files.entries()) {
    if (files.length >= settings.maxFiles) {
      notExamined = listing.files.length - position;
      break;
    }

    const absolutePath = path.join(root.absolutePath, relativePath);
    const info = await lstat(absolutePath).catch(() => undefined);
    if (info === undefined || !info.isFile()) {
      skipped.unreadable += 1;
      continue;
    }
    if (info.size > settings.maxFileBytes) {
      skipped.tooLarge += 1;
      continue;
    }

    const bytes = await readFile(absolutePath).catch(() => undefined);
    if (bytes === undefined) {
      skipped.unreadable += 1;
      continue;
    }
    // O arquivo pode ter crescido entre a consulta do tamanho e a leitura.
    if (bytes.length > settings.maxFileBytes) {
      skipped.tooLarge += 1;
      continue;
    }

    const text = decodeText(bytes);
    if (text === undefined) {
      skipped.notText += 1;
      continue;
    }
    if (indexedBytes + bytes.length > settings.maxTotalBytes) {
      notExamined = listing.files.length - position;
      break;
    }

    const file = files.length;
    files.push({ path: relativePath, hash: hashContent(bytes) });
    indexedBytes += bytes.length;
    for (const chunk of chunkByLines(text, settings.linesPerChunk)) {
      builder.add(
        { file, startLine: chunk.startLine, endLine: chunk.endLine },
        tokenize(chunk.text),
      );
    }
  }

  const index = builder.build();
  const cacheFile = await saveCache(cacheDirectory, root, {
    createdAt: new Date().toISOString(),
    settings,
    files,
    index,
  });

  return {
    cacheFile,
    listedBy: listing.listedBy,
    settings,
    indexedFiles: files.length,
    indexedBytes,
    chunks: index.chunks.length,
    terms: index.postings.size,
    skipped,
    notExamined,
  };
}

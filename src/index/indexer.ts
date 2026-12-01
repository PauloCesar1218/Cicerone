import type { Workspace } from "../workspace/workspace.ts";
import { Bm25Builder } from "./bm25.ts";
import {
  cacheFilePath,
  IndexUnavailableError,
  loadCache,
  resolveCacheDirectory,
  saveCache,
} from "./cache.ts";
import type { IndexCache, IndexedFile } from "./cache.ts";
import { resolveIndexSettings } from "./settings.ts";
import type { IndexSettings } from "./settings.ts";
import { chunkByLines } from "./text.ts";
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
    /** Nome indica que o arquivo guarda credenciais. */
    readonly sensitive: number;
    /** Escondido pelo .ciceroneignore. */
    readonly ignored: number;
    readonly tooLarge: number;
    /** Binário ou texto que não é UTF-8 válido. */
    readonly notText: number;
    /** Não pôde ser lido ou não é um arquivo comum (link simbólico, submódulo). */
    readonly unreadable: number;
  };
  /** Arquivos que nem foram examinados porque um limite foi atingido. Acima de zero, o índice está incompleto. */
  readonly notExamined: number;
}

export interface EnsuredIndex {
  /** `true` quando o índice gravado foi reaproveitado, sem reindexar. */
  readonly reused: boolean;
  readonly report: IndexReport;
}

/** Um arquivo escolhido para o índice, já lido. */
interface SelectedFile {
  readonly path: string;
  readonly text: string;
  readonly hash: string;
}

/** Contagens preenchidas enquanto os arquivos são escolhidos. */
interface Tally {
  listedBy: "git" | "walk";
  selectedFiles: number;
  selectedBytes: number;
  notExamined: number;
  readonly skipped: { sensitive: number; ignored: number; tooLarge: number; notText: number; unreadable: number };
}

function newTally(): Tally {
  return {
    listedBy: "walk",
    selectedFiles: 0,
    selectedBytes: 0,
    notExamined: 0,
    skipped: { sensitive: 0, ignored: 0, tooLarge: 0, notText: 0, unreadable: 0 },
  };
}

/**
 * Indexa o repositório e grava o índice no cache. O repositório é lido só pelo
 * Workspace; a única escrita acontece na pasta de cache, que fica fora dele.
 */
export async function buildIndex(workspace: Workspace, options: IndexOptions = {}): Promise<IndexReport> {
  const settings = resolveIndexSettings(options.settings);
  // Resolvido antes de qualquer leitura: com destino de cache inválido, nada é feito.
  const cacheDirectory = await resolveCacheDirectory(workspace, options.cacheDir);

  const tally = newTally();
  const builder = new Bm25Builder();
  const files: IndexedFile[] = [];

  for await (const selected of selectFiles(workspace, settings, tally)) {
    const file = files.length;
    files.push({ path: selected.path, hash: selected.hash });
    for (const chunk of chunkByLines(selected.text, settings.linesPerChunk)) {
      builder.add({ file, startLine: chunk.startLine, endLine: chunk.endLine }, tokenize(chunk.text));
    }
  }

  const index = builder.build();
  const cacheFile = await saveCache(cacheDirectory, workspace, {
    createdAt: new Date().toISOString(),
    settings,
    files,
    index,
  });
  return report(cacheFile, settings, tally, index.chunks.length, index.postings.size);
}

/**
 * Garante que existe um índice que corresponde ao estado atual dos arquivos.
 *
 * O índice gravado é reaproveitado só depois de validado: as configurações têm
 * de ser as mesmas e a lista de arquivos escolhidos agora, com o hash do
 * conteúdo de cada um, tem de ser idêntica à que foi indexada. Qualquer
 * diferença faz o índice ser refeito.
 */
export async function ensureIndex(workspace: Workspace, options: IndexOptions = {}): Promise<EnsuredIndex> {
  const settings = resolveIndexSettings(options.settings);
  const cacheDirectory = await resolveCacheDirectory(workspace, options.cacheDir);

  const cache = await loadUsableCache(cacheDirectory, workspace);
  if (cache !== undefined && sameSettings(cache.settings, settings)) {
    const tally = newTally();
    let matched = 0;
    let unchanged = true;

    // A validação escolhe os arquivos com a mesma função usada para indexar.
    for await (const selected of selectFiles(workspace, settings, tally)) {
      const indexed = cache.files[matched];
      if (indexed === undefined || indexed.path !== selected.path || indexed.hash !== selected.hash) {
        unchanged = false;
        break;
      }
      matched += 1;
    }

    if (unchanged && matched === cache.files.length) {
      return {
        reused: true,
        report: report(
          cacheFilePath(cacheDirectory),
          settings,
          tally,
          cache.index.chunks.length,
          cache.index.postings.size,
        ),
      };
    }
  }

  return { reused: false, report: await buildIndex(workspace, options) };
}

/**
 * Percorre os arquivos do Workspace e entrega, um a um, os que entram no
 * índice: arquivos comuns, de texto, dentro dos limites. É a única definição
 * de "o que é indexado", usada tanto para indexar quanto para validar o cache.
 * O texto entregue já vem do Workspace com os tokens conhecidos mascarados.
 */
async function* selectFiles(
  workspace: Workspace,
  settings: IndexSettings,
  tally: Tally,
): AsyncGenerator<SelectedFile> {
  const listing = await workspace.list();
  tally.listedBy = listing.listedBy;
  tally.skipped.sensitive = listing.skipped.credentials;
  tally.skipped.ignored = listing.skipped.ignored;

  for (const [position, relativePath] of listing.files.entries()) {
    if (tally.selectedFiles >= settings.maxFiles) {
      tally.notExamined = listing.files.length - position;
      return;
    }

    const file = await workspace.readListed(relativePath, settings.maxFileBytes);
    if (file === "unreadable") {
      tally.skipped.unreadable += 1;
      continue;
    }
    if (file === "too_large") {
      tally.skipped.tooLarge += 1;
      continue;
    }
    if (file === "not_text") {
      tally.skipped.notText += 1;
      continue;
    }
    if (tally.selectedBytes + file.bytes > settings.maxTotalBytes) {
      tally.notExamined = listing.files.length - position;
      return;
    }

    tally.selectedFiles += 1;
    tally.selectedBytes += file.bytes;
    yield { path: relativePath, text: file.text, hash: file.hash };
  }
}

/** Índice gravado, ou `undefined` se ele não existe ou não pode ser usado. */
async function loadUsableCache(cacheDirectory: string, workspace: Workspace): Promise<IndexCache | undefined> {
  try {
    return await loadCache(cacheDirectory, workspace);
  } catch (error) {
    if (error instanceof IndexUnavailableError) return undefined;
    throw error;
  }
}

function sameSettings(a: IndexSettings, b: IndexSettings): boolean {
  return (
    a.maxFileBytes === b.maxFileBytes &&
    a.maxFiles === b.maxFiles &&
    a.maxTotalBytes === b.maxTotalBytes &&
    a.linesPerChunk === b.linesPerChunk
  );
}

function report(
  cacheFile: string,
  settings: IndexSettings,
  tally: Tally,
  chunks: number,
  terms: number,
): IndexReport {
  return {
    cacheFile,
    listedBy: tally.listedBy,
    settings,
    indexedFiles: tally.selectedFiles,
    indexedBytes: tally.selectedBytes,
    chunks,
    terms,
    skipped: { ...tally.skipped },
    notExamined: tally.notExamined,
  };
}

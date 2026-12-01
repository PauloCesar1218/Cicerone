import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, realpathSync } from "node:fs";
import type { BigIntStats } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";

import { isPathInside } from "./confinement.ts";
import { maskSecrets } from "./masking.ts";

/** Um arquivo de texto do repositório, pronto para uso fora do Workspace. */
export interface TextFile {
  /** Conteúdo com os tokens conhecidos já mascarados. */
  readonly text: string;
  /** SHA-256 dos bytes originais, para detectar mudanças no arquivo. */
  readonly hash: string;
  /** Tamanho do arquivo no disco. */
  readonly bytes: number;
  /** Quantos tokens e chaves foram mascarados. */
  readonly maskedTokens: number;
}

export type ReadFailure =
  /**
   * Não existe, não pôde ser lido, não é um arquivo comum (link simbólico,
   * pasta) ou o arquivo aberto não está dentro da raiz.
   */
  | "unreadable"
  | "too_large"
  /** Binário ou texto que não é UTF-8 válido. */
  | "not_text";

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

/**
 * Único ponto em que bytes de um arquivo viram texto: decodifica, mascara os
 * tokens conhecidos e calcula o hash do conteúdo original.
 */
export function toTextFile(bytes: Uint8Array, maxBytes: number): TextFile | ReadFailure {
  if (bytes.length > maxBytes) return "too_large";
  const decoded = decodeText(bytes);
  if (decoded === undefined) return "not_text";

  const masked = maskSecrets(decoded);
  return { text: masked.text, hash: hashContent(bytes), bytes: bytes.length, maskedTokens: masked.count };
}

// Leitura sem brecha entre conferir e abrir.
//
// Conferir o caminho e depois abri-lo deixa um intervalo em que o arquivo, ou
// uma pasta no caminho dele, pode ser trocado por um link simbólico para fora
// da raiz. Por isso a ordem é a inversa: primeiro o arquivo é aberto, e só
// então se confere que o arquivo aberto é o mesmo que está, agora, em um
// caminho real dentro da raiz. O conteúdo vem sempre do arquivo já aberto.
//
// - O_NOFOLLOW: um link no último nome do caminho faz a abertura falhar.
// - O_NONBLOCK: um pipe posto no lugar do arquivo não trava a abertura.
// - A comparação de dispositivo e inode garante que o arquivo aberto e o
//   arquivo dentro da raiz são o mesmo, mesmo que o caminho mude depois.
//
// Limite conhecido: um link físico (hard link) criado dentro do repositório
// para um arquivo de fora é, para o sistema, um arquivo dentro da raiz.
const OPEN_FLAGS = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);

/**
 * Diz se o arquivo já aberto (`opened`) é o mesmo que está, agora, no caminho
 * real de `absolutePath`, e se esse caminho real fica dentro de `root`.
 */
export async function isOpenedInsideRoot(root: string, absolutePath: string, opened: BigIntStats): Promise<boolean> {
  const real = await realpath(absolutePath).catch(() => undefined);
  if (real === undefined || !isPathInside(root, real)) return false;
  const current = await lstat(real, { bigint: true }).catch(() => undefined);
  return current !== undefined && current.isFile() && current.dev === opened.dev && current.ino === opened.ino;
}

/** O mesmo que `isOpenedInsideRoot`, sem esperas. */
export function isOpenedInsideRootSync(root: string, absolutePath: string, opened: BigIntStats): boolean {
  try {
    const real = realpathSync.native(absolutePath);
    if (!isPathInside(root, real)) return false;
    const current = lstatSync(real, { bigint: true });
    return current.isFile() && current.dev === opened.dev && current.ino === opened.ino;
  } catch {
    return false;
  }
}

/**
 * Lê como texto um arquivo comum que fica dentro de `root`, a raiz real do
 * repositório. Links simbólicos no último nome não são seguidos, e um arquivo
 * aberto que não seja o que está dentro da raiz é recusado.
 */
export async function readTextFile(root: string, absolutePath: string, maxBytes: number): Promise<TextFile | ReadFailure> {
  const handle = await open(absolutePath, OPEN_FLAGS).catch(() => undefined);
  if (handle === undefined) return "unreadable";
  try {
    const opened = await handle.stat({ bigint: true });
    if (!opened.isFile()) return "unreadable";
    // Conferido antes do tamanho, para não revelar nada de um arquivo de fora.
    if (!(await isOpenedInsideRoot(root, absolutePath, opened))) return "unreadable";
    if (opened.size > BigInt(maxBytes)) return "too_large";
    // O arquivo pode ter crescido depois da consulta do tamanho; toTextFile confere de novo.
    return toTextFile(await handle.readFile(), maxBytes);
  } catch {
    return "unreadable";
  } finally {
    await handle.close().catch(() => undefined);
  }
}

/**
 * O mesmo que `readTextFile`, sem esperas. É usada pela thread de busca do
 * grep, que lê muitos arquivos em sequência e é interrompida por tempo.
 */
export function readTextFileSync(root: string, absolutePath: string, maxBytes: number): TextFile | ReadFailure {
  let descriptor: number;
  try {
    descriptor = openSync(absolutePath, OPEN_FLAGS);
  } catch {
    return "unreadable";
  }
  try {
    const opened = fstatSync(descriptor, { bigint: true });
    if (!opened.isFile()) return "unreadable";
    if (!isOpenedInsideRootSync(root, absolutePath, opened)) return "unreadable";
    if (opened.size > BigInt(maxBytes)) return "too_large";
    return toTextFile(readFileSync(descriptor), maxBytes);
  } catch {
    return "unreadable";
  } finally {
    closeSync(descriptor);
  }
}

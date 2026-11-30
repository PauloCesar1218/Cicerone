import { realpath, stat } from "node:fs/promises";
import path from "node:path";

/**
 * Raiz do repositório analisado. O caminho já está resolvido para o caminho
 * real no disco, por isso só deve ser criada por `openRepoRoot`.
 */
export interface RepoRoot {
  readonly absolutePath: string;
}

export type ConfinementFailure =
  | "empty"
  | "invalid_characters"
  | "absolute"
  | "outside_root"
  | "not_found"
  | "unreadable";

export type ConfinedPath =
  | {
      readonly ok: true;
      /** Caminho real no disco, seguro para leitura. */
      readonly absolutePath: string;
      /** Caminho relativo à raiz, com "/", usado nas citações. */
      readonly relativePath: string;
    }
  | { readonly ok: false; readonly reason: ConfinementFailure };

/**
 * Abre a raiz do repositório informada na inicialização. Falha com exceção,
 * porque sem raiz válida a ferramenta não pode iniciar.
 */
export async function openRepoRoot(directory: string): Promise<RepoRoot> {
  let absolutePath: string;
  try {
    absolutePath = await realpath(path.resolve(directory));
  } catch (error) {
    throw new Error(`Não foi possível abrir a raiz do repositório: ${directory}`, {
      cause: error,
    });
  }

  const info = await stat(absolutePath);
  if (!info.isDirectory()) {
    throw new Error(`A raiz do repositório não é um diretório: ${directory}`);
  }
  return { absolutePath };
}

/**
 * Converte um caminho pedido pelo modelo em um caminho seguro dentro da raiz.
 * O caminho pedido é tratado como entrada não confiável: falhas são devolvidas
 * como valor, e não como exceção, para que a ferramenta possa informá-las ao modelo.
 */
export async function confinePath(root: RepoRoot, requested: string): Promise<ConfinedPath> {
  if (requested.length === 0) return failure("empty");
  if (requested.includes("\0")) return failure("invalid_characters");
  if (path.isAbsolute(requested)) return failure("absolute");

  // Primeira verificação, só com o texto: barra "../" antes de tocar no disco.
  const lexical = path.resolve(root.absolutePath, requested);
  if (!isPathInside(root.absolutePath, lexical)) return failure("outside_root");

  // Segunda verificação, com links simbólicos resolvidos: barra um link que
  // está dentro do repositório mas aponta para fora dele.
  let real: string;
  try {
    real = await realpath(lexical);
  } catch (error) {
    return failure(isMissingFileError(error) ? "not_found" : "unreadable");
  }
  if (!isPathInside(root.absolutePath, real)) return failure("outside_root");

  const relative = path.relative(root.absolutePath, real);
  return {
    ok: true,
    absolutePath: real,
    relativePath: relative === "" ? "." : relative.split(path.sep).join("/"),
  };
}

function failure(reason: ConfinementFailure): ConfinedPath {
  return { ok: false, reason };
}

/** Diz se `candidate` é a própria raiz ou está abaixo dela. Compara só o texto dos caminhos. */
export function isPathInside(rootPath: string, candidate: string): boolean {
  const relative = path.relative(rootPath, candidate);
  if (relative === "") return true;
  // Compara o segmento inteiro: um arquivo chamado "..notas.txt" é válido.
  if (relative === ".." || relative.startsWith(`..${path.sep}`)) return false;
  return !path.isAbsolute(relative);
}

export function isMissingFileError(error: unknown): boolean {
  if (!(error instanceof Error) || !("code" in error)) return false;
  return error.code === "ENOENT" || error.code === "ENOTDIR";
}

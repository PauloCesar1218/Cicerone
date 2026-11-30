import { readlink, realpath, stat } from "node:fs/promises";
import path from "node:path";

/** Quantos links quebrados seguidos são acompanhados, para não girar em um laço de links. */
const MAX_LINK_HOPS = 40;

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
  // A segunda verificação também barraria esses caminhos; esta existe para que
  // um pedido óbvio de fuga nem chegue a consultar o sistema de arquivos.
  const lexical = path.resolve(root.absolutePath, requested);
  if (!isPathInside(root.absolutePath, lexical)) return failure("outside_root");

  // Segunda verificação, com links simbólicos resolvidos: barra um link que
  // está dentro do repositório mas aponta para fora dele. Os links são
  // resolvidos mesmo quando o caminho não existe, e esta verificação vem antes
  // de dizer se ele existe. Assim, a resposta para um caminho que leva para
  // fora é sempre a mesma, exista o destino ou não.
  const resolution = await resolveLinks(lexical);
  if (!isPathInside(root.absolutePath, resolution.path)) return failure("outside_root");
  if (!resolution.complete) {
    return failure(isMissingFileError(resolution.failure) ? "not_found" : "unreadable");
  }

  const real = resolution.path;
  const relative = path.relative(root.absolutePath, real);
  return {
    ok: true,
    absolutePath: real,
    relativePath: relative === "" ? "." : relative.split(path.sep).join("/"),
  };
}

export interface LinkResolution {
  /** Caminho com os links simbólicos resolvidos até onde foi possível. */
  readonly path: string;
  /** `true` quando o caminho existe e foi resolvido por inteiro. */
  readonly complete: boolean;
  /** Erro da primeira tentativa de resolução, quando `complete` é falso. */
  readonly failure: unknown;
}

/**
 * Resolve os links simbólicos de um caminho absoluto, mesmo que ele não exista.
 *
 * Quando o caminho inteiro não pode ser resolvido, sobe até o ancestral mais
 * próximo que pode e reanexa o restante. Um link quebrado é seguido pelo texto
 * do seu destino. O resultado diz onde o caminho iria parar, exista ele ou não.
 */
export async function resolveLinks(target: string): Promise<LinkResolution> {
  const missing: string[] = [];
  let current = target;
  let complete = true;
  let firstFailure: unknown;

  for (let hops = 0; hops <= MAX_LINK_HOPS; ) {
    try {
      const resolved = path.join(await realpath(current), ...missing);
      return { path: resolved, complete, failure: firstFailure };
    } catch (error) {
      if (complete) {
        complete = false;
        firstFailure = error;
      }

      const linkTarget = await readlink(current).catch(() => undefined);
      if (linkTarget !== undefined) {
        current = path.resolve(path.dirname(current), linkTarget);
        hops += 1;
        continue;
      }

      const parent = path.dirname(current);
      if (parent === current) break;
      missing.unshift(path.basename(current));
      current = parent;
    }
  }
  return { path: path.join(current, ...missing), complete: false, failure: firstFailure };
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

import path from "node:path";

import { confinePath, isPathInside, openRepoRoot, resolveLinks } from "./confinement.ts";
import type { RepoRoot } from "./confinement.ts";
import { listRepoFiles } from "./files.ts";
import { NO_IGNORE_RULES, parseIgnoreFile } from "./ignore.ts";
import type { IgnoreRules } from "./ignore.ts";
import { readTextFile } from "./text-file.ts";
import type { ReadFailure, TextFile } from "./text-file.ts";

export const IGNORE_FILE_NAME = ".ciceroneignore";
/** O arquivo de regras é pequeno; acima disto ele é desconsiderado, com aviso. */
const MAX_IGNORE_FILE_BYTES = 64 * 1024;

export interface WorkspaceListing {
  /** Arquivos que podem ser lidos: caminhos relativos à raiz, com "/", em ordem estável. */
  readonly files: readonly string[];
  /** "git" respeita o .gitignore; "walk" usa só a lista fixa de pastas ignoradas. */
  readonly listedBy: "git" | "walk";
  readonly skipped: {
    /** Arquivos com nome de credencial. */
    readonly credentials: number;
    /** Arquivos escondidos pelo .ciceroneignore. */
    readonly ignored: number;
  };
  /** Linhas do .ciceroneignore que não foram aplicadas, com o motivo. */
  readonly ignoreWarnings: readonly string[];
}

export interface WorkspaceFile {
  /** Caminho relativo à raiz, na forma usada em toda a ferramenta. */
  readonly path: string;
  readonly file: TextFile;
}

/** Não existe, está fora da raiz, é credencial ou está ignorado. O motivo não é revelado. */
export type Unavailable = "unavailable";

/**
 * Único ponto de acesso aos arquivos do repositório analisado.
 *
 * Nenhuma outra parte do Cicerone lê o repositório por conta própria. Tudo
 * passa por aqui, e por isso as mesmas regras valem para indexar, buscar,
 * listar, ler e conferir citações:
 *
 * - caminhos fora da raiz e fugas por link simbólico são rejeitados;
 * - arquivos de credenciais são bloqueados;
 * - o .gitignore e o .ciceroneignore são aplicados;
 * - o texto entregue já vem com os tokens conhecidos mascarados.
 *
 * O Workspace só lê. Ele não tem nenhuma operação de escrita.
 */
export class Workspace {
  /** Caminho real da raiz no disco. */
  readonly root: string;
  readonly #root: RepoRoot;

  private constructor(root: RepoRoot) {
    this.#root = root;
    this.root = root.absolutePath;
  }

  /** Abre a raiz informada por quem iniciou o Cicerone. Falha se ela não for uma pasta. */
  static async open(directory: string): Promise<Workspace> {
    return new Workspace(await openRepoRoot(directory));
  }

  /** Lista os arquivos que podem ser lidos, já sem credenciais e sem o que está ignorado. */
  async list(): Promise<WorkspaceListing> {
    const listing = await listRepoFiles(this.#root);
    const rules = await this.#ignoreRules();

    const files: string[] = [];
    let ignored = 0;
    for (const file of listing.files) {
      if (rules.ignores(file)) ignored += 1;
      else files.push(file);
    }

    return {
      files,
      listedBy: listing.listedBy,
      skipped: { credentials: listing.sensitiveSkipped, ignored },
      ignoreWarnings: rules.warnings,
    };
  }

  /**
   * Lê um arquivo pedido de fora do Workspace: pelo modelo, por uma citação ou
   * pelo cache. O caminho é tratado como entrada não confiável.
   *
   * `listing` evita listar o repositório de novo quando quem chama acabou de fazê-lo.
   */
  async read(
    requested: string,
    maxBytes: number,
    listing?: WorkspaceListing,
  ): Promise<WorkspaceFile | ReadFailure | Unavailable> {
    const confined = await confinePath(this.#root, requested);
    if (!confined.ok) return "unavailable";

    const allowed = listing ?? (await this.list());
    if (!allowed.files.includes(confined.relativePath)) return "unavailable";

    const file = await readTextFile(this.root, confined.absolutePath, maxBytes);
    return typeof file === "string" ? file : { path: confined.relativePath, file };
  }

  /** Lê um arquivo cujo caminho veio de `list()`. Quem chama não deve passar outro caminho. */
  async readListed(relativePath: string, maxBytes: number): Promise<TextFile | ReadFailure> {
    return readTextFile(this.root, this.absolutePathOfListed(relativePath), maxBytes);
  }

  /**
   * Caminho no disco de um arquivo vindo de `list()`. Existe para a thread de
   * busca do grep, que lê os arquivos listados com `readTextFileSync`.
   */
  absolutePathOfListed(relativePath: string): string {
    return path.join(this.root, relativePath);
  }

  /**
   * Diz se um caminho absoluto fica dentro da raiz, com os links simbólicos
   * resolvidos. Serve para impedir que o Cicerone grave algo no repositório
   * analisado, como o cache do índice.
   */
  async contains(absolutePath: string): Promise<boolean> {
    return isPathInside(this.root, (await resolveLinks(path.resolve(absolutePath))).path);
  }

  /**
   * Regras do .ciceroneignore da raiz. Vale o arquivo que está no disco, mesmo
   * que o Git o ignore. Precisa ser um arquivo comum: um link simbólico não é seguido.
   */
  async #ignoreRules(): Promise<IgnoreRules> {
    const file = await readTextFile(this.root, path.join(this.root, IGNORE_FILE_NAME), MAX_IGNORE_FILE_BYTES);
    if (file === "unreadable") return NO_IGNORE_RULES;
    if (typeof file === "string") {
      return { ignores: () => false, warnings: [`${IGNORE_FILE_NAME} é grande demais ou não é texto, e foi desconsiderado`] };
    }
    return parseIgnoreFile(file.text);
  }
}

import { execFile } from "node:child_process";
import { lstat, readdir } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import type { RepoRoot } from "./confinement.ts";
import { isSensitivePath } from "./sensitive.ts";

const execFileAsync = promisify(execFile);

/** Pastas puladas quando não há Git para dizer o que é ignorado. */
const WALK_IGNORED_DIRECTORIES = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  "out",
  "coverage",
  "target",
  "vendor",
  ".venv",
  "venv",
  "__pycache__",
  ".next",
  ".cache",
]);

export interface FileListing {
  /** Caminhos relativos à raiz, com "/", em ordem estável. */
  readonly files: readonly string[];
  /** "git" respeita o .gitignore; "walk" usa só a lista fixa de pastas ignoradas. */
  readonly listedBy: "git" | "walk";
  readonly sensitiveSkipped: number;
}

/** Lista os arquivos candidatos do repositório, já sem os que parecem guardar segredos. */
export async function listRepoFiles(root: RepoRoot): Promise<FileListing> {
  const fromGit = await listWithGit(root);
  const candidates = fromGit ?? (await walk(root));

  const files: string[] = [];
  let sensitiveSkipped = 0;
  for (const candidate of candidates) {
    if (isSensitivePath(candidate)) sensitiveSkipped += 1;
    else files.push(candidate);
  }
  files.sort();

  return { files, listedBy: fromGit === undefined ? "walk" : "git", sensitiveSkipped };
}

/**
 * Pede ao Git os arquivos rastreados e os não rastreados que não são ignorados.
 * Os argumentos são fixos e nenhum deles vem do modelo. Devolve `undefined`
 * quando a raiz não é um repositório Git ou quando o Git falha.
 */
async function listWithGit(root: RepoRoot): Promise<string[] | undefined> {
  if (!(await exists(path.join(root.absolutePath, ".git")))) return undefined;

  try {
    const { stdout } = await execFileAsync(
      "git",
      // core.fsmonitor=false impede que a configuração do repositório dispare um programa externo.
      ["-c", "core.fsmonitor=false", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
      {
        cwd: root.absolutePath,
        env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
        maxBuffer: 64 * 1024 * 1024,
        timeout: 30_000,
      },
    );
    return [...new Set(stdout.split("\0").filter((entry) => entry.length > 0))];
  } catch {
    return undefined;
  }
}

/** Varredura própria, sem seguir links simbólicos. */
async function walk(root: RepoRoot): Promise<string[]> {
  const files: string[] = [];
  const pending = [""];

  for (let directory = pending.pop(); directory !== undefined; directory = pending.pop()) {
    let entries;
    try {
      entries = await readdir(path.join(root.absolutePath, directory), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const relative = directory === "" ? entry.name : `${directory}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!WALK_IGNORED_DIRECTORIES.has(entry.name)) pending.push(relative);
      } else if (entry.isFile()) {
        files.push(relative);
      }
    }
  }
  return files;
}

async function exists(target: string): Promise<boolean> {
  try {
    await lstat(target);
    return true;
  } catch {
    return false;
  }
}

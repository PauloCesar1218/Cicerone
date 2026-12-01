import { parentPort, workerData } from "node:worker_threads";

import { readTextFileSync, splitLines } from "../workspace/text-file.ts";

// Este arquivo roda em uma thread separada. A expressão regular vem do modelo
// e pode travar o motor de expressões regulares; por isso quem chama encerra
// esta thread quando o tempo acaba, e o servidor continua respondendo.

export interface GrepJob {
  /** Raiz real do repositório: a thread só lê arquivos que estão dentro dela. */
  readonly root: string;
  /** Arquivos listados pelo Workspace, já filtrados por quem chama. */
  readonly files: readonly { readonly path: string; readonly absolutePath: string }[];
  readonly pattern: string;
  readonly flags: string;
  readonly maxFileBytes: number;
  readonly maxMatches: number;
}

export interface GrepMatch {
  readonly path: string;
  readonly line: number;
  readonly text: string;
}

export interface GrepResult {
  readonly matches: readonly GrepMatch[];
  /** `true` quando a busca parou por ter atingido `maxMatches`. */
  readonly more: boolean;
}

function search(job: GrepJob): GrepResult {
  const expression = new RegExp(job.pattern, job.flags);
  const matches: GrepMatch[] = [];

  for (const file of job.files) {
    // Mesma leitura do Workspace: a busca roda sobre o texto já mascarado.
    const content = readTextFileSync(job.root, file.absolutePath, job.maxFileBytes);
    if (typeof content === "string") continue;

    for (const [index, line] of splitLines(content.text).entries()) {
      if (!expression.test(line)) continue;
      if (matches.length >= job.maxMatches) return { matches, more: true };
      matches.push({ path: file.path, line: index + 1, text: line });
    }
  }
  return { matches, more: false };
}

parentPort?.postMessage(search(workerData as GrepJob));

import { readFileSync } from "node:fs";
import path from "node:path";
import { parentPort, workerData } from "node:worker_threads";

import { decodeText, splitLines } from "../index/text.ts";

// Este arquivo roda em uma thread separada. A expressão regular vem do modelo
// e pode travar o motor de expressões regulares; por isso quem chama encerra
// esta thread quando o tempo acaba, e o servidor continua respondendo.

export interface GrepJob {
  readonly rootPath: string;
  /** Caminhos relativos já filtrados por quem chama. */
  readonly files: readonly string[];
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
    let bytes: Uint8Array;
    try {
      bytes = readFileSync(path.join(job.rootPath, file));
    } catch {
      continue;
    }
    if (bytes.length > job.maxFileBytes) continue;
    const text = decodeText(bytes);
    if (text === undefined) continue;

    for (const [index, line] of splitLines(text).entries()) {
      if (!expression.test(line)) continue;
      if (matches.length >= job.maxMatches) return { matches, more: true };
      matches.push({ path: file, line: index + 1, text: line });
    }
  }
  return { matches, more: false };
}

parentPort?.postMessage(search(workerData as GrepJob));

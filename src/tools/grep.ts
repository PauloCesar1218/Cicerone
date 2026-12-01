import { Worker } from "node:worker_threads";

import { filesUnder, normalizeDirectory } from "./context.ts";
import type { ToolContext } from "./context.ts";
import type { GrepJob, GrepResult } from "./grep-worker.ts";
import { clipLine, OutputBuilder, toolError, unavailablePath } from "./output.ts";
import type { ToolOutput } from "./output.ts";

export const MAX_PATTERN_CHARS = 300;
/** Quantidade máxima de linhas encontradas que a thread de busca devolve. */
export const MAX_GREP_MATCHES = 200;

export interface GrepInput {
  readonly pattern: string;
  /** Arquivo ou pasta a que a busca fica restrita. */
  readonly path?: string | undefined;
  readonly ignore_case?: boolean | undefined;
}

/**
 * Procura linhas que casam com uma expressão regular. A expressão vem do
 * modelo, então a busca roda em outra thread e é interrompida por tempo.
 */
export async function grepTool(context: ToolContext, input: GrepInput): Promise<ToolOutput> {
  if (input.pattern.length === 0 || input.pattern.length > MAX_PATTERN_CHARS) {
    return toolError(`O padrão deve ter de 1 a ${MAX_PATTERN_CHARS} caracteres.`);
  }
  const flags = input.ignore_case === true ? "i" : "";
  try {
    // Montar a expressão não a executa: aqui só erros de sintaxe aparecem.
    new RegExp(input.pattern, flags);
  } catch (error) {
    return toolError(`Expressão regular inválida: ${error instanceof Error ? error.message : String(error)}`);
  }

  const scope = normalizeDirectory(input.path);
  if (scope === undefined) return unavailablePath(input.path ?? ".");
  const listing = await context.workspace.list();
  const files = filesUnder(listing.files, scope);
  if (files.length === 0) return unavailablePath(input.path ?? ".");

  const outcome = await runSearch(
    {
      root: context.workspace.root,
      // A thread de busca recebe só arquivos que o Workspace listou.
      files: files.map((file) => ({ path: file, absolutePath: context.workspace.absolutePathOfListed(file) })),
      pattern: input.pattern,
      flags,
      maxFileBytes: context.settings.maxFileBytes,
      maxMatches: MAX_GREP_MATCHES,
    },
    context.grepTimeoutMs,
  );

  if (outcome === "timeout") {
    return toolError(
      `A busca passou do limite de ${context.grepTimeoutMs} ms e foi interrompida. ` +
        "Simplifique a expressão regular ou restrinja a busca com path.",
    );
  }
  if (outcome === "failed") return toolError("A busca falhou ao ler os arquivos.");
  if (outcome.matches.length === 0) {
    return { text: `Nenhuma linha encontrada para /${input.pattern}/.`, evidence: [], lines: [], isError: false };
  }

  const output = new OutputBuilder();
  for (const match of outcome.matches) {
    const shown = clipLine(match.text);
    const added = output.add(`${match.path}:${match.line}: ${shown}`, {
      path: match.path,
      line: match.line,
      text: shown,
    });
    if (!added) break;
  }
  return output.build(
    output.full || outcome.more
      ? "Há mais linhas além das mostradas. Refine o padrão ou restrinja a busca com path."
      : undefined,
  );
}

/** Roda a busca em outra thread e a encerra se o tempo acabar. */
function runSearch(job: GrepJob, timeoutMs: number): Promise<GrepResult | "timeout" | "failed"> {
  return new Promise((resolve) => {
    const worker = new Worker(new URL("./grep-worker.ts", import.meta.url), { workerData: job });
    const finish = (value: GrepResult | "timeout" | "failed"): void => {
      clearTimeout(timer);
      void worker.terminate();
      resolve(value);
    };
    const timer = setTimeout(() => finish("timeout"), timeoutMs);

    worker.once("message", (result: GrepResult) => finish(result));
    worker.once("error", () => finish("failed"));
    worker.once("exit", () => finish("failed"));
  });
}

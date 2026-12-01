import { IndexUnavailableError } from "../index/cache.ts";
import { matchingLines, searchIndex } from "../index/search.ts";
import type { ToolContext } from "./context.ts";
import { clipLine, OutputBuilder, toolError } from "./output.ts";
import type { ToolOutput } from "./output.ts";

export const MAX_QUERY_CHARS = 300;
export const DEFAULT_SEARCH_TOOL_LIMIT = 8;
/** Linhas mostradas de cada trecho encontrado. O restante é lido com a ferramenta de leitura. */
const PREVIEW_LINES = 3;

export interface SearchInput {
  readonly query: string;
  readonly limit?: number | undefined;
}

/**
 * Busca por palavras no índice BM25. Devolve os trechos mais relevantes com o
 * intervalo de linhas e algumas linhas de amostra.
 */
export async function searchTool(context: ToolContext, input: SearchInput): Promise<ToolOutput> {
  if (input.query.length === 0 || input.query.length > MAX_QUERY_CHARS) {
    return toolError(`A consulta deve ter de 1 a ${MAX_QUERY_CHARS} caracteres.`);
  }

  let outcome;
  try {
    outcome = await searchIndex(context.workspace, input.query, {
      limit: input.limit ?? DEFAULT_SEARCH_TOOL_LIMIT,
      cacheDir: context.cacheDir,
    });
  } catch (error) {
    if (error instanceof IndexUnavailableError) return toolError(error.message);
    throw error;
  }

  const staleNote =
    outcome.staleFiles.length > 0
      ? `Arquivos alterados depois da indexação foram omitidos: ${outcome.staleFiles.join(", ")}.`
      : undefined;

  if (outcome.hits.length === 0) {
    const text = `Nenhum trecho encontrado para "${input.query}".`;
    return {
      text: staleNote === undefined ? text : `${text}\n${staleNote}`,
      evidence: [],
      lines: [],
      isError: false,
      hits: [],
    };
  }

  const terms = new Set(outcome.queryTerms);
  const output = new OutputBuilder();
  for (const hit of outcome.hits) {
    if (!output.add(`${hit.path}:${hit.startLine}-${hit.endLine}  (pontuação ${hit.score.toFixed(2)})`)) break;
    for (const match of matchingLines(hit, terms, PREVIEW_LINES)) {
      // O mesmo texto que a leitura e o grep mostram para a mesma linha. Assim,
      // duas versões de uma linha no livro de evidências só aparecem se o
      // arquivo mudou entre uma entrega e outra.
      const shown = clipLine(match.text);
      output.add(`    ${match.line} | ${shown}`, { path: hit.path, line: match.line, text: shown });
    }
  }

  const notes = [
    output.full ? "A lista foi cortada por tamanho. Use uma consulta mais específica." : undefined,
    staleNote,
  ].filter((note) => note !== undefined);
  return {
    ...output.build(notes.length > 0 ? notes.join(" ") : undefined),
    hits: outcome.hits.map((hit) => ({
      path: hit.path,
      startLine: hit.startLine,
      endLine: hit.endLine,
      score: hit.score,
    })),
  };
}

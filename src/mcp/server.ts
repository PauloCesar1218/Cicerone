import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult, ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

import { APP_NAME } from "../index/cache.ts";
import { searchStructuredContentShape, toolStructuredContentShape } from "../protocol/evidence.ts";
import {
  AUDIENCE_META_KEY,
  FILE_CHECK_TOOL_NAME,
  fileCheckShape,
  HARNESS_AUDIENCE,
} from "../protocol/file-check.ts";
import type { ToolContext } from "../tools/context.ts";
import { fileCheck } from "../tools/file-check.ts";
import { grepTool, MAX_PATTERN_CHARS } from "../tools/grep.ts";
import { listTool } from "../tools/list.ts";
import type { ToolOutput } from "../tools/output.ts";
import { MAX_READ_LINES, readTool } from "../tools/read.ts";
import { DEFAULT_SEARCH_TOOL_LIMIT, MAX_QUERY_CHARS, searchTool } from "../tools/search.ts";

export const SERVER_VERSION = "0.1.0";

/** Todas as ferramentas apenas leem o repositório e não alcançam nada fora dele. */
const READ_ONLY: ToolAnnotations = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

/**
 * Monta o servidor MCP com as quatro ferramentas de leitura oferecidas ao
 * modelo e uma de conferência, de uso do harness. O servidor não conhece o
 * modelo nem a chave de API: só responde a chamadas de ferramenta.
 */
export function createRepoMcpServer(context: ToolContext): McpServer {
  const server = new McpServer({ name: APP_NAME, version: SERVER_VERSION });

  server.registerTool(
    "search",
    {
      title: "Busca por palavras (BM25)",
      description:
        "Busca por palavras no índice do repositório e devolve os trechos mais relevantes, " +
        "com caminho, intervalo de linhas e algumas linhas de amostra. Boa para começar " +
        "quando você não sabe onde algo está. Compara palavras, não significado: use os " +
        "termos que devem aparecer no código ou na documentação.",
      inputSchema: {
        query: z.string().min(1).max(MAX_QUERY_CHARS).describe("Palavras ou identificadores a procurar."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(20)
          .optional()
          .describe(`Quantidade máxima de trechos. Padrão: ${DEFAULT_SEARCH_TOOL_LIMIT}.`),
      },
      outputSchema: searchStructuredContentShape,
      annotations: READ_ONLY,
    },
    async (input) => {
      const output = await searchTool(context, input);
      return {
        ...toMcpResult(output),
        structuredContent: {
          evidence: [...output.evidence],
          lines: [...output.lines],
          hits: [...(output.hits ?? [])],
        },
      };
    },
  );

  server.registerTool(
    "grep",
    {
      title: "Busca por expressão regular",
      description:
        "Procura linhas que casam com uma expressão regular (sintaxe do JavaScript) e devolve " +
        "caminho, número da linha e o texto da linha. Boa para achar todas as ocorrências de " +
        "um nome exato. A busca é interrompida se demorar demais.",
      inputSchema: {
        pattern: z.string().min(1).max(MAX_PATTERN_CHARS).describe("Expressão regular."),
        path: z.string().optional().describe("Arquivo ou pasta a que a busca fica restrita."),
        ignore_case: z.boolean().optional().describe("Ignora maiúsculas e minúsculas."),
      },
      outputSchema: toolStructuredContentShape,
      annotations: READ_ONLY,
    },
    async (input) => toMcpResult(await grepTool(context, input)),
  );

  server.registerTool(
    "read",
    {
      title: "Leitura de linhas",
      description:
        `Lê um intervalo de linhas de um arquivo, com o número de cada linha. Devolve no máximo ` +
        `${MAX_READ_LINES} linhas por chamada; peça só o intervalo de que precisa.`,
      inputSchema: {
        path: z.string().min(1).describe("Caminho relativo à raiz do repositório."),
        start_line: z.number().int().min(1).optional().describe("Primeira linha. Padrão: 1."),
        end_line: z.number().int().min(1).optional().describe("Última linha, inclusive."),
      },
      outputSchema: toolStructuredContentShape,
      annotations: READ_ONLY,
    },
    async (input) => toMcpResult(await readTool(context, input)),
  );

  server.registerTool(
    "list",
    {
      title: "Listagem de pasta",
      description:
        "Lista o conteúdo direto de uma pasta: subpastas, com a quantidade de arquivos abaixo " +
        "delas, e arquivos. Boa para conhecer a estrutura do repositório.",
      inputSchema: {
        directory: z.string().optional().describe("Pasta relativa à raiz. Padrão: a raiz."),
      },
      outputSchema: toolStructuredContentShape,
      annotations: READ_ONLY,
    },
    async (input) => toMcpResult(await listTool(context, input)),
  );

  // Ferramenta de uso do harness, e não do modelo: valida no disco as citações
  // da resposta final. O agente a reconhece pelo metadado e não a oferece ao modelo.
  server.registerTool(
    FILE_CHECK_TOOL_NAME,
    {
      title: "Conferência de arquivo",
      description:
        "Uso interno do agente para conferir citações: diz se um arquivo pode ser lido e quantas " +
        "linhas ele tem. Não mostra o conteúdo do arquivo.",
      inputSchema: {
        path: z.string().min(1).describe("Caminho relativo à raiz do repositório."),
      },
      outputSchema: fileCheckShape,
      annotations: READ_ONLY,
      _meta: { [AUDIENCE_META_KEY]: HARNESS_AUDIENCE },
    },
    async (input) => {
      const check = await fileCheck(context, input.path);
      return { content: [{ type: "text", text: JSON.stringify(check) }], structuredContent: check };
    },
  );

  return server;
}

function toMcpResult(output: ToolOutput): CallToolResult {
  return {
    content: [{ type: "text", text: output.text }],
    structuredContent: { evidence: [...output.evidence], lines: [...output.lines] },
    isError: output.isError,
  };
}

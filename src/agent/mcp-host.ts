import { fileURLToPath } from "node:url";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";

import { APP_NAME } from "../index/cache.ts";
import { ToolStructuredContentSchema } from "../protocol/evidence.ts";
import {
  AUDIENCE_META_KEY,
  FILE_CHECK_TOOL_NAME,
  FileCheckSchema,
  HARNESS_AUDIENCE,
} from "../protocol/file-check.ts";
import type { FileCheck } from "../protocol/file-check.ts";
import type { ModelTool } from "./model.ts";
import type { ToolHost, ToolOutcome } from "./tool-host.ts";

export interface McpToolHost extends ToolHost {
  close(): Promise<void>;
}

export interface ServerProcessOptions {
  readonly repository: string;
  readonly cacheDir?: string | undefined;
  /** Para onde vai a saída de erro do servidor. Padrão: a mesma do agente. */
  readonly stderr?: "inherit" | "ignore" | undefined;
}

/**
 * Prepara o servidor MCP como um processo filho que fala por stdio.
 *
 * O processo filho recebe só as variáveis de ambiente básicas que o SDK de MCP
 * repassa por padrão. A chave de API do modelo fica no agente e não chega ao
 * servidor, que é quem lê os arquivos.
 */
export function serverProcessTransport(options: ServerProcessOptions): Transport {
  const entry = fileURLToPath(new URL("../mcp/stdio.ts", import.meta.url));
  const args = [entry, options.repository];
  if (options.cacheDir !== undefined) args.push("--cache-dir", options.cacheDir);

  return new StdioClientTransport({
    command: process.execPath,
    args,
    stderr: options.stderr ?? "inherit",
  });
}

/** Conecta-se a um servidor MCP e o apresenta ao laço do agente como fonte de ferramentas. */
export async function connectToolHost(transport: Transport): Promise<McpToolHost> {
  const client = new Client({ name: `${APP_NAME}-agente`, version: "0.1.0" });
  await client.connect(transport);

  /** Nomes das ferramentas que o modelo pode chamar. Preenchido ao listar. */
  let offered: ReadonlySet<string> | undefined;

  async function listTools(): Promise<ModelTool[]> {
    // As ferramentas são descobertas no servidor: o agente não as conhece de antemão.
    const { tools } = await client.listTools();
    // As de uso do harness não são oferecidas ao modelo.
    const forModel = tools.filter((tool) => tool._meta?.[AUDIENCE_META_KEY] !== HARNESS_AUDIENCE);
    offered = new Set(forModel.map((tool) => tool.name));
    return forModel.map((tool) => ({
      name: tool.name,
      description: tool.description ?? "",
      // O esquema JSON do servidor é repassado ao modelo sem alteração.
      input_schema: tool.inputSchema as ModelTool["input_schema"],
    }));
  }

  return {
    listTools,

    async callTool(name: string, input: unknown): Promise<ToolOutcome> {
      // O modelo só alcança o que lhe foi oferecido, mesmo que peça outra ferramenta pelo nome.
      offered ??= new Set((await listTools()).map((tool) => tool.name));
      if (!offered.has(name)) throw new Error(`Ferramenta desconhecida: ${name}`);

      const result = await client.callTool({ name, arguments: isRecord(input) ? input : {} });

      const blocks = Array.isArray(result.content) ? result.content : [];
      const text = blocks
        .filter((block): block is { type: "text"; text: string } => isRecord(block) && block["type"] === "text")
        .map((block) => block.text)
        .join("\n");

      const structured = ToolStructuredContentSchema.safeParse(result.structuredContent);
      return {
        text,
        isError: result.isError === true,
        evidence: structured.success ? structured.data.evidence : [],
        lines: structured.success ? structured.data.lines : undefined,
        hits: structured.success ? structured.data.hits : undefined,
      };
    },

    async checkFile(path: string): Promise<FileCheck> {
      const result = await client.callTool({ name: FILE_CHECK_TOOL_NAME, arguments: { path } });
      return FileCheckSchema.parse(result.structuredContent);
    },

    close: () => client.close(),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

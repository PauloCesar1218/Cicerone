import { parseArgs } from "node:util";

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { ensureIndex } from "../index/indexer.ts";
import { Workspace } from "../workspace/workspace.ts";
import { createToolContext } from "../tools/context.ts";
import { createRepoMcpServer } from "./server.ts";

// Ponto de entrada do servidor MCP por stdio:
//
//   node src/mcp/stdio.ts <repositório> [--cache-dir <pasta>]
//
// A saída padrão é o canal do protocolo. Qualquer mensagem para pessoas vai
// para a saída de erro.

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    strict: true,
    options: { "cache-dir": { type: "string" } },
  });
  const [repository, ...rest] = positionals;
  if (repository === undefined || rest.length > 0) {
    throw new Error("Uso: node src/mcp/stdio.ts <repositório> [--cache-dir <pasta>]");
  }

  const workspace = await Workspace.open(repository);
  const context = createToolContext(workspace, { cacheDir: values["cache-dir"] });

  // O índice gravado é reaproveitado se os arquivos não mudaram; senão, é refeito.
  const { reused, report } = await ensureIndex(workspace, {
    cacheDir: context.cacheDir,
    settings: context.settings,
  });
  console.error(
    `[cicerone] índice ${reused ? "reaproveitado" : "recriado"}: ` +
      `${report.indexedFiles} arquivo(s) em ${workspace.root}` +
      (report.notExamined > 0 ? `; ${report.notExamined} não examinado(s) por limite` : ""),
  );

  await createRepoMcpServer(context).connect(new StdioServerTransport());
} catch (error) {
  console.error(`[cicerone] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}

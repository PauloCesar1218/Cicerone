import assert from "node:assert/strict";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";

import { ANSWER_TOOL_NAME } from "../src/agent/answer.ts";
import { connectToolHost, serverProcessTransport } from "../src/agent/mcp-host.ts";
import { makeTempDir, numberedLines, snapshot, writeTree } from "./helpers.ts";

// Estes testes iniciam o servidor MCP de verdade, como outro processo, e falam
// com ele por stdio, do mesmo jeito que o agente faz.

async function setup(t: TestContext): Promise<{ repo: string; cacheDir: string }> {
  const base = await makeTempDir(t);
  const repo = path.join(base, "repo");
  await mkdir(repo);
  await writeTree(repo, {
    "src/pagamento.ts": numberedLines(60, { 45: "export function calcularJurosCompostos() {}" }),
    "README.md": "# Projeto de exemplo\n",
    ".env": "SENHA_SUPERSECRETA=abc123\n",
  });
  return { repo, cacheDir: path.join(base, "cache") };
}

function transportFor(fixture: { repo: string; cacheDir: string }) {
  return serverProcessTransport({ repository: fixture.repo, cacheDir: fixture.cacheDir, stderr: "ignore" });
}

describe("servidor MCP por stdio", () => {
  test("anuncia as quatro ferramentas, todas marcadas como somente leitura", async (t) => {
    const client = new Client({ name: "teste", version: "0.0.0" });
    await client.connect(transportFor(await setup(t)));
    t.after(() => client.close());

    const { tools } = await client.listTools();

    assert.deepEqual(tools.map((tool) => tool.name).sort(), ["grep", "list", "read", "search"]);
    for (const tool of tools) {
      assert.equal(tool.annotations?.readOnlyHint, true, tool.name);
      assert.equal(tool.annotations?.destructiveHint, false, tool.name);
      assert.equal(tool.annotations?.openWorldHint, false, tool.name);
      assert.ok((tool.description ?? "").length > 0, tool.name);
    }
    // A ferramenta de resposta final pertence ao agente, não ao servidor.
    assert.equal(tools.some((tool) => tool.name === ANSWER_TOOL_NAME), false);
  });

  test("o agente descobre as ferramentas e recebe texto e evidência de cada chamada", async (t) => {
    const host = await connectToolHost(transportFor(await setup(t)));
    t.after(() => host.close());

    const tools = await host.listTools();
    assert.deepEqual(tools.map((tool) => tool.name).sort(), ["grep", "list", "read", "search"]);
    assert.equal(tools.every((tool) => tool.input_schema.type === "object"), true);

    const read = await host.callTool("read", { path: "src/pagamento.ts", start_line: 44, end_line: 46 });
    assert.equal(read.isError, false);
    assert.match(read.text, /45 \| export function calcularJurosCompostos\(\) \{\}/);
    assert.deepEqual(read.evidence, [{ path: "src/pagamento.ts", startLine: 44, endLine: 46 }]);

    const grep = await host.callTool("grep", { pattern: "calcular\\w+" });
    assert.deepEqual(grep.evidence, [{ path: "src/pagamento.ts", startLine: 45, endLine: 45 }]);

    // O índice é criado pelo servidor ao iniciar, então a busca funciona sem preparo.
    const search = await host.callTool("search", { query: "calcularJurosCompostos" });
    assert.match(search.text, /^src\/pagamento\.ts:41-60 /);

    const list = await host.callTool("list", {});
    assert.match(list.text, /src\/ {2}\(1 arquivo\(s\)\)/);
    assert.doesNotMatch(list.text, /\.env/);
  });

  test("pedidos inválidos voltam como erro, sem derrubar o servidor", async (t) => {
    const host = await connectToolHost(transportFor(await setup(t)));
    t.after(() => host.close());

    const outside = await host.callTool("read", { path: "../../etc/passwd" });
    const secret = await host.callTool("read", { path: ".env" });
    const badInput = await host.callTool("read", { path: "README.md", start_line: 0 });
    const unknown = await host.callTool("apagar", { path: "README.md" });

    assert.equal(outside.isError, true);
    assert.equal(secret.isError, true);
    assert.doesNotMatch(secret.text, /SENHA_SUPERSECRETA/);
    assert.equal(badInput.isError, true);
    assert.equal(unknown.isError, true);

    const stillWorks = await host.callTool("read", { path: "README.md" });
    assert.match(stillWorks.text, /1 \| # Projeto de exemplo/);
  });

  test("não altera nada no repositório, nem ao indexar na inicialização", async (t) => {
    const fixture = await setup(t);
    const before = await snapshot(fixture.repo);

    const host = await connectToolHost(transportFor(fixture));
    await host.callTool("search", { query: "juros" });
    await host.callTool("grep", { pattern: "juros", ignore_case: true });
    await host.callTool("read", { path: "README.md" });
    await host.callTool("list", { directory: "src" });
    await host.close();

    assert.deepEqual(await snapshot(fixture.repo), before);
  });

  test("reaproveita o índice entre inícios e o refaz quando um arquivo muda", async (t) => {
    const fixture = await setup(t);

    /** Inicia o servidor, faz uma busca, encerra e devolve quando o índice em uso foi gravado. */
    async function session(query: string): Promise<{ indexedAt: string; found: boolean }> {
      const host = await connectToolHost(transportFor(fixture));
      const result = await host.callTool("search", { query });
      await host.close();

      const [repositoryKey] = await readdir(fixture.cacheDir);
      const cache = JSON.parse(
        await readFile(path.join(fixture.cacheDir, repositoryKey ?? "", "index.json"), "utf8"),
      ) as { createdAt: string };
      return { indexedAt: cache.createdAt, found: /^\S+:\d+-\d+ /.test(result.text) };
    }

    const first = await session("calcularJurosCompostos");
    const second = await session("calcularJurosCompostos");
    assert.equal(first.found, true);
    assert.equal(second.indexedAt, first.indexedAt);

    await writeFile(path.join(fixture.repo, "src", "novo.ts"), "export const taxaSelic = 0.1;\n");
    const third = await session("taxaSelic");
    assert.notEqual(third.indexedAt, first.indexedAt);
    assert.equal(third.found, true);
  });

  test("não inicia quando o cache ficaria dentro do repositório", async (t) => {
    const fixture = await setup(t);
    const before = await snapshot(fixture.repo);

    await assert.rejects(
      connectToolHost(
        serverProcessTransport({
          repository: fixture.repo,
          cacheDir: path.join(fixture.repo, "cache"),
          stderr: "ignore",
        }),
      ),
    );
    assert.deepEqual(await snapshot(fixture.repo), before);
  });
});

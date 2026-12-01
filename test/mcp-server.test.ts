import assert from "node:assert/strict";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";

import { ANSWER_TOOL_NAME } from "../src/agent/answer.ts";
import { connectToolHost, serverProcessTransport } from "../src/agent/mcp-host.ts";
import { AUDIENCE_META_KEY, FILE_CHECK_TOOL_NAME, HARNESS_AUDIENCE } from "../src/protocol/file-check.ts";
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
  test("anuncia quatro ferramentas para o modelo e uma para o harness, todas somente leitura", async (t) => {
    const client = new Client({ name: "teste", version: "0.0.0" });
    await client.connect(transportFor(await setup(t)));
    t.after(() => client.close());

    const { tools } = await client.listTools();

    assert.deepEqual(tools.map((tool) => tool.name).sort(), ["grep", "line_count", "list", "read", "search"]);
    // Só a ferramenta de conferência é marcada como de uso do harness.
    assert.deepEqual(
      tools.filter((tool) => tool._meta?.[AUDIENCE_META_KEY] === HARNESS_AUDIENCE).map((tool) => tool.name),
      [FILE_CHECK_TOOL_NAME],
    );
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
    // O texto de cada linha vem junto, em forma de dados, igual ao que o modelo recebe.
    assert.deepEqual(read.lines, [
      { path: "src/pagamento.ts", line: 44, text: "// linha 44" },
      { path: "src/pagamento.ts", line: 45, text: "export function calcularJurosCompostos() {}" },
      { path: "src/pagamento.ts", line: 46, text: "// linha 46" },
    ]);

    const grep = await host.callTool("grep", { pattern: "calcular\\w+" });
    assert.deepEqual(grep.evidence, [{ path: "src/pagamento.ts", startLine: 45, endLine: 45 }]);
    assert.deepEqual(grep.lines, [{ path: "src/pagamento.ts", line: 45, text: "export function calcularJurosCompostos() {}" }]);

    // O índice é criado pelo servidor ao iniciar, então a busca funciona sem preparo.
    const search = await host.callTool("search", { query: "calcularJurosCompostos" });
    assert.match(search.text, /^src\/pagamento\.ts:41-60 /);
    assert.deepEqual(search.lines, [{ path: "src/pagamento.ts", line: 45, text: "export function calcularJurosCompostos() {}" }]);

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

    assert.equal(outside.isError, true);
    assert.equal(secret.isError, true);
    assert.doesNotMatch(secret.text, /SENHA_SUPERSECRETA/);
    assert.equal(badInput.isError, true);
    // Uma ferramenta que não foi oferecida ao modelo é recusada pelo agente, sem ir ao servidor.
    await assert.rejects(host.callTool("apagar", { path: "README.md" }), /Ferramenta desconhecida: apagar/);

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

  test("a ferramenta de conferência não é oferecida ao modelo nem pode ser chamada por ele", async (t) => {
    const host = await connectToolHost(transportFor(await setup(t)));
    t.after(() => host.close());

    const offered = (await host.listTools()).map((tool) => tool.name);
    assert.equal(offered.includes(FILE_CHECK_TOOL_NAME), false);
    // Mesmo que o modelo peça a ferramenta pelo nome, o agente não a executa.
    await assert.rejects(host.callTool(FILE_CHECK_TOOL_NAME, { path: "README.md" }), /Ferramenta desconhecida/);
  });

  test("a recusa vale mesmo que o modelo chame antes de as ferramentas serem listadas", async (t) => {
    const host = await connectToolHost(transportFor(await setup(t)));
    t.after(() => host.close());

    await assert.rejects(host.callTool(FILE_CHECK_TOOL_NAME, { path: "README.md" }), /Ferramenta desconhecida/);
    const read = await host.callTool("read", { path: "README.md" });
    assert.equal(read.isError, false);
  });

  test("o harness confere no disco se o arquivo existe e quantas linhas tem, sem ver o conteúdo", async (t) => {
    const fixture = await setup(t);
    const host = await connectToolHost(transportFor(fixture));
    t.after(() => host.close());

    assert.deepEqual(await host.checkFile("src/pagamento.ts"), {
      available: true,
      path: "src/pagamento.ts",
      lineCount: 60,
    });
    // O caminho devolvido é o mesmo que as ferramentas de leitura usam.
    assert.deepEqual(await host.checkFile("./src/../src/pagamento.ts"), {
      available: true,
      path: "src/pagamento.ts",
      lineCount: 60,
    });
    for (const unavailable of [".env", "nao-existe.ts", "../../etc/passwd"]) {
      assert.deepEqual(await host.checkFile(unavailable), { available: false, path: unavailable, lineCount: 0 });
    }

    // A conferência reflete o disco no momento do pedido.
    await writeFile(path.join(fixture.repo, "src", "pagamento.ts"), numberedLines(7));
    assert.equal((await host.checkFile("src/pagamento.ts")).lineCount, 7);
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

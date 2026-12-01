import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";

import { buildIndex } from "../src/index/indexer.ts";
import { Workspace } from "../src/workspace/workspace.ts";
import { createToolContext } from "../src/tools/context.ts";
import type { ToolContext } from "../src/tools/context.ts";
import { fileCheck } from "../src/tools/file-check.ts";
import { grepTool, MAX_PATTERN_CHARS } from "../src/tools/grep.ts";
import { listTool } from "../src/tools/list.ts";
import { MAX_LINE_CHARS, MAX_RESULT_CHARS } from "../src/tools/output.ts";
import { MAX_READ_LINES, readTool } from "../src/tools/read.ts";
import { searchTool } from "../src/tools/search.ts";
import { maskedToken } from "../src/workspace/masking.ts";
import { FAKE_TOKENS } from "./fake-tokens.ts";
import { makeTempDir, numberedLines, snapshot, writeTree } from "./helpers.ts";

const APP = numberedLines(250, {
  12: "export function abrirConta(titular: string) {",
  13: "  return criarConta(titular);",
  90: "const LIMITE_DIARIO = 1000;",
});

/** Repositório de exemplo, sem Git, e um contexto com limite de tempo curto para o grep. */
async function setup(t: TestContext): Promise<{ context: ToolContext; base: string }> {
  const base = await makeTempDir(t);
  const repo = path.join(base, "repo");
  await mkdir(repo);
  await writeTree(repo, {
    "src/app.ts": APP,
    "src/util/texto.ts": "export function maiusculas(valor: string) {\n  return valor.toUpperCase();\n}\n",
    "docs/guia.md": "# Guia\n\nPara abrir uma conta use abrirConta.\n",
    "largo.txt": numberedLines(MAX_READ_LINES, {}).replaceAll("// linha", "x".repeat(300)),
    // Uma linha que faz a expressão (a+)+$ demorar um tempo exponencial.
    "armadilha.txt": `${"a".repeat(40)}!\n`,
    "imagem.bin": new Uint8Array([0x89, 0x50, 0x00, 0x01]),
    ".env": "SENHA_SUPERSECRETA=abc123\n",
    "node_modules/pacote/index.js": "module.exports = 'abrirConta';\n",
  });
  const workspace = await Workspace.open(repo);
  const context = createToolContext(workspace, { cacheDir: path.join(base, "cache"), grepTimeoutMs: 400 });
  return { context, base };
}

describe("ferramenta list", () => {
  test("mostra pastas com contagem e arquivos, sem segredos nem pastas ignoradas", async (t) => {
    const { context } = await setup(t);
    const output = await listTool(context, {});

    assert.equal(output.isError, false);
    assert.deepEqual(output.text.split("\n"), [
      "Conteúdo de .: 2 pasta(s) e 3 arquivo(s).",
      "docs/  (1 arquivo(s))",
      "src/  (2 arquivo(s))",
      "armadilha.txt",
      "imagem.bin",
      "largo.txt",
    ]);
    assert.deepEqual(output.evidence, []);
  });

  test("lista uma subpasta com caminhos relativos à raiz", async (t) => {
    const { context } = await setup(t);
    const output = await listTool(context, { directory: "./src/" });

    assert.deepEqual(output.text.split("\n"), [
      "Conteúdo de src: 1 pasta(s) e 1 arquivo(s).",
      "src/util/  (1 arquivo(s))",
      "src/app.ts",
    ]);
  });

  for (const directory of ["..", "src/../..", "/etc", "nao-existe", "node_modules", "src/app.ts"]) {
    test(`pasta indisponível: ${directory}`, async (t) => {
      const { context } = await setup(t);
      const output = await listTool(context, { directory });
      assert.equal(output.isError, true);
      assert.match(output.text, /^Caminho indisponível/);
    });
  }
});

describe("ferramenta read", () => {
  test("devolve as linhas pedidas, numeradas, e as registra como evidência", async (t) => {
    const { context } = await setup(t);
    const output = await readTool(context, { path: "src/app.ts", start_line: 11, end_line: 13 });

    assert.equal(output.isError, false);
    assert.deepEqual(output.text.split("\n"), [
      "src/app.ts, linhas 11-13 de 250",
      "11 | // linha 11",
      "12 | export function abrirConta(titular: string) {",
      "13 |   return criarConta(titular);",
    ]);
    assert.deepEqual(output.evidence, [{ path: "src/app.ts", startLine: 11, endLine: 13 }]);
    // O texto de cada linha, exatamente como aparece no resultado.
    assert.deepEqual(output.lines, [
      { path: "src/app.ts", line: 11, text: "// linha 11" },
      { path: "src/app.ts", line: 12, text: "export function abrirConta(titular: string) {" },
      { path: "src/app.ts", line: 13, text: "  return criarConta(titular);" },
    ]);
  });

  test("sem intervalo, lê do início até o limite de linhas e diz como continuar", async (t) => {
    const { context } = await setup(t);
    const output = await readTool(context, { path: "src/app.ts" });

    assert.deepEqual(output.evidence, [{ path: "src/app.ts", startLine: 1, endLine: MAX_READ_LINES }]);
    assert.match(output.text, new RegExp(`Para continuar, peça start_line=${MAX_READ_LINES + 1}\\.`));
  });

  test("corta por tamanho em uma linha inteira, e a evidência cobre só o que foi mostrado", async (t) => {
    const { context } = await setup(t);
    const output = await readTool(context, { path: "largo.txt" });

    assert.ok(output.text.length <= MAX_RESULT_CHARS);
    const [range] = output.evidence;
    assert.ok(range !== undefined && range.endLine < MAX_READ_LINES);
    // A última linha mostrada é exatamente a última linha registrada como evidência.
    const shownNumbers = output.text
      .split("\n")
      .map((line) => /^(\d+) \| /.exec(line)?.[1])
      .filter((value) => value !== undefined)
      .map(Number);
    assert.equal(shownNumbers.at(-1), range.endLine);
    assert.equal(shownNumbers.length, range.endLine);
    assert.deepEqual(
      output.lines.map((shown) => shown.line),
      shownNumbers,
    );
    assert.match(output.text, new RegExp(`peça start_line=${range.endLine + 1}\\.`));
  });

  test("linha longa no grep e na busca: o texto registrado também é o cortado", async (t) => {
    const { context } = await setup(t);
    const long = `export const marcadorLongo = "${"b".repeat(MAX_LINE_CHARS)}";`;
    await writeTree(context.workspace.root, { "longa-grep.ts": `${long}\n` });
    await buildIndex(context.workspace, { cacheDir: context.cacheDir });

    const expected = `${long.slice(0, MAX_LINE_CHARS)}…`;
    const grep = await grepTool(context, { pattern: "marcadorLongo" });
    const search = await searchTool(context, { query: "marcadorLongo" });

    assert.deepEqual(grep.lines, [{ path: "longa-grep.ts", line: 1, text: expected }]);
    assert.deepEqual(search.lines, [{ path: "longa-grep.ts", line: 1, text: expected }]);
  });

  test("linha longa: o texto registrado é o cortado, igual ao que aparece no resultado", async (t) => {
    const { context } = await setup(t);
    await writeTree(context.workspace.root, { "longa.ts": `${"a".repeat(MAX_LINE_CHARS + 50)}\n` });
    const output = await readTool(context, { path: "longa.ts" });

    const shown = output.lines[0]?.text ?? "";
    // O modelo recebe a linha cortada; é ela, e não a linha inteira, que fica registrada.
    assert.equal(shown, `${"a".repeat(MAX_LINE_CHARS)}…`);
    assert.ok(output.text.split("\n").includes(`1 | ${shown}`));
  });

  test("linha inicial além do fim do arquivo é erro", async (t) => {
    const { context } = await setup(t);
    const output = await readTool(context, { path: "docs/guia.md", start_line: 99 });
    assert.equal(output.isError, true);
    assert.match(output.text, /tem 3 linha\(s\); a linha 99 não existe/);
  });

  test("intervalo invertido é erro", async (t) => {
    const { context } = await setup(t);
    const output = await readTool(context, { path: "src/app.ts", start_line: 20, end_line: 10 });
    assert.equal(output.isError, true);
  });

  test("arquivo binário é erro", async (t) => {
    const { context } = await setup(t);
    const output = await readTool(context, { path: "imagem.bin" });
    assert.equal(output.isError, true);
    assert.match(output.text, /não é um arquivo de texto/);
  });

  test("segredo, pasta ignorada, caminho de fora e inexistente recebem a mesma resposta", async (t) => {
    const { context, base } = await setup(t);
    const requests = [".env", "node_modules/pacote/index.js", "../cache", path.join(base, "repo", "src", "app.ts"), "nao-existe.ts"];

    const answers = new Set<string>();
    for (const requested of requests) {
      const output = await readTool(context, { path: requested });
      assert.equal(output.isError, true, requested);
      assert.deepEqual(output.evidence, []);
      answers.add(output.text.replace(requested, "<caminho>"));
    }
    assert.equal(answers.size, 1);
  });
});

describe("conferência de arquivo (uso do harness)", () => {
  test("informa que o arquivo existe, o caminho usado pelas ferramentas e o número de linhas", async (t) => {
    const { context } = await setup(t);
    assert.deepEqual(await fileCheck(context, "src/app.ts"), { available: true, path: "src/app.ts", lineCount: 250 });
    assert.deepEqual(await fileCheck(context, "./docs/../src/app.ts"), {
      available: true,
      path: "src/app.ts",
      lineCount: 250,
    });
  });

  test("conta as linhas como a ferramenta de leitura", async (t) => {
    const { context } = await setup(t);
    const check = await fileCheck(context, "docs/guia.md");
    const read = await readTool(context, { path: "docs/guia.md" });

    assert.equal(check.lineCount, 3);
    assert.match(read.text, /^docs\/guia\.md, linhas 1-3 de 3\n/);
  });

  test("dá como indisponível tudo o que a leitura recusaria, sem dizer por quê", async (t) => {
    const { context, base } = await setup(t);
    const requests = [
      ".env",
      "node_modules/pacote/index.js",
      "../cache",
      path.join(base, "repo", "src", "app.ts"),
      "nao-existe.ts",
      "imagem.bin",
      "src",
    ];
    for (const requested of requests) {
      assert.deepEqual(
        await fileCheck(context, requested),
        { available: false, path: requested, lineCount: 0 },
        requested,
      );
    }
  });
});

describe("ferramenta grep", () => {
  test("devolve caminho, linha e texto, e registra cada linha como evidência", async (t) => {
    const { context } = await setup(t);
    const output = await grepTool(context, { pattern: "abrirConta|criarConta" });

    assert.equal(output.isError, false);
    assert.deepEqual(output.text.split("\n"), [
      "docs/guia.md:3: Para abrir uma conta use abrirConta.",
      "src/app.ts:12: export function abrirConta(titular: string) {",
      "src/app.ts:13:   return criarConta(titular);",
    ]);
    assert.deepEqual(output.evidence, [
      { path: "docs/guia.md", startLine: 3, endLine: 3 },
      { path: "src/app.ts", startLine: 12, endLine: 13 },
    ]);
    assert.deepEqual(output.lines, [
      { path: "docs/guia.md", line: 3, text: "Para abrir uma conta use abrirConta." },
      { path: "src/app.ts", line: 12, text: "export function abrirConta(titular: string) {" },
      { path: "src/app.ts", line: 13, text: "  return criarConta(titular);" },
    ]);
  });

  test("aceita expressão regular", async (t) => {
    const { context } = await setup(t);
    const output = await grepTool(context, { pattern: "^const [A-Z_]+ = \\d+;$" });
    assert.deepEqual(output.text.split("\n"), ["src/app.ts:90: const LIMITE_DIARIO = 1000;"]);
  });

  test("diferencia maiúsculas por padrão e ignora quando pedido", async (t) => {
    const { context } = await setup(t);
    const strict = await grepTool(context, { pattern: "limite_diario" });
    const relaxed = await grepTool(context, { pattern: "limite_diario", ignore_case: true });

    assert.match(strict.text, /^Nenhuma linha encontrada/);
    assert.equal(strict.isError, false);
    assert.match(relaxed.text, /src\/app\.ts:90:/);
  });

  test("restringe a busca a uma pasta ou a um arquivo", async (t) => {
    const { context } = await setup(t);
    const inDocs = await grepTool(context, { pattern: "abrirConta", path: "docs" });
    const inFile = await grepTool(context, { pattern: "abrirConta", path: "src/app.ts" });

    assert.deepEqual(inDocs.text.split("\n"), ["docs/guia.md:3: Para abrir uma conta use abrirConta."]);
    assert.deepEqual(inFile.text.split("\n"), ["src/app.ts:12: export function abrirConta(titular: string) {"]);
  });

  test("não procura em arquivos de segredo nem em pastas ignoradas", async (t) => {
    const { context } = await setup(t);
    const secret = await grepTool(context, { pattern: "SENHA_SUPERSECRETA" });
    const ignored = await grepTool(context, { pattern: "module\\.exports" });

    assert.match(secret.text, /^Nenhuma linha encontrada/);
    assert.match(ignored.text, /^Nenhuma linha encontrada/);
  });

  test("corta resultados longos e avisa que há mais", async (t) => {
    const { context } = await setup(t);
    const output = await grepTool(context, { pattern: "linha", path: "src/app.ts" });

    assert.ok(output.text.length <= MAX_RESULT_CHARS);
    assert.match(output.text, /Há mais linhas além das mostradas/);
  });

  test("expressão regular inválida é erro, sem iniciar a busca", async (t) => {
    const { context } = await setup(t);
    const output = await grepTool(context, { pattern: "(sem fechar" });
    assert.equal(output.isError, true);
    assert.match(output.text, /^Expressão regular inválida/);
  });

  test("padrão longo demais é erro", async (t) => {
    const { context } = await setup(t);
    const output = await grepTool(context, { pattern: "a".repeat(MAX_PATTERN_CHARS + 1) });
    assert.equal(output.isError, true);
  });

  test("caminho de fora ou inexistente é indisponível", async (t) => {
    const { context } = await setup(t);
    for (const requested of ["..", "/etc", "nao-existe"]) {
      const output = await grepTool(context, { pattern: "x", path: requested });
      assert.match(output.text, /^Caminho indisponível/, requested);
    }
  });

  test("expressão que trava é interrompida por tempo, e a ferramenta continua funcionando", { timeout: 5000 }, async (t) => {
    const { context } = await setup(t);
    const started = Date.now();
    const stuck = await grepTool(context, { pattern: "(a+)+$", path: "armadilha.txt" });
    const elapsed = Date.now() - started;

    assert.equal(stuck.isError, true);
    assert.match(stuck.text, /passou do limite de 400 ms e foi interrompida/);
    assert.ok(elapsed < 3000, `levou ${elapsed} ms`);

    const after = await grepTool(context, { pattern: "LIMITE_DIARIO" });
    assert.match(after.text, /src\/app\.ts:90:/);
  });
});

describe("ferramenta search", () => {
  test("devolve trechos com linhas de amostra, que valem como evidência", async (t) => {
    const { context } = await setup(t);
    await buildIndex(context.workspace, { cacheDir: context.cacheDir });
    const output = await searchTool(context, { query: "abrirConta" });

    assert.equal(output.isError, false);
    // O trecho curto da documentação fica acima do trecho longo do código: o BM25
    // favorece trechos menores quando o termo aparece o mesmo número de vezes.
    assert.deepEqual(
      output.text.split("\n").map((line) => line.replace(/\(pontuação \d+\.\d\d\)/, "(pontuação)")),
      [
        "docs/guia.md:1-3  (pontuação)",
        "    3 | Para abrir uma conta use abrirConta.",
        "src/app.ts:1-40  (pontuação)",
        "    12 | export function abrirConta(titular: string) {",
        "    13 |   return criarConta(titular);",
      ],
    );
    assert.deepEqual(output.evidence, [
      { path: "docs/guia.md", startLine: 3, endLine: 3 },
      { path: "src/app.ts", startLine: 12, endLine: 13 },
    ]);
    // O mesmo texto que a leitura e o grep entregam para essas linhas.
    assert.deepEqual(output.lines, [
      { path: "docs/guia.md", line: 3, text: "Para abrir uma conta use abrirConta." },
      { path: "src/app.ts", line: 12, text: "export function abrirConta(titular: string) {" },
      { path: "src/app.ts", line: 13, text: "  return criarConta(titular);" },
    ]);
  });

  test("devolve também os trechos em forma de dados, com o intervalo inteiro de cada um", async (t) => {
    const { context } = await setup(t);
    await buildIndex(context.workspace, { cacheDir: context.cacheDir });
    const output = await searchTool(context, { query: "abrirConta" });

    // A linha de base de chamada única usa estes intervalos para ler os trechos.
    // O intervalo é o do trecho inteiro, e não só o das linhas de amostra:
    // por isso ele não entra na evidência, que continua sendo só o que foi mostrado.
    assert.deepEqual(
      output.hits?.map((hit) => `${hit.path}:${hit.startLine}-${hit.endLine}`),
      ["docs/guia.md:1-3", "src/app.ts:1-40"],
    );
    assert.ok(output.hits?.every((hit) => hit.score > 0));
  });

  test("respeita a quantidade máxima de trechos", async (t) => {
    const { context } = await setup(t);
    await buildIndex(context.workspace, { cacheDir: context.cacheDir });
    const output = await searchTool(context, { query: "abrirConta", limit: 1 });

    assert.equal(output.text.split("\n").filter((line) => /^\S+:\d+-\d+ /.test(line)).length, 1);
  });

  test("sem resultado não é erro e não gera evidência", async (t) => {
    const { context } = await setup(t);
    await buildIndex(context.workspace, { cacheDir: context.cacheDir });
    const output = await searchTool(context, { query: "kubernetes" });

    assert.deepEqual(output, {
      text: 'Nenhum trecho encontrado para "kubernetes".',
      evidence: [],
      lines: [],
      isError: false,
      hits: [],
    });
  });

  test("sem índice, devolve erro que orienta a indexar", async (t) => {
    const { context } = await setup(t);
    const output = await searchTool(context, { query: "abrirConta" });
    assert.equal(output.isError, true);
    assert.match(output.text, /Índice não encontrado/);
  });
});

describe("todas as ferramentas", () => {
  test("não alteram nada no repositório", { timeout: 5000 }, async (t) => {
    const { context } = await setup(t);
    const before = await snapshot(context.workspace.root);

    await buildIndex(context.workspace, { cacheDir: context.cacheDir });
    await listTool(context, {});
    await readTool(context, { path: "src/app.ts" });
    await grepTool(context, { pattern: "abrirConta" });
    await grepTool(context, { pattern: "(a+)+$", path: "armadilha.txt" });
    await searchTool(context, { query: "abrirConta" });

    assert.deepEqual(await snapshot(context.workspace.root), before);
  });
});

describe("ferramentas: tokens mascarados e .ciceroneignore", () => {
  const TOKEN = FAKE_TOKENS.GitHub;
  const MASK = maskedToken("GitHub");

  /** Um arquivo com token, um arquivo escondido pelo .ciceroneignore e um arquivo comum. */
  async function setupGuarded(t: TestContext): Promise<ToolContext> {
    const base = await makeTempDir(t);
    const repo = path.join(base, "repo");
    await mkdir(repo);
    await writeTree(repo, {
      "src/config.ts": `export const url = "https://exemplo.test";\nexport const token = "${TOKEN}";\n`,
      "src/app.ts": "export const app = 1;\n",
      "interno/planos.md": "plano confidencial de lancamento\n",
      ".ciceroneignore": "interno/\n",
    });
    const context = createToolContext(await Workspace.open(repo), { cacheDir: path.join(base, "cache") });
    await buildIndex(context.workspace, { cacheDir: context.cacheDir });
    return context;
  }

  test("read mostra a linha com o token trocado pela máscara", async (t) => {
    const context = await setupGuarded(t);
    const output = await readTool(context, { path: "src/config.ts" });

    assert.equal(output.text.includes(TOKEN), false);
    assert.match(output.text, /^2 \| export const token = "\[token mascarado: GitHub\]";$/m);
  });

  test("grep procura no texto mascarado: não acha o token e nunca o mostra", async (t) => {
    const context = await setupGuarded(t);
    const byPrefix = await grepTool(context, { pattern: "ghp_" });
    const byToken = await grepTool(context, { pattern: TOKEN });
    const byWord = await grepTool(context, { pattern: "token =" });

    assert.match(byPrefix.text, /^Nenhuma linha encontrada/);
    assert.match(byToken.text, /^Nenhuma linha encontrada/);
    assert.equal(byWord.text, `src/config.ts:2: export const token = "${MASK}";`);
    assert.equal(byWord.text.includes(TOKEN), false);
  });

  test("search não acha o token e mostra a linha mascarada", async (t) => {
    const context = await setupGuarded(t);
    const byToken = await searchTool(context, { query: TOKEN });
    const byWord = await searchTool(context, { query: "token" });

    assert.match(byToken.text, /^Nenhum trecho encontrado/);
    assert.equal(byWord.text.includes(TOKEN), false);
    assert.ok(byWord.text.includes(MASK));
  });

  test("o que o .ciceroneignore esconde some de todas as ferramentas", async (t) => {
    const context = await setupGuarded(t);

    const listing = await listTool(context, {});
    assert.doesNotMatch(listing.text, /interno/);
    assert.match((await listTool(context, { directory: "interno" })).text, /^Caminho indisponível/);
    assert.match((await readTool(context, { path: "interno/planos.md" })).text, /^Caminho indisponível/);
    assert.match((await grepTool(context, { pattern: "confidencial" })).text, /^Nenhuma linha encontrada/);
    assert.match((await grepTool(context, { pattern: "plano", path: "interno" })).text, /^Caminho indisponível/);
    assert.match((await searchTool(context, { query: "confidencial lancamento" })).text, /^Nenhum trecho encontrado/);
    assert.deepEqual(await fileCheck(context, "interno/planos.md"), {
      available: false,
      path: "interno/planos.md",
      lineCount: 0,
    });
  });

  test("um arquivo escondido recebe a mesma resposta que um inexistente", async (t) => {
    const context = await setupGuarded(t);
    const hidden = await readTool(context, { path: "interno/planos.md" });
    const missing = await readTool(context, { path: "interno/nao-existe.md" });

    assert.equal(hidden.text.replace("interno/planos.md", "<caminho>"), missing.text.replace("interno/nao-existe.md", "<caminho>"));
  });
});

import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";

import type { ModelClient, ModelTurn } from "../src/agent/model.ts";
import { run } from "../src/cli/run.ts";
import type { Dependencies } from "../src/cli/run.ts";
import { maskedToken } from "../src/workspace/masking.ts";
import { answer, ScriptedModel, toolUse, turn } from "./agent-helpers.ts";
import { FAKE_TOKENS } from "./fake-tokens.ts";
import { makeTempDir, numberedLines, snapshot, writeTree } from "./helpers.ts";
import { askPage, call, eventsOf } from "./web-helpers.ts";

// Ponta a ponta: o comando web sobe o servidor HTTP real, que usa o laço real e
// o servidor MCP real. Só o modelo é falso, seguindo um roteiro. O teste faz o
// papel do navegador.

async function setup(t: TestContext): Promise<{ repo: string; cacheDir: string }> {
  const base = await makeTempDir(t);
  const repo = path.join(base, "repo");
  await mkdir(repo);
  await writeTree(repo, {
    "src/pagamento.ts": numberedLines(60, { 45: "export function calcularJurosCompostos() {}" }),
    "src/config.ts": `export const token = "${FAKE_TOKENS.GitHub}";\n`,
    "README.md": "# Projeto de exemplo\n",
  });
  return { repo, cacheDir: path.join(base, "cache") };
}

interface WebRun {
  readonly code: number;
  readonly out: string;
  readonly err: string;
  /** Quantas vezes o modelo foi criado. */
  readonly modelsCreated: number;
}

/** Roda o comando web e executa `browse` enquanto o servidor está no ar. */
async function runWeb(
  argv: readonly string[],
  model: ModelClient | Error,
  browse: (url: string) => Promise<void>,
  overrides: Partial<Dependencies> = {},
): Promise<WebRun> {
  let modelsCreated = 0;
  const dependencies: Dependencies = {
    createModel: async () => {
      modelsCreated += 1;
      if (model instanceof Error) throw model;
      return model;
    },
    serverStderr: "ignore",
    toolRoot: undefined,
    loadClientScript: async () => "// script de teste",
    serveUntilStopped: browse,
    ...overrides,
  };
  const out: string[] = [];
  const err: string[] = [];
  const code = await run(argv, { out: (line) => out.push(line), err: (line) => err.push(line) }, dependencies);
  return { code, out: out.join("\n"), err: err.join("\n"), modelsCreated };
}

const SCRIPT: readonly ModelTurn[] = [
  turn([toolUse("c1", "search", { query: "calcularJurosCompostos" })]),
  turn([
    toolUse("c2", "read", { path: "src/pagamento.ts", start_line: 44, end_line: 46 }),
    toolUse("c3", "read", { path: "src/config.ts" }),
  ]),
  turn([
    answer("c4", {
      abstain: false,
      claims: [
        {
          text: "Os juros compostos são calculados em calcularJurosCompostos.",
          citations: [
            { path: "src/pagamento.ts", start_line: 44, end_line: 46 },
            { path: "README.md", start_line: 1, end_line: 1 },
            { path: "nao-existe.ts", start_line: 1, end_line: 2 },
          ],
        },
        { text: "Há um token na configuração.", citations: [{ path: "src/config.ts", start_line: 1, end_line: 1 }] },
        { text: "O projeto é só um exemplo.", citations: [{ path: "README.md", start_line: 1, end_line: 1 }] },
      ],
    }),
  ]),
];

describe("comando web", () => {
  test("mostra o endereço local e serve a página sem precisar do modelo", async (t) => {
    const { repo, cacheDir } = await setup(t);
    let page = "";
    let address = "";

    const result = await runWeb(["web", repo, "--port", "0", "--cache-dir", cacheDir], new ScriptedModel([]), async (url) => {
      address = url;
      page = (await call(url)).body;
    });

    assert.equal(result.code, 0);
    assert.equal(result.err, "");
    assert.match(address, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    assert.match(result.out, new RegExp(`^Cicerone no ar em ${address.replaceAll(".", "\\.")}$`, "m"));
    assert.match(page, /<h1>Cicerone<\/h1>/);
    assert.ok(page.includes(repo));
    // Sem pergunta, o modelo nem chega a ser criado: a página abre mesmo sem chave de API.
    assert.equal(result.modelsCreated, 0);
  });

  test("responde a uma pergunta com as etapas e as citações separadas por estado", async (t) => {
    const { repo, cacheDir } = await setup(t);
    const before = await snapshot(repo);
    let events: ReturnType<typeof eventsOf> = [];

    await runWeb(["web", repo, "--port", "0", "--cache-dir", cacheDir], new ScriptedModel(SCRIPT), async (url) => {
      events = eventsOf(await askPage(url, "Onde os juros são calculados?"));
    });

    // As três rodadas chegam como etapas, antes do resultado.
    assert.deepEqual(
      events.map((event) => event.type),
      ["step", "step", "step", "result"],
    );
    assert.deepEqual(events[0], {
      type: "step",
      step: 1,
      title: "Rodada 1",
      calls: [{ name: "search", input: '{"query":"calcularJurosCompostos"}', status: "executada" }],
    });
    assert.deepEqual(
      events[1]?.type === "step" && events[1].calls.map((item) => `${item.name} [${item.status}]`),
      ["read [executada]", "read [executada]"],
    );

    const result = events[3];
    assert.ok(result?.type === "result");
    assert.equal(result.kind, "answer");
    assert.deepEqual(result.claims[0], {
      text: "Os juros compostos são calculados em calcularJurosCompostos.",
      citations: [
        {
          reference: "src/pagamento.ts:44-46",
          state: "verified",
          detail: "3 de 3 linha(s) entregue(s) ao modelo",
          // As linhas citadas vêm junto, com o texto que o modelo recebeu.
          snippet: [
            { line: 44, text: "// linha 44", varied: false },
            { line: 45, text: "export function calcularJurosCompostos() {}", varied: false },
            { line: 46, text: "// linha 46", varied: false },
          ],
        },
        { reference: "README.md:1-1", state: "not_read", detail: "0 de 1 linha(s) entregue(s) ao modelo", snippet: [] },
        { reference: "nao-existe.ts:1-2", state: "invalid", detail: "caminho não verificável pelas ferramentas", snippet: [] },
      ],
    });
    assert.deepEqual(
      result.discarded.map((claim) => claim.text),
      ["O projeto é só um exemplo."],
    );
    assert.equal(result.citationSummary, "2 verificadas, 2 não lidas, 1 inválida");
    assert.equal(
      result.coverageRule,
      "Verificada: arquivo e linhas existem no disco e pelo menos 80% das linhas citadas foram entregues ao modelo. " +
        "É um filtro: não prova que as linhas sustentam a afirmação.",
    );
    assert.equal(result.ledger, "4 linha(s) entregue(s) ao modelo, em 2 arquivo(s)");
    assert.equal(result.usage, "Rodadas: 3 de 8 | Tokens: 300 de entrada, 60 de saída");
    assert.deepEqual(await snapshot(repo), before);
  });

  test("um token do repositório nunca chega à página nem ao modelo", async (t) => {
    const { repo, cacheDir } = await setup(t);
    const model = new ScriptedModel(SCRIPT);
    let body = "";

    await runWeb(["web", repo, "--port", "0", "--cache-dir", cacheDir], model, async (url) => {
      body = (await askPage(url, "Há algum token no código?")).body;
    });

    assert.equal(body.includes(FAKE_TOKENS.GitHub), false);
    assert.equal(JSON.stringify(model.requests).includes(FAKE_TOKENS.GitHub), false);
    // A linha citada aparece, com o token trocado pela máscara.
    const result = eventsOf({ status: 200, headers: {}, body }).at(-1);
    assert.ok(result?.type === "result");
    assert.deepEqual(
      result.claims.flatMap((claim) => claim.citations).find((citation) => citation.reference === "src/config.ts:1-1")
        ?.snippet,
      [{ line: 1, text: `export const token = "${maskedToken("GitHub")}";`, varied: false }],
    );
  });

  test("as linhas exibidas são as que o modelo recebeu, e não o arquivo relido depois", async (t) => {
    const { repo, cacheDir } = await setup(t);
    // O modelo lê as linhas 41 a 48 de pagamento.ts e cita 41 a 50: duas das dez
    // linhas não foram entregues, e a citação é verificada pela regra dos 80%.
    // Antes da resposta, o arquivo muda no disco sem mudar o número de linhas.
    const model = new ScriptedModel([
      turn([toolUse("c1", "read", { path: "src/pagamento.ts", start_line: 41, end_line: 48 })]),
      turn([
        answer("c2", {
          abstain: false,
          claims: [
            {
              text: "Os juros compostos estão em calcularJurosCompostos.",
              citations: [{ path: "src/pagamento.ts", start_line: 41, end_line: 50 }],
            },
          ],
        }),
      ]),
    ]);
    model.beforeTurn = async (turnNumber) => {
      if (turnNumber !== 2) return;
      await writeTree(repo, {
        "src/pagamento.ts": numberedLines(60, {
          45: "export function calcularJurosCompostos() { /* trocado */ }",
          49: "// linha 49 trocada",
        }),
      });
    };
    let events: ReturnType<typeof eventsOf> = [];

    await runWeb(["web", repo, "--port", "0", "--cache-dir", cacheDir], model, async (url) => {
      events = eventsOf(await askPage(url, "Onde estão os juros compostos?"));
    });

    const result = events.at(-1);
    assert.ok(result?.type === "result");
    const citation = result.claims[0]?.citations[0];
    assert.equal(citation?.state, "verified");
    assert.equal(citation?.detail, "8 de 10 linha(s) entregue(s) ao modelo");
    assert.deepEqual(citation?.snippet, [
      { line: 41, text: "// linha 41", varied: false },
      { line: 42, text: "// linha 42", varied: false },
      { line: 43, text: "// linha 43", varied: false },
      { line: 44, text: "// linha 44", varied: false },
      // O texto que o modelo leu, e não o que está no disco agora.
      { line: 45, text: "export function calcularJurosCompostos() {}", varied: false },
      { line: 46, text: "// linha 46", varied: false },
      { line: 47, text: "// linha 47", varied: false },
      { line: 48, text: "// linha 48", varied: false },
      // Citadas, mas nunca entregues: aparecem sem texto, em vez de relidas do disco.
      { line: 49, text: null, varied: false },
      { line: 50, text: null, varied: false },
    ]);
    assert.doesNotMatch(JSON.stringify(result), /trocad/);
  });

  test("uma linha lida duas vezes com textos diferentes aparece marcada, com o último texto", async (t) => {
    const { repo, cacheDir } = await setup(t);
    const model = new ScriptedModel([
      turn([toolUse("c1", "read", { path: "src/pagamento.ts", start_line: 45, end_line: 45 })]),
      turn([toolUse("c2", "read", { path: "src/pagamento.ts", start_line: 45, end_line: 45 })]),
      turn([
        answer("c3", {
          abstain: false,
          claims: [{ text: "Linha 45.", citations: [{ path: "src/pagamento.ts", start_line: 45, end_line: 45 }] }],
        }),
      ]),
    ]);
    // Entre as duas leituras, a linha 45 muda no disco.
    model.beforeTurn = async (turnNumber) => {
      if (turnNumber !== 2) return;
      await writeTree(repo, {
        "src/pagamento.ts": numberedLines(60, { 45: "export function calcularJurosSimples() {}" }),
      });
    };
    let events: ReturnType<typeof eventsOf> = [];

    await runWeb(["web", repo, "--port", "0", "--cache-dir", cacheDir], model, async (url) => {
      events = eventsOf(await askPage(url, "O que está na linha 45?"));
    });

    const result = events.at(-1);
    assert.ok(result?.type === "result");
    assert.deepEqual(result.claims[0]?.citations[0]?.snippet, [
      { line: 45, text: "export function calcularJurosSimples() {}", varied: true },
    ]);
  });

  test("aplica os limites da linha de comando", async (t) => {
    const { repo, cacheDir } = await setup(t);
    let events: ReturnType<typeof eventsOf> = [];
    const model = new ScriptedModel([turn([toolUse("c1", "list", {})]), turn([toolUse("c2", "list", {})])]);

    await runWeb(["web", repo, "--port", "0", "--cache-dir", cacheDir, "--max-steps", "1"], model, async (url) => {
      events = eventsOf(await askPage(url, "pergunta"));
    });

    const result = events.at(-1);
    assert.ok(result?.type === "result");
    assert.equal(result.kind, "abstention");
    assert.match(result.abstentionReason, /limite de 1 rodadas/);
  });

  test("uma falha ao criar o modelo aparece na página como erro, e a página continua no ar", async (t) => {
    const { repo, cacheDir } = await setup(t);
    let events: ReturnType<typeof eventsOf> = [];
    let pageStatus = 0;

    const result = await runWeb(
      ["web", repo, "--port", "0", "--cache-dir", cacheDir],
      new Error("Não foi possível chamar a API do modelo: sem chave."),
      async (url) => {
        events = eventsOf(await askPage(url, "pergunta"));
        pageStatus = (await call(url)).status;
      },
    );

    assert.deepEqual(events, [{ type: "error", message: "Não foi possível chamar a API do modelo: sem chave." }]);
    assert.equal(pageStatus, 200);
    assert.equal(result.code, 0);
  });

  test("encerra o servidor quando o comando termina", async (t) => {
    const { repo, cacheDir } = await setup(t);
    let address = "";
    await runWeb(["web", repo, "--port", "0", "--cache-dir", cacheDir], new ScriptedModel([]), async (url) => {
      address = url;
    });

    await assert.rejects(call(address), /ECONNREFUSED/);
  });

  test("falha antes de subir a página quando o servidor de ferramentas não pode iniciar", async (t) => {
    const { repo } = await setup(t);
    let served = false;

    const result = await runWeb(
      ["web", repo, "--port", "0", "--cache-dir", path.join(repo, "cache")],
      new ScriptedModel([]),
      async () => {
        served = true;
      },
    );

    assert.equal(result.code, 1);
    assert.equal(served, false);
  });

  test("avisa quando a página ainda não foi compilada", async (t) => {
    const { repo, cacheDir } = await setup(t);
    const result = await runWeb(
      ["web", repo, "--port", "0", "--cache-dir", cacheDir],
      new ScriptedModel([]),
      async () => {},
      {
        loadClientScript: async () => {
          throw new Error("A página web ainda não foi compilada. Execute: npm run build:web");
        },
      },
    );

    assert.equal(result.code, 1);
    assert.match(result.err, /Erro: A página web ainda não foi compilada\. Execute: npm run build:web/);
  });

  test("uso incorreto devolve código 2 e a ajuda", async (t) => {
    const { repo, cacheDir } = await setup(t);
    for (const argv of [
      ["web", "--cache-dir", cacheDir],
      ["web", repo, "sobrando", "--cache-dir", cacheDir],
      ["web", repo, "--cache-dir", cacheDir, "--port", "70000"],
      ["web", repo, "--cache-dir", cacheDir, "--port", "abc"],
      ["web", repo, "--cache-dir", cacheDir, "--max-steps", "0"],
    ]) {
      const result = await runWeb(argv, new ScriptedModel([]), async () => {});
      assert.equal(result.code, 2, argv.join(" "));
      assert.match(result.err, /Uso:/);
    }
  });
});

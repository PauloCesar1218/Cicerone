import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";

import { ANSWER_TOOL_NAME } from "../src/agent/answer.ts";
import type { ModelClient } from "../src/agent/model.ts";
import { OFFLINE_NOTICE } from "../src/agent/offline-model.ts";
import { run } from "../src/cli/run.ts";
import type { Dependencies } from "../src/cli/run.ts";
import { answer, ScriptedModel, turn } from "./agent-helpers.ts";
import { makeTempDir, numberedLines, snapshot, writeTree } from "./helpers.ts";
import { askPage, askPageWith, call, eventsOf } from "./web-helpers.ts";

// Ponta a ponta das opções --strategy e --offline, nos comandos ask e web.
// O servidor MCP e o harness são os reais. Com --offline não há modelo nenhum;
// sem ela, o modelo é falso e segue um roteiro.

const QUESTION = "Qual é o prazo de devolução de um livro?";

async function setup(t: TestContext): Promise<{ base: string; repo: string; cacheDir: string }> {
  const base = await makeTempDir(t);
  const repo = path.join(base, "repo");
  await mkdir(repo);
  await writeTree(repo, {
    "docs/regras.md": "# Regras\n\nO prazo de devolução de um livro é de 14 dias corridos.\n",
    "src/pagamento.ts": numberedLines(60, { 45: "export function calcularJurosCompostos() {}" }),
    "README.md": "# Projeto de exemplo\n",
  });
  return { base, repo, cacheDir: path.join(base, "cache") };
}

interface CommandRun {
  readonly code: number;
  readonly out: string;
  readonly err: string;
  /** Quantas vezes o comando pediu o modelo real. */
  readonly modelsCreated: number;
}

interface CommandOptions {
  /** Modelo falso entregue no lugar do real. Sem ele, pedir o modelo é um erro. */
  readonly model?: ModelClient;
  readonly toolRoot?: string;
  /** O que fazer enquanto a página está no ar. Só para o comando web. */
  readonly browse?: (url: string) => Promise<void>;
}

async function runCommand(argv: readonly string[], options: CommandOptions = {}): Promise<CommandRun> {
  let modelsCreated = 0;
  const dependencies: Dependencies = {
    createModel: async () => {
      modelsCreated += 1;
      if (options.model === undefined) throw new Error("O modelo real não deveria ter sido pedido.");
      return options.model;
    },
    serverStderr: "ignore",
    toolRoot: options.toolRoot,
    loadClientScript: async () => "// script de teste",
    serveUntilStopped: options.browse ?? (async () => {}),
  };
  const out: string[] = [];
  const err: string[] = [];
  const code = await run(argv, { out: (line) => out.push(line), err: (line) => err.push(line) }, dependencies);
  return { code, out: out.join("\n"), err: err.join("\n"), modelsCreated };
}

describe("comando ask: modo offline", () => {
  test("responde sem modelo de linguagem, com aviso, etapas e citação verificada", async (t) => {
    const { repo, cacheDir } = await setup(t);
    const before = await snapshot(repo);

    const result = await runCommand(["ask", repo, QUESTION, "--offline", "--cache-dir", cacheDir]);

    assert.equal(result.code, 0);
    assert.equal(result.err, "");
    assert.equal(result.modelsCreated, 0);
    assert.equal(result.out.split("\n")[0], OFFLINE_NOTICE);
    // As mesmas etapas do agente: busca, leitura e resposta final.
    assert.match(result.out, /^ {2}Rodada 1: search \{"query":"Qual é o prazo de devolução de um livro\?"\} \[executada\]$/m);
    assert.match(result.out, /^ {2}Rodada 2: read \{"path":"docs\/regras\.md","start_line":1,"end_line":3\} \[executada\]$/m);
    assert.match(result.out, new RegExp(`^ {2}Rodada 3: ${ANSWER_TOOL_NAME} .* \\[resposta final\\]$`, "m"));
    assert.match(result.out, /^Resposta:$/m);
    assert.match(result.out, /O prazo de devolução de um livro é de 14 dias corridos\./);
    assert.match(result.out, /^ {3}verificada: docs\/regras\.md:1-3 \(3 de 3 linha\(s\) entregue\(s\) ao modelo\)$/m);
    assert.match(result.out, /^Rodadas: 3 de 8 \| Tokens: 0 de entrada, 0 de saída$/m);
    assert.deepEqual(await snapshot(repo), before);
  });

  test("abstém-se quando o repositório não trata da pergunta", async (t) => {
    const { repo, cacheDir } = await setup(t);

    const result = await runCommand(["ask", repo, "Como configurar o Kubernetes?", "--offline", "--cache-dir", cacheDir]);

    assert.equal(result.code, 0);
    assert.match(result.out, /^Abstenção: A busca não encontrou trechos que tratem da pergunta\.$/m);
  });

  test("não lê o arquivo .env: offline, a configuração da API não é usada", async (t) => {
    const { base, repo, cacheDir } = await setup(t);
    const toolRoot = path.join(base, "cicerone");
    await writeTree(toolRoot, { ".env": "CICERONE_MODEL=modelo-do-arquivo\n" });
    const before = process.env["CICERONE_MODEL"];
    t.after(() => {
      if (before === undefined) delete process.env["CICERONE_MODEL"];
      else process.env["CICERONE_MODEL"] = before;
    });

    const result = await runCommand(["ask", repo, QUESTION, "--offline", "--cache-dir", cacheDir], { toolRoot });

    assert.equal(result.code, 0);
    assert.equal(process.env["CICERONE_MODEL"], before);
  });
});

describe("comando ask: estratégia", () => {
  test("com --strategy rag, o harness recupera os trechos e o modelo é chamado uma única vez", async (t) => {
    const { repo, cacheDir } = await setup(t);
    const model = new ScriptedModel([
      turn([
        answer("c1", {
          abstain: false,
          claims: [
            { text: "O prazo é de 14 dias corridos.", citations: [{ path: "docs/regras.md", start_line: 3, end_line: 3 }] },
          ],
        }),
      ]),
    ]);

    const result = await runCommand(["ask", repo, QUESTION, "--strategy", "rag", "--cache-dir", cacheDir], { model });

    assert.equal(result.code, 0);
    assert.equal(result.modelsCreated, 1);
    assert.match(result.out, /^Estratégia: RAG de chamada única \(linha de base\)$/m);
    assert.match(result.out, /^ {2}Recuperação: search \{"query":"Qual é o prazo de devolução de um livro\?","limit":6\} \[executada\]$/m);
    assert.match(result.out, /^ {2}Recuperação: read \{"path":"docs\/regras\.md","start_line":1,"end_line":3\} \[executada\]$/m);
    assert.match(result.out, new RegExp(`^ {2}Rodada 1: ${ANSWER_TOOL_NAME} .* \\[resposta final\\]$`, "m"));
    assert.match(result.out, /^ {3}verificada: docs\/regras\.md:3-3 \(1 de 1 linha\(s\) entregue\(s\) ao modelo\)$/m);
    assert.match(result.out, /^Rodadas: 1 de 1 \| Tokens: 100 de entrada, 20 de saída$/m);

    // O modelo recebeu os trechos prontos e nenhuma ferramenta de consulta.
    assert.equal(model.requests.length, 1);
    assert.deepEqual(
      model.requests[0]?.tools.map((tool) => tool.name),
      [ANSWER_TOOL_NAME],
    );
    assert.match(JSON.stringify(model.requests[0]?.messages), /3 \| O prazo de devolução de um livro é de 14 dias corridos\./);
  });

  test("sem a opção, vale o agente, e a saída não fala em estratégia", async (t) => {
    const { repo, cacheDir } = await setup(t);
    const model = new ScriptedModel([turn([answer("c1", { abstain: true, reason: "Sem evidência.", claims: [] })])]);

    const result = await runCommand(["ask", repo, QUESTION, "--cache-dir", cacheDir], { model });

    assert.equal(result.code, 0);
    assert.doesNotMatch(result.out, /Estratégia:|Recuperação:/);
    // O agente oferece ao modelo as ferramentas de consulta.
    assert.ok((model.requests[0]?.tools.length ?? 0) > 1);
  });

  test("estratégia desconhecida é erro de uso, antes de criar o modelo ou subir a página", async (t) => {
    const { repo, cacheDir } = await setup(t);
    let served = false;

    for (const argv of [
      ["ask", repo, "pergunta", "--strategy", "outra", "--cache-dir", cacheDir],
      ["ask", repo, "pergunta", "--strategy", "RAG", "--cache-dir", cacheDir],
      ["web", repo, "--port", "0", "--strategy", "outra", "--cache-dir", cacheDir],
      ["eval", "answers", "--offline", "--strategy", "outra", "--cache-dir", cacheDir],
    ]) {
      const result = await runCommand(argv, {
        browse: async () => {
          served = true;
        },
      });
      assert.equal(result.code, 2, argv.join(" "));
      assert.match(result.err, /--strategy deve ser um de: agent, rag\./);
      assert.match(result.err, /Uso:/);
      assert.equal(result.modelsCreated, 0);
    }
    assert.equal(served, false);
  });
});

describe("comando web: modo offline e estratégia", () => {
  test("offline, a página avisa que não há modelo de linguagem e responde sem pedir o modelo real", async (t) => {
    const { repo, cacheDir } = await setup(t);
    let page = "";
    let events: ReturnType<typeof eventsOf> = [];

    const result = await runCommand(["web", repo, "--port", "0", "--offline", "--cache-dir", cacheDir], {
      browse: async (url) => {
        page = (await call(url)).body;
        events = eventsOf(await askPage(url, QUESTION));
      },
    });

    assert.equal(result.code, 0);
    assert.equal(result.modelsCreated, 0);
    assert.ok(result.out.split("\n").includes(OFFLINE_NOTICE));
    assert.ok(page.includes(`<p class="mode-notice">${OFFLINE_NOTICE}</p>`));

    assert.deepEqual(
      events.map((event) => (event.type === "step" ? event.title : event.type)),
      ["Rodada 1", "Rodada 2", "Rodada 3", "result"],
    );
    const answerEvent = events.at(-1);
    assert.ok(answerEvent?.type === "result");
    assert.equal(answerEvent.kind, "answer");
    assert.deepEqual(
      answerEvent.claims.flatMap((claim) => claim.citations.map((citation) => `${citation.reference} ${citation.state}`)),
      ["docs/regras.md:1-3 verified"],
    );
    assert.equal(answerEvent.usage, "Rodadas: 3 de 8 | Tokens: 0 de entrada, 0 de saída");
  });

  test("sem --offline, a página não mostra o aviso", async (t) => {
    const { repo, cacheDir } = await setup(t);
    let page = "";

    await runCommand(["web", repo, "--port", "0", "--cache-dir", cacheDir], {
      browse: async (url) => {
        page = (await call(url)).body;
      },
    });

    assert.doesNotMatch(page, /mode-notice|Modo offline/);
  });

  test("--strategy define a estratégia marcada na página; cada pergunta pode escolher a sua", async (t) => {
    const { repo, cacheDir } = await setup(t);
    let page = "";
    let byDefault: ReturnType<typeof eventsOf> = [];
    let asAgent: ReturnType<typeof eventsOf> = [];

    await runCommand(["web", repo, "--port", "0", "--offline", "--strategy", "rag", "--cache-dir", cacheDir], {
      browse: async (url) => {
        page = (await call(url)).body;
        byDefault = eventsOf(await askPage(url, QUESTION));
        asAgent = eventsOf(await askPageWith(url, { question: QUESTION, strategy: "agent" }));
      },
    });

    assert.match(page, /value="rag" checked>/);
    assert.doesNotMatch(page, /value="agent" checked>/);

    // Linha de base: a recuperação aparece como etapa própria, antes da única rodada.
    assert.deepEqual(
      byDefault.map((event) => (event.type === "step" ? event.title : event.type)),
      ["Recuperação", "Rodada 1", "result"],
    );
    const retrieval = byDefault[0];
    assert.ok(retrieval?.type === "step");
    assert.equal(retrieval.step, 0);
    assert.deepEqual(retrieval.calls[0], {
      name: "search",
      input: '{"query":"Qual é o prazo de devolução de um livro?","limit":6}',
      status: "executada",
    });
    const baselineResult = byDefault.at(-1);
    assert.ok(baselineResult?.type === "result");
    assert.equal(baselineResult.usage, "Rodadas: 1 de 1 | Tokens: 0 de entrada, 0 de saída");

    assert.deepEqual(
      asAgent.map((event) => (event.type === "step" ? event.title : event.type)),
      ["Rodada 1", "Rodada 2", "Rodada 3", "result"],
    );
  });
});

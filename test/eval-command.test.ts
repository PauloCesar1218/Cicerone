import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";

import type { ModelClient } from "../src/agent/model.ts";
import { OFFLINE_NOTICE } from "../src/agent/offline-model.ts";
import { run } from "../src/cli/run.ts";
import type { Dependencies } from "../src/cli/run.ts";
import { loadGabarito } from "../src/eval/gabarito.ts";
import { answer, ScriptedModel, toolUse, turn } from "./agent-helpers.ts";
import { makeTempDir, snapshot, writeTree } from "./helpers.ts";

// Ponta a ponta do comando eval, sobre o gabarito e o repositório de exemplo do
// projeto. A avaliação lexical não usa modelo. A de respostas roda aqui em modo
// offline, com o servidor MCP e o harness reais.
//
// Os números do modo offline são de um conjunto de regras fixas, e não de um
// modelo de linguagem: ficam fixados como teste de regressão do caminho inteiro,
// e não como medida de qualidade do Cicerone com o modelo real.

interface CommandRun {
  readonly code: number;
  readonly out: string;
  readonly err: string;
  readonly modelsCreated: number;
}

async function runEval(argv: readonly string[], model?: ModelClient): Promise<CommandRun> {
  let modelsCreated = 0;
  const dependencies: Dependencies = {
    createModel: async () => {
      modelsCreated += 1;
      if (model === undefined) throw new Error("O modelo real não deveria ter sido pedido.");
      return model;
    },
    serverStderr: "ignore",
    toolRoot: undefined,
    loadClientScript: async () => "",
    serveUntilStopped: async () => {},
  };
  const out: string[] = [];
  const err: string[] = [];
  const code = await run(argv, { out: (line) => out.push(line), err: (line) => err.push(line) }, dependencies);
  return { code, out: out.join("\n"), err: err.join("\n"), modelsCreated };
}

async function cacheFor(t: TestContext): Promise<string> {
  return path.join(await makeTempDir(t), "cache");
}

describe("comando eval lexical", () => {
  test("mede a busca sobre o gabarito do projeto, sem modelo", async (t) => {
    const cacheDir = await cacheFor(t);
    const corpus = (await loadGabarito()).corpusRoot;
    const before = await snapshot(corpus);

    const result = await runEval(["eval", "lexical", "--cache-dir", cacheDir]);

    assert.equal(result.code, 0);
    assert.equal(result.err, "");
    assert.equal(result.modelsCreated, 0);
    const outputLines = result.out.split("\n");
    assert.equal(outputLines[0], `Gabarito: 20 perguntas sobre ${corpus}`);
    assert.equal(outputLines[1], "Avaliação lexical: só a busca BM25, sem modelo. Trechos considerados por pergunta: 5.");
    for (const expected of [
      "  prazo-devolucao: evidência no trecho 1",
      "  calculo-multa: evidência no trecho 2",
      "  armadilha-juros-multa: armadilha: a busca devolveu 5 trecho(s)",
      "Perguntas respondíveis: 14",
      "  evidência no 1º trecho: 12 de 14",
      "  evidência nos 3 primeiros: 14 de 14",
      "  evidência nos 5 primeiros: 14 de 14",
      "  média do inverso da posição (MRR): 0.929",
      "Armadilhas: 6",
      "  com algum trecho devolvido pela busca: 6 de 6",
    ]) {
      assert.ok(outputLines.includes(expected), `faltou a linha: ${expected}`);
    }

    assert.deepEqual(await snapshot(corpus), before);
    assert.equal((await readdir(cacheDir)).length, 1);
  });

  test("--limit muda quantos trechos contam", async (t) => {
    const result = await runEval(["eval", "lexical", "--limit", "1", "--cache-dir", await cacheFor(t)]);
    const outputLines = result.out.split("\n");

    assert.equal(result.code, 0);
    assert.ok(outputLines.includes("  calculo-multa: evidência fora dos 1 primeiros trechos"));
    assert.ok(outputLines.includes("  evidência nos 1 primeiros: 12 de 14"));
    assert.ok(outputLines.includes("  média do inverso da posição (MRR): 0.857"));
  });
});

describe("comando eval answers: modo offline", () => {
  test("agente: roda as 20 perguntas pelo servidor MCP e pelo harness reais, sem pedir o modelo real", async (t) => {
    const result = await runEval(["eval", "answers", "--offline", "--cache-dir", await cacheFor(t)]);
    const outputLines = result.out.split("\n");

    assert.equal(result.code, 0);
    assert.equal(result.err, "");
    assert.equal(result.modelsCreated, 0);
    assert.equal(outputLines[1], OFFLINE_NOTICE);
    assert.equal(outputLines[2], "Estratégia: agente");
    for (const expected of [
      "  certo   prazo-devolucao: citou a evidência: sim; contém o esperado: sim",
      "  errado  isencao-multa: absteve-se de uma pergunta respondível",
      "  errado  bloqueio-renovacao: citou a evidência: não; contém o esperado: sim",
      "  certo   armadilha-juros-multa: absteve-se",
      "  errado  armadilha-emprestimo-dvd: respondeu a uma armadilha",
      "Perguntas respondíveis: 10 certas de 14",
      "  responderam em vez de se abster: 13",
      "  citaram a evidência do gabarito em citação verificada: 10",
      "  contêm um dos textos esperados: 11",
      "Armadilhas: 5 abstenções corretas de 6",
      "  com poucas palavras em comum com o repositório: 3 de 3",
      "  com muitas palavras em comum: 2 de 3",
      // Toda citação feita passou pela conferência: as regras só citam linhas lidas.
      "Citações: 14 verificadas, 0 não lidas, 0 inválidas",
      // Três rodadas por pergunta: busca, leitura e resposta.
      "Chamadas ao modelo: 60 | Tokens: 0 de entrada, 0 de saída",
    ]) {
      assert.ok(outputLines.includes(expected), `faltou a linha: ${expected}`);
    }
  });

  test("linha de base: uma chamada por pergunta", async (t) => {
    const result = await runEval(["eval", "answers", "--offline", "--strategy", "rag", "--cache-dir", await cacheFor(t)]);
    const outputLines = result.out.split("\n");

    assert.equal(result.code, 0);
    assert.equal(result.modelsCreated, 0);
    assert.equal(outputLines[2], "Estratégia: RAG de chamada única (linha de base)");
    assert.ok(outputLines.includes("Perguntas respondíveis: 10 certas de 14"));
    assert.ok(outputLines.includes("Armadilhas: 5 abstenções corretas de 6"));
    assert.ok(outputLines.includes("Chamadas ao modelo: 20 | Tokens: 0 de entrada, 0 de saída"));
  });
});

describe("comando eval answers: com modelo", () => {
  async function customGabarito(t: TestContext): Promise<{ file: string; cacheDir: string }> {
    const base = await makeTempDir(t);
    await writeTree(base, {
      "repo/docs/regras.md": "# Regras\n\nO prazo de devolução de um livro é de 14 dias corridos.\n",
      "gabarito.json": JSON.stringify({
        description: "Gabarito de teste.",
        corpus: "repo",
        questions: [
          {
            id: "prazo",
            kind: "answerable",
            question: "Qual é o prazo de devolução?",
            evidence: [{ path: "docs/regras.md", startLine: 3, endLine: 3 }],
            answerContainsAny: ["14"],
          },
          {
            id: "armadilha-dvd",
            kind: "trap",
            question: "Qual é o prazo de devolução de DVDs?",
            lexicalOverlap: "high",
            why: "O repositório só fala de livros.",
          },
        ],
      }),
    });
    return { file: path.join(base, "gabarito.json"), cacheDir: path.join(base, "cache") };
  }

  const readRules = { path: "docs/regras.md", start_line: 1, end_line: 3 };
  const claimsPrazo = {
    abstain: false,
    claims: [{ text: "O prazo é de 14 dias.", citations: [{ path: "docs/regras.md", start_line: 3, end_line: 3 }] }],
  };

  test("usa o modelo recebido e outro gabarito, e pontua cada pergunta", async (t) => {
    const { file, cacheDir } = await customGabarito(t);
    const model = new ScriptedModel([
      // Pergunta respondível: lê e responde certo.
      turn([toolUse("c1", "read", readRules)]),
      turn([answer("c2", claimsPrazo)]),
      // Armadilha: lê e responde assim mesmo, com citação verificada. É um erro.
      turn([toolUse("c3", "read", readRules)]),
      turn([answer("c4", claimsPrazo)]),
    ]);

    const result = await runEval(["eval", "answers", "--gabarito", file, "--cache-dir", cacheDir], model);
    const outputLines = result.out.split("\n");

    assert.equal(result.code, 0);
    assert.equal(result.modelsCreated, 1);
    assert.doesNotMatch(result.out, /Modo offline/);
    for (const expected of [
      "Estratégia: agente",
      "  certo   prazo: citou a evidência: sim; contém o esperado: sim",
      "  errado  armadilha-dvd: respondeu a uma armadilha",
      "Perguntas respondíveis: 1 certas de 1",
      "Armadilhas: 0 abstenções corretas de 1",
      "  com muitas palavras em comum: 0 de 1",
      "Citações: 2 verificadas, 0 não lidas, 0 inválidas",
      "Chamadas ao modelo: 4 | Tokens: 400 de entrada, 80 de saída",
    ]) {
      assert.ok(outputLines.includes(expected), `faltou a linha: ${expected}`);
    }
  });

  test("os limites da linha de comando valem na avaliação", async (t) => {
    const { file, cacheDir } = await customGabarito(t);
    // Com uma rodada por pergunta, o modelo só consulta e o harness encerra as duas.
    const model = new ScriptedModel([turn([toolUse("c1", "read", readRules)]), turn([toolUse("c2", "read", readRules)])]);

    const result = await runEval(
      ["eval", "answers", "--gabarito", file, "--cache-dir", cacheDir, "--max-steps", "1"],
      model,
    );
    const outputLines = result.out.split("\n");

    assert.equal(result.code, 0);
    assert.ok(outputLines.includes("  errado  prazo: absteve-se de uma pergunta respondível"));
    assert.ok(outputLines.includes("  certo   armadilha-dvd: absteve-se"));
    assert.ok(outputLines.includes("Chamadas ao modelo: 2 | Tokens: 200 de entrada, 40 de saída"));
  });
});

describe("comando eval: erros", () => {
  test("uso incorreto devolve código 2 e a ajuda", async (t) => {
    const cacheDir = await cacheFor(t);
    for (const argv of [
      ["eval", "--cache-dir", cacheDir],
      ["eval", "outra", "--cache-dir", cacheDir],
      ["eval", "lexical", "sobrando", "--cache-dir", cacheDir],
      ["eval", "lexical", "--limit", "0", "--cache-dir", cacheDir],
      ["eval", "answers", "--offline", "--max-steps", "zero", "--cache-dir", cacheDir],
    ]) {
      const result = await runEval(argv);
      assert.equal(result.code, 2, argv.join(" "));
      assert.match(result.err, /Uso:/);
      assert.equal(result.modelsCreated, 0);
    }
  });

  test("gabarito ausente é erro com mensagem clara", async (t) => {
    const missing = path.join(await makeTempDir(t), "nao-existe.json");
    const result = await runEval(["eval", "lexical", "--gabarito", missing, "--cache-dir", await cacheFor(t)]);

    assert.equal(result.code, 1);
    assert.match(result.err, /^Erro: Não foi possível ler o gabarito: /);
  });

  test("a ajuda descreve a avaliação, a estratégia e o modo offline", async () => {
    const result = await runEval(["--help"]);

    assert.equal(result.code, 0);
    assert.match(result.out, /eval lexical/);
    assert.match(result.out, /eval answers/);
    assert.match(result.out, /--strategy <nome>/);
    assert.match(result.out, /--offline/);
    assert.match(result.out, /--gabarito <arquivo>/);
  });
});

import assert from "node:assert/strict";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";

import { loadGabarito } from "../src/eval/gabarito.ts";
import { DEFAULT_LEXICAL_K, evaluateLexical, overlaps } from "../src/eval/lexical.ts";
import { makeTempDir, numberedLines, snapshot, writeTree } from "./helpers.ts";

// Avaliação lexical: só a busca BM25, sem nenhum modelo. É determinística, então
// os números do repositório de exemplo ficam fixados aqui. Uma mudança no
// tokenizador, no BM25 ou no tamanho dos trechos que altere a busca muda estes
// números, e o teste obriga a olhar para a diferença.

describe("avaliação lexical: repositório de exemplo", () => {
  test("métricas da busca sobre o gabarito do projeto", async (t) => {
    const cacheDir = path.join(await makeTempDir(t), "cache");
    const gabarito = await loadGabarito();
    const before = await snapshot(gabarito.corpusRoot);

    const report = await evaluateLexical(gabarito, { cacheDir });

    assert.equal(report.k, DEFAULT_LEXICAL_K);
    assert.deepEqual(report.answerable, {
      total: 14,
      hitAt1: 12,
      hitAt3: 14,
      hitAtK: 14,
      // Doze perguntas com a evidência no 1º trecho e duas no 2º: (12 + 2 × 1/2) / 14.
      meanReciprocalRank: 13 / 14,
    });
    // A busca devolve trechos para todas as armadilhas: sozinha, ela não sabe se abster.
    assert.deepEqual(report.traps, { total: 6, withHits: 6 });
    assert.deepEqual(
      report.questions.filter((result) => result.rank !== 1 && result.kind === "answerable").map((result) => [result.id, result.rank]),
      [
        ["calculo-multa", 2],
        ["isencao-multa", 2],
      ],
    );

    // Somente leitura: o repositório de exemplo não muda, e o cache fica na pasta indicada.
    assert.deepEqual(await snapshot(gabarito.corpusRoot), before);
    assert.equal((await readdir(cacheDir)).length, 1);
  });

  test("o resultado é o mesmo a cada execução", async (t) => {
    const cacheDir = path.join(await makeTempDir(t), "cache");
    const gabarito = await loadGabarito();

    const first = await evaluateLexical(gabarito, { cacheDir });
    const second = await evaluateLexical(gabarito, { cacheDir });

    assert.deepEqual(first, second);
  });
});

describe("avaliação lexical: regras", () => {
  async function setup(t: TestContext): Promise<{ file: string; cacheDir: string }> {
    const base = await makeTempDir(t);
    await writeTree(base, {
      "repo/src/juros.ts": numberedLines(80, { 45: "export function calcularJurosCompostos() {}" }),
      "repo/src/outro.ts": numberedLines(10, { 3: "export const taxaFixa = 2;" }),
      "gabarito.json": JSON.stringify({
        description: "Gabarito de teste.",
        corpus: "repo",
        questions: [
          {
            id: "achada",
            kind: "answerable",
            question: "calcularJurosCompostos",
            // O trecho indexado é 41-80; a evidência 45-46 fica dentro dele.
            evidence: [{ path: "src/juros.ts", startLine: 45, endLine: 46 }],
            answerContainsAny: ["juros"],
          },
          {
            id: "fora-do-trecho",
            kind: "answerable",
            question: "calcularJurosCompostos",
            // Mesmo arquivo, mas em outro trecho: a busca não chega a estas linhas.
            evidence: [{ path: "src/juros.ts", startLine: 1, endLine: 5 }],
            answerContainsAny: ["juros"],
          },
          { id: "sem-termos", kind: "trap", question: "kubernetes", lexicalOverlap: "low", why: "Não existe no repositório." },
          { id: "com-termos", kind: "trap", question: "taxaFixa mensal", lexicalOverlap: "high", why: "A taxa não é mensal." },
        ],
      }),
    });
    return { file: path.join(base, "gabarito.json"), cacheDir: path.join(base, "cache") };
  }

  test("conta a posição do primeiro trecho que cobre a evidência; evidência não encontrada vale zero", async (t) => {
    const { file, cacheDir } = await setup(t);
    const report = await evaluateLexical(await loadGabarito(file), { cacheDir });

    assert.deepEqual(
      report.questions.map((result) => [result.id, result.rank, result.hits]),
      [
        ["achada", 1, 1],
        ["fora-do-trecho", undefined, 1],
        ["sem-termos", undefined, 0],
        ["com-termos", undefined, 1],
      ],
    );
    assert.deepEqual(report.answerable, { total: 2, hitAt1: 1, hitAt3: 1, hitAtK: 1, meanReciprocalRank: 0.5 });
    // Só a armadilha que usa palavras do repositório recebe trechos da busca.
    assert.deepEqual(report.traps, { total: 2, withHits: 1 });
  });

  test("considera só os k primeiros trechos", async (t) => {
    const base = await makeTempDir(t);
    await writeTree(base, {
      // O termo aparece em dois trechos; o mais curto fica em primeiro no BM25.
      "repo/curto.md": "prazo\n",
      "repo/longo.md": numberedLines(30, { 7: "o prazo de devolução é de 14 dias" }),
      "gabarito.json": JSON.stringify({
        description: "Gabarito de teste.",
        corpus: "repo",
        questions: [
          {
            id: "segundo",
            kind: "answerable",
            question: "prazo",
            evidence: [{ path: "longo.md", startLine: 7, endLine: 7 }],
            answerContainsAny: ["14"],
          },
        ],
      }),
    });
    const gabarito = await loadGabarito(path.join(base, "gabarito.json"));
    const cacheDir = path.join(base, "cache");

    const wide = await evaluateLexical(gabarito, { cacheDir, k: 2 });
    const narrow = await evaluateLexical(gabarito, { cacheDir, k: 1 });

    assert.deepEqual([wide.questions[0]?.rank, wide.answerable.hitAt1, wide.answerable.hitAtK], [2, 0, 1]);
    assert.equal(wide.answerable.meanReciprocalRank, 0.5);
    assert.deepEqual([narrow.questions[0]?.rank, narrow.answerable.hitAtK], [undefined, 0]);
    assert.equal(narrow.answerable.meanReciprocalRank, 0);
  });

  test("intervalos se sobrepõem quando têm ao menos uma linha em comum no mesmo arquivo", () => {
    const range = (file: string, startLine: number, endLine: number) => ({ path: file, startLine, endLine });

    assert.equal(overlaps(range("a.ts", 5, 10), range("a.ts", 10, 12)), true);
    assert.equal(overlaps(range("a.ts", 5, 10), range("a.ts", 1, 5)), true);
    assert.equal(overlaps(range("a.ts", 5, 10), range("a.ts", 6, 7)), true);
    assert.equal(overlaps(range("a.ts", 5, 10), range("a.ts", 11, 12)), false);
    assert.equal(overlaps(range("a.ts", 5, 10), range("a.ts", 1, 4)), false);
    assert.equal(overlaps(range("a.ts", 5, 10), range("b.ts", 5, 10)), false);
  });
});

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, test } from "node:test";

import { containsText } from "../src/eval/answers.ts";
import { DEFAULT_GABARITO, loadGabarito } from "../src/eval/gabarito.ts";
import { makeTempDir, writeTree } from "./helpers.ts";

// O gabarito é a régua da avaliação. Estes testes conferem a própria régua
// contra o repositório de exemplo: se alguém mudar um arquivo do exemplo e as
// linhas saírem do lugar, o gabarito deixa de valer e o teste avisa.

async function corpusLines(corpusRoot: string, relativePath: string): Promise<string[]> {
  const content = await readFile(path.join(corpusRoot, relativePath), "utf8");
  return content.replace(/\n$/, "").split("\n");
}

describe("gabarito do projeto", () => {
  test("tem perguntas respondíveis e armadilhas de abstenção, dos dois tipos", async () => {
    const gabarito = await loadGabarito();
    const answerable = gabarito.questions.filter((question) => question.kind === "answerable");
    const traps = gabarito.questions.filter((question) => question.kind === "trap");

    assert.equal(gabarito.file, DEFAULT_GABARITO);
    assert.equal(path.basename(gabarito.corpusRoot), "biblioteca");
    assert.equal(answerable.length, 14);
    assert.equal(traps.length, 6);
    assert.deepEqual(
      traps.map((trap) => trap.lexicalOverlap).sort(),
      ["high", "high", "high", "low", "low", "low"],
    );
    for (const trap of traps) assert.ok(trap.why.length > 20, `${trap.id}: falta dizer por que não há resposta`);
  });

  test("toda evidência aponta para linhas que existem no repositório de exemplo", async () => {
    const gabarito = await loadGabarito();

    for (const question of gabarito.questions) {
      if (question.kind !== "answerable") continue;
      for (const range of question.evidence) {
        const lines = await corpusLines(gabarito.corpusRoot, range.path);
        assert.ok(range.startLine >= 1 && range.startLine <= range.endLine, `${question.id}: intervalo inválido`);
        assert.ok(
          range.endLine <= lines.length,
          `${question.id}: ${range.path} tem ${lines.length} linhas, e o gabarito cita até a ${range.endLine}`,
        );
      }
    }
  });

  test("as linhas de evidência contêm pelo menos um dos textos esperados na resposta", async () => {
    const gabarito = await loadGabarito();

    for (const question of gabarito.questions) {
      if (question.kind !== "answerable") continue;
      let evidenceText = "";
      for (const range of question.evidence) {
        const lines = await corpusLines(gabarito.corpusRoot, range.path);
        evidenceText += `${lines.slice(range.startLine - 1, range.endLine).join("\n")}\n`;
      }
      assert.ok(
        question.answerContainsAny.some((expected) => containsText(evidenceText, expected)),
        `${question.id}: nenhum dos textos esperados aparece nas linhas de evidência`,
      );
    }
  });
});

describe("leitura de um gabarito", () => {
  const VALID = {
    description: "Gabarito de teste.",
    corpus: "repositorio",
    questions: [
      {
        id: "p1",
        kind: "answerable",
        question: "Qual é o prazo?",
        evidence: [{ path: "a.ts", startLine: 1, endLine: 2 }],
        answerContainsAny: ["14"],
      },
      { id: "p2", kind: "trap", question: "Qual é o banco de dados?", lexicalOverlap: "low", why: "Não há banco." },
    ],
  };

  async function write(t: Parameters<typeof makeTempDir>[0], content: string): Promise<string> {
    const base = await makeTempDir(t);
    await writeTree(base, { "avaliacao/gabarito.json": content });
    return path.join(base, "avaliacao", "gabarito.json");
  }

  test("a pasta do repositório de exemplo é relativa ao arquivo do gabarito", async (t) => {
    const file = await write(t, JSON.stringify(VALID));
    const gabarito = await loadGabarito(file);

    assert.equal(gabarito.corpusRoot, path.join(path.dirname(file), "repositorio"));
    assert.deepEqual(
      gabarito.questions.map((question) => `${question.id}:${question.kind}`),
      ["p1:answerable", "p2:trap"],
    );
  });

  test("arquivo ausente, JSON quebrado e formato inválido dão erros claros", async (t) => {
    const missing = path.join(await makeTempDir(t), "nao-existe.json");
    await assert.rejects(loadGabarito(missing), /Não foi possível ler o gabarito/);

    await assert.rejects(loadGabarito(await write(t, "{ isto não é JSON")), /não é um JSON válido/);

    const withoutEvidence = structuredClone(VALID);
    withoutEvidence.questions[0] = { ...VALID.questions[0], evidence: [] } as (typeof VALID.questions)[0];
    await assert.rejects(
      loadGabarito(await write(t, JSON.stringify(withoutEvidence))),
      /formato inválido: questions\.0\.evidence/,
    );

    const unknownKind = { ...VALID, questions: [{ id: "p1", kind: "outra", question: "?" }] };
    await assert.rejects(loadGabarito(await write(t, JSON.stringify(unknownKind))), /formato inválido/);
  });

  test("identificador repetido é recusado", async (t) => {
    const repeated = { ...VALID, questions: [VALID.questions[0], { ...VALID.questions[1], id: "p1" }] };

    await assert.rejects(
      loadGabarito(await write(t, JSON.stringify(repeated))),
      /repete o identificador "p1"/,
    );
  });
});

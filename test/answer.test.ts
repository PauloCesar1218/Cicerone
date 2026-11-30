import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { AnswerInputSchema, answerTool, verifyAnswer } from "../src/agent/answer.ts";
import { EvidenceLedger } from "../src/agent/ledger.ts";

function ledgerWith(...ranges: readonly [path: string, start: number, end: number][]): EvidenceLedger {
  const ledger = new EvidenceLedger();
  for (const [path, startLine, endLine] of ranges) ledger.add({ path, startLine, endLine });
  return ledger;
}

function covers(ledger: EvidenceLedger, path: string, startLine: number, endLine: number): boolean {
  return ledger.covers({ path, startLine, endLine });
}

describe("EvidenceLedger", () => {
  test("cobre um intervalo dentro do que foi mostrado", () => {
    const ledger = ledgerWith(["a.ts", 10, 20]);
    assert.equal(covers(ledger, "a.ts", 10, 20), true);
    assert.equal(covers(ledger, "a.ts", 12, 12), true);
  });

  test("não cobre linhas vizinhas das mostradas", () => {
    const ledger = ledgerWith(["a.ts", 10, 20]);
    assert.equal(covers(ledger, "a.ts", 9, 20), false);
    assert.equal(covers(ledger, "a.ts", 10, 21), false);
    assert.equal(covers(ledger, "a.ts", 30, 31), false);
  });

  test("junta intervalos que se sobrepõem ou se encostam", () => {
    const ledger = ledgerWith(["a.ts", 1, 5], ["a.ts", 6, 9], ["a.ts", 8, 12]);
    assert.equal(covers(ledger, "a.ts", 1, 12), true);
  });

  test("não junta intervalos separados por linhas não mostradas", () => {
    const ledger = ledgerWith(["a.ts", 1, 5], ["a.ts", 7, 9]);
    assert.equal(covers(ledger, "a.ts", 1, 9), false);
    assert.equal(covers(ledger, "a.ts", 7, 9), true);
  });

  test("a ordem em que as linhas foram mostradas não importa", () => {
    const ledger = ledgerWith(["a.ts", 20, 30], ["a.ts", 1, 5], ["a.ts", 6, 19]);
    assert.equal(covers(ledger, "a.ts", 1, 30), true);
  });

  test("cada arquivo tem o seu registro", () => {
    const ledger = ledgerWith(["a.ts", 1, 5]);
    assert.equal(covers(ledger, "b.ts", 1, 5), false);
  });

  test("intervalo invertido nunca é coberto nem registrado", () => {
    const ledger = ledgerWith(["a.ts", 5, 1]);
    assert.equal(covers(ledger, "a.ts", 1, 5), false);
    assert.equal(covers(ledgerWith(["a.ts", 1, 5]), "a.ts", 5, 1), false);
  });
});

describe("verifyAnswer", () => {
  const ledger = ledgerWith(["src/a.ts", 10, 20]);

  test("mantém só as citações válidas de uma afirmação e relata as descartadas", () => {
    const outcome = verifyAnswer(
      {
        abstain: false,
        claims: [
          {
            text: "Afirmação.",
            citations: [
              { path: "src/a.ts", start_line: 10, end_line: 12 },
              { path: "src/a.ts", start_line: 50, end_line: 60 },
              { path: "src/a.ts", start_line: 15, end_line: 11 },
            ],
          },
        ],
      },
      ledger,
    );

    assert.deepEqual(outcome, {
      kind: "answer",
      claims: [{ text: "Afirmação.", citations: [{ path: "src/a.ts", startLine: 10, endLine: 12 }] }],
      rejected: [
        { claim: "Afirmação.", citation: { path: "src/a.ts", startLine: 50, endLine: 60 }, problem: "not_shown" },
        {
          claim: "Afirmação.",
          citation: { path: "src/a.ts", startLine: 15, endLine: 11 },
          problem: "inverted_range",
        },
      ],
    });
  });

  test('aceita caminho escrito com "./" no início', () => {
    const outcome = verifyAnswer(
      {
        abstain: false,
        claims: [{ text: "Afirmação.", citations: [{ path: "./src/a.ts", start_line: 10, end_line: 10 }] }],
      },
      ledger,
    );
    assert.equal(outcome.kind, "answer");
  });

  test("afirmação sem nenhuma citação é descartada", () => {
    const outcome = verifyAnswer({ abstain: false, claims: [{ text: "Sem fonte.", citations: [] }] }, ledger);
    assert.equal(outcome.kind === "abstention" && outcome.cause, "no_valid_citations");
  });

  test("resposta sem afirmações vira abstenção", () => {
    const outcome = verifyAnswer({ abstain: false, claims: [] }, ledger);
    assert.equal(outcome.kind === "abstention" && outcome.cause, "no_valid_citations");
  });

  test("abstenção do modelo sem motivo recebe um motivo padrão", () => {
    const outcome = verifyAnswer({ abstain: true, claims: [] }, ledger);
    assert.deepEqual(outcome, {
      kind: "abstention",
      cause: "model",
      reason: "O modelo não encontrou evidência suficiente.",
      rejected: [],
    });
  });
});

describe("ferramenta de resposta", () => {
  test("o esquema entregue ao modelo descreve os mesmos campos que o harness valida", () => {
    const schema = answerTool.input_schema as { type: string; properties: Record<string, unknown>; required: string[] };
    assert.equal(schema.type, "object");
    assert.deepEqual(Object.keys(schema.properties).sort(), ["abstain", "claims", "reason"]);
    assert.deepEqual([...schema.required].sort(), ["abstain", "claims"]);
  });

  test("a validação recusa linha zero, linha fracionária e afirmação vazia", () => {
    const withCitation = (citation: unknown, claimText = "Afirmação."): unknown => ({
      abstain: false,
      claims: [{ text: claimText, citations: [citation] }],
    });
    const valid = { path: "a.ts", start_line: 1, end_line: 2 };

    assert.equal(AnswerInputSchema.safeParse(withCitation(valid)).success, true);
    assert.equal(AnswerInputSchema.safeParse(withCitation({ ...valid, start_line: 0 })).success, false);
    assert.equal(AnswerInputSchema.safeParse(withCitation({ ...valid, end_line: 1.5 })).success, false);
    assert.equal(AnswerInputSchema.safeParse(withCitation(valid, "")).success, false);
  });
});

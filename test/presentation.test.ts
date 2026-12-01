import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { DEFAULT_AGENT_LIMITS } from "../src/agent/limits.ts";
import type { AgentRun } from "../src/agent/loop.ts";
import type { CheckedCitation } from "../src/agent/answer.ts";
import { citationDetail, COVERAGE_RULE, stepTitle, usageLine } from "../src/presentation.ts";

// Textos compartilhados pela linha de comando e pela página.

describe("apresentação das citações", () => {
  const citation = (overrides: Partial<CheckedCitation>): CheckedCitation => ({
    path: "src/a.ts",
    startLine: 1,
    endLine: 10,
    state: "invalid",
    citedLines: 10,
    deliveredLines: 0,
    invalidReason: undefined,
    fileLineCount: undefined,
    ...overrides,
  });

  test("um caminho que não pôde ser conferido é descrito como não verificável, e não como inexistente", () => {
    const detail = citationDetail(citation({ invalidReason: "file_unavailable" }));

    assert.equal(detail, "caminho não verificável pelas ferramentas");
    // A conferência não sabe dizer se o arquivo existe: o texto não pode afirmar que não.
    assert.doesNotMatch(detail, /inexistente|não existe/);
  });

  test("os outros motivos dizem o que foi conferido", () => {
    assert.equal(citationDetail(citation({ invalidReason: "inverted_range" })), "intervalo de linhas invertido");
    assert.equal(
      citationDetail(citation({ invalidReason: "lines_out_of_range", fileLineCount: 7 })),
      "o arquivo tem 7 linha(s)",
    );
    assert.equal(
      citationDetail(citation({ invalidReason: "check_failed" })),
      "não foi possível conferir o arquivo no disco",
    );
    assert.equal(
      citationDetail(citation({ state: "not_read", deliveredLines: 3, fileLineCount: 60 })),
      "3 de 10 linha(s) entregue(s) ao modelo",
    );
  });

  test("a regra mostrada com a resposta diz que ela é um filtro, e não uma prova", () => {
    assert.equal(
      COVERAGE_RULE,
      "Verificada: arquivo e linhas existem no disco e pelo menos 80% das linhas citadas foram entregues ao modelo. " +
        "É um filtro: não prova que as linhas sustentam a afirmação.",
    );
  });
});

describe("apresentação das etapas", () => {
  test("a etapa zero é a recuperação da linha de base; as demais são rodadas do modelo", () => {
    assert.equal(stepTitle(0), "Recuperação");
    assert.equal(stepTitle(1), "Rodada 1");
    assert.equal(stepTitle(8), "Rodada 8");
  });

  test("a linha de uso conta só as rodadas do modelo", () => {
    const step = (number: number) => ({ step: number, calls: [], inputTokens: 0, outputTokens: 0 });
    const run: AgentRun = {
      outcome: { kind: "abstention", cause: "model", reason: "Sem evidência.", discarded: [] },
      // Uma recuperação feita pelo harness e uma rodada do modelo.
      steps: [step(0), step(1)],
      limits: { ...DEFAULT_AGENT_LIMITS, maxSteps: 1 },
      usage: { inputTokens: 1234, outputTokens: 56 },
      strategy: "rag",
      delivered: [],
      deliveredText: [],
    };

    assert.equal(usageLine(run), "Rodadas: 1 de 1 | Tokens: 1234 de entrada, 56 de saída");
    assert.equal(
      usageLine({ ...run, steps: [step(1), step(2), step(3)], limits: DEFAULT_AGENT_LIMITS, strategy: "agent" }),
      `Rodadas: 3 de ${DEFAULT_AGENT_LIMITS.maxSteps} | Tokens: 1234 de entrada, 56 de saída`,
    );
  });
});

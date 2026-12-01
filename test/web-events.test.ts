import assert from "node:assert/strict";
import { describe, test } from "node:test";

import type { CheckedCitation, CitationState } from "../src/agent/answer.ts";
import type { DeliveredLine } from "../src/agent/ledger.ts";
import { DEFAULT_AGENT_LIMITS } from "../src/agent/limits.ts";
import type { AgentRun } from "../src/agent/loop.ts";
import { toResultEvent } from "../src/web/events.ts";

// O trecho exibido na página sai do livro de evidências: o texto que o modelo
// recebeu. A página não relê o arquivo. Aqui o resultado é montado à mão.

function citation(path: string, startLine: number, endLine: number, state: CitationState = "verified"): CheckedCitation {
  const citedLines = endLine - startLine + 1;
  return {
    path,
    startLine,
    endLine,
    state,
    citedLines,
    deliveredLines: state === "verified" ? citedLines : 0,
    invalidReason: undefined,
    fileLineCount: 1000,
  };
}

function delivered(path: string, from: number, to: number): DeliveredLine[] {
  const result: DeliveredLine[] = [];
  for (let line = from; line <= to; line += 1) result.push({ path, line, text: `texto ${path}:${line}`, varied: false });
  return result;
}

function runWith(citations: readonly CheckedCitation[], deliveredText: readonly DeliveredLine[]): AgentRun {
  return {
    outcome: { kind: "answer", claims: [{ text: "Afirmação.", citations }], discarded: [] },
    steps: [],
    limits: DEFAULT_AGENT_LIMITS,
    usage: { inputTokens: 0, outputTokens: 0 },
    strategy: "agent",
    delivered: [],
    deliveredText,
  };
}

function snippetsOf(run: AgentRun) {
  return toResultEvent(run).claims[0]?.citations.map((dto) => dto.snippet) ?? [];
}

describe("trecho exibido na página", () => {
  test("mostra o texto entregue de cada linha citada, e marca a que não foi entregue", () => {
    const run = runWith(
      [citation("a.ts", 9, 12)],
      [...delivered("a.ts", 9, 11), { path: "a.ts", line: 12, text: "outra versão", varied: true }].filter(
        (line) => line.line !== 10,
      ),
    );

    assert.deepEqual(snippetsOf(run), [
      [
        { line: 9, text: "texto a.ts:9", varied: false },
        { line: 10, text: null, varied: false },
        { line: 11, text: "texto a.ts:11", varied: false },
        { line: 12, text: "outra versão", varied: true },
      ],
    ]);
  });

  test("linhas de outro arquivo não entram no trecho", () => {
    const run = runWith([citation("a.ts", 1, 2)], delivered("b.ts", 1, 2));
    assert.deepEqual(snippetsOf(run), [
      [
        { line: 1, text: null, varied: false },
        { line: 2, text: null, varied: false },
      ],
    ]);
  });

  test("só citações verificadas têm trecho", () => {
    const run = runWith(
      [citation("a.ts", 1, 1, "not_read"), citation("a.ts", 1, 1, "invalid"), citation("a.ts", 1, 1)],
      delivered("a.ts", 1, 1),
    );
    assert.deepEqual(
      snippetsOf(run).map((snippet) => snippet.length),
      [0, 0, 1],
    );
  });

  test("cada trecho mostra no máximo 30 linhas", () => {
    const run = runWith([citation("a.ts", 1, 50)], delivered("a.ts", 1, 50));
    const [snippet] = snippetsOf(run);

    assert.equal(snippet?.length, 30);
    assert.equal(snippet?.at(-1)?.line, 30);
  });

  test("no máximo 12 citações recebem trecho", () => {
    const citations = Array.from({ length: 14 }, (_, position) => citation("a.ts", position + 1, position + 1));
    const run = runWith(citations, delivered("a.ts", 1, 14));

    assert.deepEqual(
      snippetsOf(run).map((snippet) => snippet.length),
      [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0],
    );
  });
});

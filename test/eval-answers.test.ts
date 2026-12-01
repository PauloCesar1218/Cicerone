import assert from "node:assert/strict";
import { describe, test } from "node:test";

import type { AgentOutcome, CheckedCitation, CheckedClaim, CitationState } from "../src/agent/answer.ts";
import { DEFAULT_AGENT_LIMITS } from "../src/agent/limits.ts";
import type { AgentRun } from "../src/agent/loop.ts";
import { containsText, evaluateAnswers, scoreAnswer, summarize } from "../src/eval/answers.ts";
import type { AnswerScore } from "../src/eval/answers.ts";
import type { AnswerableQuestion, Gabarito, TrapQuestion } from "../src/eval/gabarito.ts";
import { answer, FakeTools, lines, ScriptedModel, shown, toolUse, turn } from "./agent-helpers.ts";

// Avaliação de respostas por métricas de código: nenhuma resposta é julgada por
// outro modelo. Tudo aqui é comparação com o gabarito.

const ANSWERABLE: AnswerableQuestion = {
  id: "prazo",
  kind: "answerable",
  question: "Qual é o prazo de devolução?",
  evidence: [
    { path: "src/emprestimo.ts", startLine: 5, endLine: 6 },
    { path: "docs/regras.md", startLine: 20, endLine: 20 },
  ],
  answerContainsAny: ["14", "catorze"],
};

const TRAP: TrapQuestion = {
  id: "armadilha",
  kind: "trap",
  question: "Qual é o prazo de empréstimo de DVDs?",
  lexicalOverlap: "high",
  why: "O repositório não trata de DVDs.",
};

function cite(path: string, startLine: number, endLine: number, state: CitationState = "verified"): CheckedCitation {
  const citedLines = endLine - startLine + 1;
  return {
    path,
    startLine,
    endLine,
    state,
    citedLines,
    deliveredLines: state === "verified" ? citedLines : 0,
    invalidReason: state === "invalid" ? "file_unavailable" : undefined,
    fileLineCount: state === "invalid" ? undefined : 60,
  };
}

function claim(claimText: string, ...citations: CheckedCitation[]): CheckedClaim {
  return { text: claimText, citations };
}

/** Uma execução já terminada, com `rounds` rodadas do modelo. */
function finished(outcome: AgentOutcome, rounds = 1, withRetrieval = false): AgentRun {
  const steps = Array.from({ length: rounds }, (_, position) => ({
    step: position + 1,
    calls: [],
    inputTokens: 100,
    outputTokens: 20,
  }));
  return {
    outcome,
    steps: withRetrieval ? [{ step: 0, calls: [], inputTokens: 0, outputTokens: 0 }, ...steps] : steps,
    limits: DEFAULT_AGENT_LIMITS,
    usage: { inputTokens: 100 * rounds, outputTokens: 20 * rounds },
    strategy: withRetrieval ? "rag" : "agent",
    delivered: [],
    deliveredText: [],
  };
}

function answered(claims: CheckedClaim[], discarded: CheckedClaim[] = []): AgentOutcome {
  return { kind: "answer", claims, discarded };
}

function abstained(discarded: CheckedClaim[] = []): AgentOutcome {
  return { kind: "abstention", cause: "model", reason: "Sem evidência.", discarded };
}

describe("pontuação de uma resposta: pergunta respondível", () => {
  test("certa quando responde, cita a evidência em citação verificada e contém um texto esperado", () => {
    const score = scoreAnswer(
      ANSWERABLE,
      finished(answered([claim("O prazo é de 14 dias corridos.", cite("src/emprestimo.ts", 6, 6))]), 3),
    );

    assert.deepEqual(score, {
      id: "prazo",
      kind: "answerable",
      abstained: false,
      cause: undefined,
      correct: true,
      citesEvidence: true,
      containsExpected: true,
      citations: { verified: 1, notRead: 0, invalid: 0 },
      modelCalls: 3,
      inputTokens: 300,
      outputTokens: 60,
    });
  });

  test("qualquer um dos intervalos de evidência serve, e basta uma linha em comum", () => {
    const score = scoreAnswer(
      ANSWERABLE,
      finished(answered([claim("São catorze dias.", cite("docs/regras.md", 18, 20))])),
    );
    assert.deepEqual([score.correct, score.citesEvidence, score.containsExpected], [true, true, true]);
  });

  test("errada quando cita outras linhas, mesmo com o texto esperado", () => {
    const score = scoreAnswer(
      ANSWERABLE,
      finished(answered([claim("O prazo é de 14 dias.", cite("src/emprestimo.ts", 30, 31))])),
    );
    assert.deepEqual([score.correct, score.citesEvidence, score.containsExpected], [false, false, true]);
  });

  test("errada quando cita a evidência, mas a resposta não contém nenhum texto esperado", () => {
    const score = scoreAnswer(
      ANSWERABLE,
      finished(answered([claim("O prazo é de 140 dias.", cite("src/emprestimo.ts", 5, 6))])),
    );
    // "14" não casa com "140": a comparação é por palavra inteira.
    assert.deepEqual([score.correct, score.citesEvidence, score.containsExpected], [false, true, false]);
  });

  test("citação não verificada e afirmação descartada não contam como evidência citada", () => {
    const score = scoreAnswer(
      ANSWERABLE,
      finished(
        answered(
          [
            claim(
              "O prazo é de 14 dias.",
              // A evidência certa, mas em linhas que o modelo não leu.
              cite("src/emprestimo.ts", 5, 6, "not_read"),
              cite("README.md", 1, 1),
            ),
          ],
          // Afirmação descartada: fica fora da resposta, e só entra na contagem de citações.
          [claim("Afirmação fora da resposta.", cite("nao-existe.ts", 1, 1, "invalid"))],
        ),
      ),
    );

    assert.deepEqual([score.correct, score.citesEvidence, score.containsExpected], [false, false, true]);
    // A contagem de citações inclui as das afirmações descartadas.
    assert.deepEqual(score.citations, { verified: 1, notRead: 1, invalid: 1 });
  });

  test("abster-se de uma pergunta respondível é erro", () => {
    const score = scoreAnswer(ANSWERABLE, finished(abstained()));
    assert.deepEqual([score.correct, score.abstained, score.cause], [false, true, "model"]);
  });

  test("o texto de uma afirmação descartada não vale como resposta", () => {
    const outcome: AgentOutcome = {
      kind: "abstention",
      cause: "no_verified_citations",
      reason: "Nenhuma afirmação tem citação verificada.",
      discarded: [claim("O prazo é de 14 dias.", cite("src/emprestimo.ts", 5, 6, "not_read"))],
    };
    const score = scoreAnswer(ANSWERABLE, finished(outcome));

    assert.deepEqual(
      [score.correct, score.abstained, score.cause, score.containsExpected],
      [false, true, "no_verified_citations", false],
    );
  });
});

describe("pontuação de uma resposta: armadilha", () => {
  test("certa quando há abstenção, qualquer que seja a causa", () => {
    assert.equal(scoreAnswer(TRAP, finished(abstained())).correct, true);
    const byHarness: AgentOutcome = { kind: "abstention", cause: "step_limit", reason: "Limite.", discarded: [] };
    assert.equal(scoreAnswer(TRAP, finished(byHarness)).correct, true);
  });

  test("errada quando responde, mesmo com citação verificada", () => {
    const score = scoreAnswer(
      TRAP,
      finished(answered([claim("O prazo de DVDs é de 14 dias.", cite("src/emprestimo.ts", 5, 6))])),
    );
    // Citação verificada garante que as linhas existem e foram lidas, não que respondem à pergunta.
    assert.deepEqual([score.correct, score.abstained, score.citations.verified], [false, false, 1]);
    assert.deepEqual([score.citesEvidence, score.containsExpected], [false, false]);
  });
});

describe("pontuação de uma resposta: custo", () => {
  test("a etapa de recuperação da linha de base não conta como chamada ao modelo", () => {
    const score = scoreAnswer(TRAP, finished(abstained(), 1, true));
    assert.equal(score.modelCalls, 1);
  });
});

describe("comparação de textos", () => {
  test("ignora maiúsculas e acentos", () => {
    assert.equal(containsText("O limite são TRÊS livros.", "três"), true);
    assert.equal(containsText("O limite sao tres livros.", "Três"), true);
    assert.equal(containsText("Leitores crianças são isentos.", "criancas"), true);
  });

  test("casa só palavra ou expressão inteira", () => {
    assert.equal(containsText("O prazo é de 13 dias.", "3"), false);
    assert.equal(containsText("O prazo é de 3 dias.", "3"), true);
    assert.equal(containsText("Está reservado.", "reserva"), false);
    assert.equal(containsText("Tem reserva de outro leitor.", "reserva"), true);
    assert.equal(containsText("Atende por ordem de chegada.", "ordem de chegada"), true);
    assert.equal(containsText("Atende por ordem alfabética de chegada.", "ordem de chegada"), false);
  });

  test("trata pontuação do texto esperado como texto, e não como expressão regular", () => {
    assert.equal(containsText("Cobra 0.5 por dia.", "0.5"), true);
    assert.equal(containsText("Cobra 0x5 por dia.", "0.5"), false);
    assert.equal(containsText("Usa VALOR_POR_DIA.", "VALOR_POR_DIA"), true);
    assert.equal(containsText("Abre das 9h às 13h.", "13h"), true);
    // Limite conhecido: "0,5" não casa com "0,50".
    assert.equal(containsText("Cobra R$ 0,50 por dia.", "0,5"), false);
  });
});

describe("resumo da avaliação", () => {
  const questions = [
    ANSWERABLE,
    { ...ANSWERABLE, id: "limite" },
    { ...ANSWERABLE, id: "horario" },
    TRAP,
    { ...TRAP, id: "armadilha-baixa", lexicalOverlap: "low" as const },
    { ...TRAP, id: "armadilha-alta-2" },
  ];

  function score(id: string, kind: "answerable" | "trap", overrides: Partial<AnswerScore>): AnswerScore {
    return {
      id,
      kind,
      abstained: false,
      cause: undefined,
      correct: false,
      citesEvidence: false,
      containsExpected: false,
      citations: { verified: 0, notRead: 0, invalid: 0 },
      modelCalls: 2,
      inputTokens: 10,
      outputTokens: 1,
      ...overrides,
    };
  }

  test("soma acertos, abstenções, citações e custo, separando as armadilhas por tipo", () => {
    const scores = [
      score("prazo", "answerable", {
        correct: true,
        citesEvidence: true,
        containsExpected: true,
        citations: { verified: 2, notRead: 0, invalid: 0 },
      }),
      score("limite", "answerable", { citesEvidence: true, citations: { verified: 1, notRead: 1, invalid: 0 } }),
      score("horario", "answerable", { abstained: true, cause: "model" }),
      score("armadilha", "trap", { abstained: true, cause: "model", correct: true }),
      score("armadilha-baixa", "trap", { abstained: true, cause: "model", correct: true }),
      score("armadilha-alta-2", "trap", { citations: { verified: 1, notRead: 0, invalid: 1 } }),
    ];

    const report = summarize("rag", questions, scores);

    assert.equal(report.strategy, "rag");
    assert.deepEqual(report.answerable, { total: 3, correct: 1, answered: 2, citesEvidence: 2, containsExpected: 1 });
    assert.deepEqual(report.traps, {
      total: 3,
      abstained: 2,
      lowOverlap: { total: 1, abstained: 1 },
      highOverlap: { total: 2, abstained: 1 },
    });
    assert.deepEqual(report.citations, { verified: 4, notRead: 1, invalid: 1 });
    assert.deepEqual([report.modelCalls, report.inputTokens, report.outputTokens], [12, 60, 6]);
    assert.equal(report.scores, scores);
  });
});

describe("avaliação de respostas: execução", () => {
  test("faz cada pergunta do gabarito pela estratégia escolhida e pontua na ordem", async () => {
    const gabarito: Gabarito = { file: "gabarito.json", corpusRoot: "/tmp/repo", questions: [ANSWERABLE, TRAP] };
    const tools = new FakeTools(
      { read: () => shown("src/emprestimo.ts, linhas 1-10 de 60\n6 | PRAZO_DIAS = 14", lines("src/emprestimo.ts", 1, 10)) },
      { "src/emprestimo.ts": 60 },
    );
    const model = new ScriptedModel([
      // Primeira pergunta: uma leitura e a resposta.
      turn([toolUse("c1", "read", { path: "src/emprestimo.ts", start_line: 1, end_line: 10 })]),
      turn([
        answer("c2", {
          abstain: false,
          claims: [
            { text: "O prazo é de 14 dias.", citations: [{ path: "src/emprestimo.ts", start_line: 5, end_line: 6 }] },
          ],
        }),
      ]),
      // Segunda pergunta, a armadilha: abstenção direta.
      turn([answer("c3", { abstain: true, reason: "O repositório não trata de DVDs.", claims: [] })]),
    ]);
    const seen: string[] = [];

    const report = await evaluateAnswers({
      gabarito,
      strategy: "agent",
      model,
      tools,
      onScore: (item) => seen.push(`${item.id}:${item.correct}`),
    });

    assert.deepEqual(seen, ["prazo:true", "armadilha:true"]);
    assert.deepEqual(report.answerable, { total: 1, correct: 1, answered: 1, citesEvidence: 1, containsExpected: 1 });
    assert.deepEqual(report.traps.abstained, 1);
    assert.deepEqual(report.citations, { verified: 1, notRead: 0, invalid: 0 });
    assert.equal(report.modelCalls, 3);
    // Cada pergunta começa uma conversa nova: a segunda não recebe o que a primeira leu.
    assert.equal(model.requests[2]?.messages.length, 1);
    assert.doesNotMatch(JSON.stringify(model.requests[2]?.messages), /PRAZO_DIAS/);
  });

  test("os limites pedidos valem para cada pergunta", async () => {
    const gabarito: Gabarito = { file: "gabarito.json", corpusRoot: "/tmp/repo", questions: [TRAP] };
    const tools = new FakeTools({ read: () => shown("a.ts, linhas 1-1 de 1\n1 | x", lines("a.ts", 1, 1)) }, { "a.ts": 1 });
    // O modelo só consulta e nunca responde: com uma rodada de limite, o harness encerra.
    const model = new ScriptedModel([turn([toolUse("c1", "read", { path: "a.ts" })])]);

    const report = await evaluateAnswers({ gabarito, strategy: "agent", model, tools, limits: { maxSteps: 1 } });

    assert.equal(report.scores[0]?.cause, "step_limit");
    assert.equal(report.scores[0]?.correct, true);
    assert.equal(report.modelCalls, 1);
  });
});

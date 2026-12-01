import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { ANSWER_TOOL_NAME } from "../src/agent/answer.ts";
import { CONTEXT_HEADING, DEFAULT_BASELINE_CHUNKS, runBaseline } from "../src/agent/baseline.ts";
import type { StepRecord } from "../src/agent/loop.ts";
import { answerQuestion } from "../src/agent/strategy.ts";
import type { ToolOutcome } from "../src/agent/tool-host.ts";
import { answer, FakeTools, lines, ScriptedModel, shown, text, toolUse, turn } from "./agent-helpers.ts";

// Linha de base: RAG clássico de chamada única. O harness busca e lê; o modelo
// só responde. Aqui as ferramentas e o modelo são falsos.

const QUESTION = "Onde os juros são calculados?";

interface Hit {
  readonly path: string;
  readonly startLine: number;
  readonly endLine: number;
  readonly score: number;
}

const HITS: readonly Hit[] = [
  { path: "src/juros.ts", startLine: 41, endLine: 80, score: 2.5 },
  { path: "docs/guia.md", startLine: 1, endLine: 10, score: 1.2 },
];

/** Busca falsa: devolve os trechos em forma de dados e mostra só uma linha de amostra de cada. */
function searchWith(hits: readonly Hit[]): () => ToolOutcome {
  return () => ({
    text: hits.map((hit) => `${hit.path}:${hit.startLine}-${hit.endLine}  (pontuação ${hit.score})`).join("\n"),
    isError: false,
    // A amostra da busca é só a primeira linha de cada trecho.
    evidence: hits.map((hit) => lines(hit.path, hit.startLine, hit.startLine)),
    hits: [...hits],
  });
}

/** Leitura falsa: mostra exatamente o intervalo pedido. */
function read(input: unknown): ToolOutcome {
  const { path, start_line: start, end_line: end } = input as { path: string; start_line: number; end_line: number };
  return shown(`${path}, linhas ${start}-${end} de 90\n${start} | conteúdo de ${path}`, lines(path, start, end));
}

function usualTools(hits: readonly Hit[] = HITS): FakeTools {
  return new FakeTools({ search: searchWith(hits), read }, { "src/juros.ts": 90, "docs/guia.md": 10 });
}

const VALID_ANSWER = {
  abstain: false,
  claims: [
    {
      text: "Os juros são calculados em juros().",
      citations: [{ path: "src/juros.ts", start_line: 45, end_line: 47 }],
    },
  ],
};

describe("linha de base: fluxo normal", () => {
  test("o harness busca e lê; o modelo recebe tudo de uma vez e só pode responder", async () => {
    const tools = usualTools();
    const model = new ScriptedModel([turn([answer("c1", VALID_ANSWER)])]);
    const seen: StepRecord[] = [];

    const run = await runBaseline({ question: QUESTION, model, tools, onStep: (step) => seen.push(step) });

    // As consultas são fixas: uma busca com a pergunta e a leitura de cada trecho devolvido.
    assert.deepEqual(tools.calls, [
      { name: "search", input: { query: QUESTION, limit: DEFAULT_BASELINE_CHUNKS } },
      { name: "read", input: { path: "src/juros.ts", start_line: 41, end_line: 80 } },
      { name: "read", input: { path: "docs/guia.md", start_line: 1, end_line: 10 } },
    ]);

    // Uma única chamada ao modelo, que não recebe nenhuma ferramenta de consulta.
    assert.equal(model.requests.length, 1);
    const request = model.requests[0];
    assert.deepEqual(
      request?.tools.map((tool) => tool.name),
      [ANSWER_TOOL_NAME],
    );
    assert.deepEqual(request?.messages, [
      {
        role: "user",
        content: [
          { type: "text", text: QUESTION },
          {
            type: "text",
            text:
              `${CONTEXT_HEADING}\n\n` +
              "src/juros.ts, linhas 41-80 de 90\n41 | conteúdo de src/juros.ts\n\n" +
              // A leitura falsa informa sempre 90 linhas no cabeçalho.
              "docs/guia.md, linhas 1-10 de 90\n1 | conteúdo de docs/guia.md",
          },
        ],
      },
    ]);
    assert.match(request?.system ?? "", /Você não pode fazer consultas/);

    assert.equal(run.strategy, "rag");
    assert.equal(run.limits.maxSteps, 1);
    assert.deepEqual(run.usage, { inputTokens: 100, outputTokens: 20 });
    // O livro de evidências devolve os intervalos em ordem de caminho.
    assert.deepEqual(run.delivered, [lines("docs/guia.md", 1, 10), lines("src/juros.ts", 41, 80)]);

    // A recuperação é a etapa zero; a resposta do modelo é a rodada 1.
    assert.deepEqual(
      run.steps.map((step) => [step.step, step.calls.map((call) => `${call.name} [${call.status}]`)]),
      [
        [0, ["search [executed]", "read [executed]", "read [executed]"]],
        [1, [`${ANSWER_TOOL_NAME} [answer]`]],
      ],
    );
    assert.deepEqual(seen, run.steps);
    assert.deepEqual(run.steps[0] && [run.steps[0].inputTokens, run.steps[0].outputTokens], [0, 0]);

    assert.equal(run.outcome.kind, "answer");
    assert.deepEqual(run.outcome.kind === "answer" && run.outcome.claims[0]?.citations, [
      {
        path: "src/juros.ts",
        startLine: 45,
        endLine: 47,
        state: "verified",
        citedLines: 3,
        deliveredLines: 3,
        invalidReason: undefined,
        fileLineCount: 90,
      },
    ]);
  });

  test("a mesma conferência de citações do agente vale aqui: linha não entregue não é verificada", async () => {
    const tools = usualTools();
    const model = new ScriptedModel([
      turn([
        answer("c1", {
          abstain: false,
          claims: [
            // As linhas 20 a 22 existem no disco, mas ficam fora do trecho recuperado.
            { text: "Afirmação sem leitura.", citations: [{ path: "src/juros.ts", start_line: 20, end_line: 22 }] },
            { text: "Afirmação com leitura.", citations: [{ path: "docs/guia.md", start_line: 2, end_line: 3 }] },
            { text: "Afirmação inventada.", citations: [{ path: "nao-existe.ts", start_line: 1, end_line: 1 }] },
          ],
        }),
      ]),
    ]);

    const run = await runBaseline({ question: QUESTION, model, tools });

    assert.equal(run.outcome.kind, "answer");
    assert.deepEqual(run.outcome.kind === "answer" && run.outcome.claims.map((claim) => claim.text), [
      "Afirmação com leitura.",
    ]);
    assert.deepEqual(
      run.outcome.discarded.map((claim) => [claim.text, claim.citations.map((citation) => citation.state)]),
      [
        ["Afirmação sem leitura.", ["not_read"]],
        ["Afirmação inventada.", ["invalid"]],
      ],
    );
  });

  test("a amostra mostrada pela busca não é evidência: só o que foi lido e entregue ao modelo", async () => {
    // A leitura do segundo trecho falha. A busca chegou a mostrar a linha 1 dele,
    // mas o texto da busca não vai para o modelo nesta estratégia.
    const tools = new FakeTools(
      {
        search: searchWith(HITS),
        read: (input) =>
          (input as { path: string }).path === "docs/guia.md"
            ? { text: "Caminho indisponível.", isError: true, evidence: [] }
            : read(input),
      },
      { "src/juros.ts": 90, "docs/guia.md": 10 },
    );
    const model = new ScriptedModel([
      turn([
        answer("c1", {
          abstain: false,
          claims: [{ text: "Está no guia.", citations: [{ path: "docs/guia.md", start_line: 1, end_line: 1 }] }],
        }),
      ]),
    ]);

    const run = await runBaseline({ question: QUESTION, model, tools });

    assert.deepEqual(run.delivered, [lines("src/juros.ts", 41, 80)]);
    assert.deepEqual(
      run.steps[0]?.calls.map((call) => `${call.name} [${call.status}]`),
      ["search [executed]", "read [executed]", "read [failed]"],
    );
    assert.equal(run.outcome.kind, "abstention");
    assert.equal(run.outcome.kind === "abstention" && run.outcome.cause, "no_verified_citations");
    assert.deepEqual(
      run.outcome.discarded.flatMap((claim) => claim.citations.map((citation) => citation.state)),
      ["not_read"],
    );
    // O trecho que falhou não aparece no contexto.
    assert.doesNotMatch(JSON.stringify(model.requests[0]?.messages), /docs\/guia\.md/);
  });
});

describe("linha de base: limites", () => {
  test("um trecho que não cabe no limite de caracteres fica fora do contexto e do livro de evidências", async () => {
    const sizes: Readonly<Record<string, number>> = { "a.ts": 40, "b.ts": 40, "c.ts": 15 };
    const tools = new FakeTools(
      {
        search: searchWith([
          { path: "a.ts", startLine: 1, endLine: 5, score: 3 },
          { path: "b.ts", startLine: 1, endLine: 5, score: 2 },
          { path: "c.ts", startLine: 1, endLine: 5, score: 1 },
        ]),
        read: (input) => {
          const { path } = input as { path: string };
          return shown(path.padEnd(sizes[path] ?? 0, "."), lines(path, 1, 5));
        },
      },
      { "a.ts": 5, "b.ts": 5, "c.ts": 5 },
    );
    const model = new ScriptedModel([
      turn([
        answer("c1", {
          abstain: false,
          claims: [
            { text: "Em a.", citations: [{ path: "a.ts", start_line: 1, end_line: 5 }] },
            { text: "Em b.", citations: [{ path: "b.ts", start_line: 1, end_line: 5 }] },
          ],
        }),
      ]),
    ]);

    // 60 caracteres: cabem a.ts (40) e c.ts (15), mas não b.ts (40).
    const run = await runBaseline({ question: QUESTION, model, tools, limits: { maxCharsPerRound: 60 } });

    assert.deepEqual(
      run.steps[0]?.calls.map((call) => `${call.name} [${call.status}] ${call.chars}`),
      ["search [executed] 0", "read [executed] 40", "read [omitted_round_chars] 0", "read [executed] 15"],
    );
    assert.deepEqual(run.delivered, [lines("a.ts", 1, 5), lines("c.ts", 1, 5)]);
    const context = JSON.stringify(model.requests[0]?.messages);
    assert.match(context, /a\.ts\.{36}/);
    assert.doesNotMatch(context, /b\.ts/);
    // A citação do trecho omitido não é verificada, mesmo com o arquivo existindo.
    assert.deepEqual(
      run.outcome.discarded.map((claim) => [claim.text, claim.citations[0]?.state]),
      [["Em b.", "not_read"]],
    );
  });

  test("o texto das linhas entra no livro só para os trechos postos no contexto", async () => {
    const sizes: Readonly<Record<string, number>> = { "a.ts": 40, "b.ts": 40, "c.ts": 15 };
    const tools = new FakeTools(
      {
        search: searchWith([
          { path: "a.ts", startLine: 1, endLine: 5, score: 3 },
          { path: "b.ts", startLine: 1, endLine: 5, score: 2 },
          { path: "c.ts", startLine: 1, endLine: 5, score: 1 },
        ]),
        read: (input) => {
          const { path } = input as { path: string };
          return {
            ...shown(path.padEnd(sizes[path] ?? 0, "."), lines(path, 1, 5)),
            lines: [{ path, line: 1, text: `início de ${path}` }],
          };
        },
      },
      { "a.ts": 5, "b.ts": 5, "c.ts": 5 },
    );
    const model = new ScriptedModel([turn([answer("c1", { abstain: true, reason: "Sem evidência.", claims: [] })])]);

    // 60 caracteres: cabem a.ts (40) e c.ts (15), mas não b.ts (40).
    const run = await runBaseline({ question: QUESTION, model, tools, limits: { maxCharsPerRound: 60 } });

    assert.deepEqual(run.deliveredText, [
      { path: "a.ts", line: 1, text: "início de a.ts", varied: false },
      { path: "c.ts", line: 1, text: "início de c.ts", varied: false },
    ]);
  });

  test("a quantidade de trechos é configurável, e a consulta longa é cortada só na busca", async () => {
    const tools = usualTools();
    const model = new ScriptedModel([turn([answer("c1", { abstain: true, reason: "Sem evidência.", claims: [] })])]);
    const longQuestion = `${"palavra ".repeat(60)}fim?`;

    await runBaseline({ question: longQuestion, model, tools, chunks: 2 });

    assert.deepEqual(tools.calls[0], { name: "search", input: { query: longQuestion.slice(0, 300), limit: 2 } });
    // A pergunta chega inteira ao modelo.
    assert.deepEqual((model.requests[0]?.messages[0]?.content as { text: string }[])[0]?.text, longQuestion);
  });

  test("é sempre uma chamada ao modelo, qualquer que seja o limite de rodadas pedido", async () => {
    const model = new ScriptedModel([turn([answer("c1", VALID_ANSWER)])]);
    const run = await runBaseline({ question: QUESTION, model, tools: usualTools(), limits: { maxSteps: 8 } });

    assert.equal(model.requests.length, 1);
    assert.equal(run.limits.maxSteps, 1);
  });
});

describe("linha de base: quando não há o que responder", () => {
  test("sem trechos, o modelo é avisado e pode se abster", async () => {
    const tools = usualTools([]);
    const model = new ScriptedModel([
      turn([answer("c1", { abstain: true, reason: "Nenhum trecho trata da pergunta.", claims: [] })]),
    ]);

    const run = await runBaseline({ question: QUESTION, model, tools });

    assert.deepEqual(tools.calls.map((call) => call.name), ["search"]);
    assert.match(
      JSON.stringify(model.requests[0]?.messages),
      /A busca não encontrou nenhum trecho para esta pergunta\./,
    );
    assert.deepEqual(run.outcome, {
      kind: "abstention",
      cause: "model",
      reason: "Nenhum trecho trata da pergunta.",
      discarded: [],
    });
    assert.deepEqual(run.delivered, []);
  });

  test("uma falha da busca, até por exceção, não derruba a pergunta", async () => {
    for (const search of [
      (): ToolOutcome => ({ text: "Índice não encontrado.", isError: true, evidence: [] }),
      (): ToolOutcome => {
        throw new Error("conexão perdida");
      },
    ]) {
      const tools = new FakeTools({ search, read });
      const model = new ScriptedModel([turn([answer("c1", { abstain: true, reason: "Sem trechos.", claims: [] })])]);

      const run = await runBaseline({ question: QUESTION, model, tools });

      assert.deepEqual(
        run.steps[0]?.calls.map((call) => `${call.name} [${call.status}]`),
        ["search [failed]"],
      );
      assert.equal(run.outcome.kind, "abstention");
    }
  });

  test("resposta em texto solto vira abstenção, sem segunda chamada", async () => {
    const model = new ScriptedModel([turn([text("Os juros ficam em src/juros.ts.")])]);
    const run = await runBaseline({ question: QUESTION, model, tools: usualTools() });

    assert.equal(model.requests.length, 1);
    assert.equal(run.outcome.kind === "abstention" && run.outcome.cause, "no_structured_answer");
    assert.deepEqual(run.steps[1]?.calls, []);
  });

  test("resposta fora do formato vira abstenção: não há rodada seguinte para corrigir", async () => {
    const model = new ScriptedModel([turn([answer("c1", { abstain: "talvez" })])]);
    const run = await runBaseline({ question: QUESTION, model, tools: usualTools() });

    assert.equal(model.requests.length, 1);
    assert.equal(run.outcome.kind === "abstention" && run.outcome.cause, "no_structured_answer");
    assert.deepEqual(
      run.steps[1]?.calls.map((call) => call.status),
      ["invalid_answer"],
    );
  });

  test("recusa e resposta cortada por tamanho são abstenções com causa própria", async () => {
    const refused = await runBaseline({
      question: QUESTION,
      model: new ScriptedModel([turn([text("Não posso ajudar.")], "refusal")]),
      tools: usualTools(),
    });
    const truncated = await runBaseline({
      question: QUESTION,
      // Mesmo que venha uma resposta parcial, ela não é aproveitada.
      model: new ScriptedModel([turn([answer("c1", VALID_ANSWER)], "max_tokens")]),
      tools: usualTools(),
    });

    assert.equal(refused.outcome.kind === "abstention" && refused.outcome.cause, "refusal");
    assert.equal(truncated.outcome.kind === "abstention" && truncated.outcome.cause, "truncated");
  });

  test("uma chamada de consulta feita pelo modelo é ignorada: ele não tem como consultar", async () => {
    const tools = usualTools();
    const model = new ScriptedModel([turn([toolUse("c1", "read", { path: "src/segredo.ts" })])]);

    const run = await runBaseline({ question: QUESTION, model, tools });

    // Só as consultas fixas do harness foram executadas.
    assert.deepEqual(tools.calls.map((call) => call.name), ["search", "read", "read"]);
    assert.equal(run.outcome.kind === "abstention" && run.outcome.cause, "no_structured_answer");
  });
});

describe("escolha da estratégia", () => {
  test("rag usa a linha de base; agent usa o laço em que o modelo decide", async () => {
    const baseline = await answerQuestion("rag", {
      question: QUESTION,
      model: new ScriptedModel([turn([answer("c1", VALID_ANSWER)])]),
      tools: usualTools(),
    });
    const agentTools = usualTools();
    const agent = await answerQuestion("agent", {
      question: QUESTION,
      model: new ScriptedModel([
        turn([toolUse("c1", "read", { path: "src/juros.ts", start_line: 44, end_line: 48 })]),
        turn([answer("c2", VALID_ANSWER)]),
      ]),
      tools: agentTools,
    });

    assert.equal(baseline.strategy, "rag");
    assert.equal(agent.strategy, "agent");
    // No agente, quem escolheu a consulta foi o modelo: não houve busca fixa.
    assert.deepEqual(agentTools.calls.map((call) => call.name), ["read"]);
    assert.deepEqual(agent.steps.map((step) => step.step), [1, 2]);
    assert.equal(agent.outcome.kind, "answer");
  });
});

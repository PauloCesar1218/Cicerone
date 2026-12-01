import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { ANSWER_TOOL_NAME } from "../src/agent/answer.ts";
import { DEFAULT_AGENT_LIMITS } from "../src/agent/limits.ts";
import { runAgent } from "../src/agent/loop.ts";
import { FINAL_STEP_NOTE, USE_ANSWER_TOOL_NOTE } from "../src/agent/prompt.ts";
import {
  answer,
  FakeTools,
  lastUserBlocks,
  lines,
  ScriptedModel,
  shown,
  text,
  toolUse,
  turn,
} from "./agent-helpers.ts";

const QUESTION = "Onde os juros são calculados?";

/** Ferramentas falsas usuais: uma busca e uma leitura que mostra as linhas 40 a 50. */
function usualTools(): FakeTools {
  return new FakeTools(
    {
      search: () => shown("src/juros.ts:41-80\n    45 | export function juros()", lines("src/juros.ts", 45, 45)),
      read: () => shown("src/juros.ts, linhas 40-50 de 90\n...", lines("src/juros.ts", 40, 50)),
    },
    // No disco falso existem dois arquivos; só o primeiro é lido pelas ferramentas acima.
    { "src/juros.ts": 90, "src/outro.ts": 30 },
  );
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

describe("laço do agente: fluxo normal", () => {
  test("o modelo decide as consultas, o harness executa e a resposta é conferida", async () => {
    const tools = usualTools();
    const model = new ScriptedModel([
      turn([toolUse("c1", "search", { query: "juros" })]),
      turn([toolUse("c2", "read", { path: "src/juros.ts", start_line: 40, end_line: 50 })]),
      turn([answer("c3", VALID_ANSWER)]),
    ]);

    const run = await runAgent({ question: QUESTION, model, tools });

    assert.deepEqual(tools.calls, [
      { name: "search", input: { query: "juros" } },
      { name: "read", input: { path: "src/juros.ts", start_line: 40, end_line: 50 } },
    ]);
    assert.deepEqual(run.outcome, {
      kind: "answer",
      claims: [
        {
          text: "Os juros são calculados em juros().",
          citations: [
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
          ],
        },
      ],
      discarded: [],
    });
    // O livro de evidências junta o que a busca e a leitura entregaram.
    assert.deepEqual(run.delivered, [{ path: "src/juros.ts", startLine: 40, endLine: 50 }]);
    // A conferência no disco acontece depois da resposta, pelo servidor de ferramentas.
    assert.deepEqual(tools.checkedFiles, ["src/juros.ts"]);
    assert.deepEqual(
      run.steps.map((step) => step.calls.map((call) => `${call.name}:${call.status}`)),
      [["search:executed"], ["read:executed"], [`${ANSWER_TOOL_NAME}:answer`]],
    );
  });

  test("o modelo recebe a pergunta, as ferramentas do servidor e a de resposta", async () => {
    const model = new ScriptedModel([turn([answer("c1", { abstain: true, claims: [] })])]);
    await runAgent({ question: QUESTION, model, tools: usualTools() });

    const [request] = model.requests;
    assert.deepEqual(request?.messages, [{ role: "user", content: QUESTION }]);
    assert.deepEqual(
      request?.tools.map((tool) => tool.name),
      ["search", "read", ANSWER_TOOL_NAME],
    );
  });

  test("as instruções informam ao modelo os limites em vigor", async () => {
    const model = new ScriptedModel([turn([answer("c1", { abstain: true, claims: [] })])]);
    await runAgent({
      question: QUESTION,
      model,
      tools: usualTools(),
      limits: { maxSteps: 7, maxParallelCalls: 3, maxCharsPerRound: 1234 },
    });

    const system = model.requests[0]?.system ?? "";
    assert.match(system, /7 rodadas/);
    assert.match(system, /no máximo 3 chamadas/);
    assert.match(system, /1234 caracteres/);
  });

  test("a conversa só cresce: cada pedido repete o anterior e acrescenta ao fim", async () => {
    const model = new ScriptedModel([
      turn([toolUse("c1", "search", {})]),
      turn([text("Vou ler o arquivo."), toolUse("c2", "read", {})]),
      turn([answer("c3", VALID_ANSWER)]),
    ]);
    await runAgent({ question: QUESTION, model, tools: usualTools() });

    assert.equal(model.requests.length, 3);
    for (let index = 1; index < model.requests.length; index += 1) {
      const previous = model.requests[index - 1]?.messages ?? [];
      const current = model.requests[index]?.messages ?? [];
      assert.deepEqual(current.slice(0, previous.length), previous);
      assert.equal(current.length, previous.length + 2);
    }
  });

  test("os resultados de uma rodada voltam em uma única mensagem, um por chamada", async () => {
    const model = new ScriptedModel([
      turn([toolUse("c1", "search", {}), toolUse("c2", "read", {})]),
      turn([answer("c3", VALID_ANSWER)]),
    ]);
    await runAgent({ question: QUESTION, model, tools: usualTools() });

    const blocks = lastUserBlocks(model.requests[1]!);
    assert.deepEqual(
      blocks.map((block) => [block["type"], block["tool_use_id"]]),
      [
        ["tool_result", "c1"],
        ["tool_result", "c2"],
      ],
    );
  });

  test("soma o uso de tokens de todas as rodadas", async () => {
    const model = new ScriptedModel([turn([toolUse("c1", "read", {})]), turn([answer("c2", VALID_ANSWER)])]);
    const run = await runAgent({ question: QUESTION, model, tools: usualTools() });

    assert.deepEqual(run.usage, { inputTokens: 200, outputTokens: 40 });
    assert.deepEqual(run.limits, DEFAULT_AGENT_LIMITS);
  });
});

describe("laço do agente: limite de chamadas paralelas", () => {
  test("executa só as primeiras chamadas e devolve as excedentes como não executadas", async () => {
    const tools = usualTools();
    const model = new ScriptedModel([
      turn([
        toolUse("c1", "read", { n: 1 }),
        toolUse("c2", "read", { n: 2 }),
        toolUse("c3", "read", { n: 3 }),
        toolUse("c4", "search", { n: 4 }),
      ]),
      turn([answer("c5", VALID_ANSWER)]),
    ]);

    const run = await runAgent({ question: QUESTION, model, tools, limits: { maxParallelCalls: 2 } });

    assert.deepEqual(tools.calls, [
      { name: "read", input: { n: 1 } },
      { name: "read", input: { n: 2 } },
    ]);
    const blocks = lastUserBlocks(model.requests[1]!);
    assert.deepEqual(
      blocks.map((block) => [block["tool_use_id"], block["is_error"] === true]),
      [
        ["c1", false],
        ["c2", false],
        ["c3", true],
        ["c4", true],
      ],
    );
    assert.match(String(blocks[2]?.["content"]), /limite é de 2 chamadas por rodada/);
    assert.deepEqual(
      run.steps[0]?.calls.map((call) => call.status),
      ["executed", "executed", "skipped_parallel_limit", "skipped_parallel_limit"],
    );
  });

  test("as chamadas de uma rodada rodam ao mesmo tempo", { timeout: 2000 }, async () => {
    // Cada chamada só termina depois que as duas começaram. Se o harness as
    // executasse uma após a outra, a primeira nunca terminaria e o teste falharia por tempo.
    let started = 0;
    let release: () => void = () => {};
    const bothStarted = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tools = new FakeTools({
      read: async () => {
        started += 1;
        if (started === 2) release();
        await bothStarted;
        return shown("ok");
      },
    });
    const model = new ScriptedModel([
      turn([toolUse("c1", "read", {}), toolUse("c2", "read", {})]),
      turn([answer("c3", { abstain: true, claims: [] })]),
    ]);

    await runAgent({ question: QUESTION, model, tools });
    assert.equal(started, 2);
  });
});

describe("laço do agente: limite de caracteres por rodada", () => {
  function sizedTools(): FakeTools {
    return new FakeTools(
      {
        read: (input) => {
          const { file, size } = input as { file: string; size: number };
          // O texto de uma das linhas vem junto, como o servidor MCP o informa.
          return { ...shown("x".repeat(size), lines(file, 1, 10)), lines: [{ path: file, line: 1, text: `início de ${file}` }] };
        },
      },
      { "a.ts": 10, "b.ts": 10, "c.ts": 10 },
    );
  }

  test("o texto das linhas de um resultado omitido também não entra no livro de evidências", async () => {
    const model = new ScriptedModel([
      turn([
        toolUse("c1", "read", { file: "a.ts", size: 60 }),
        toolUse("c2", "read", { file: "b.ts", size: 60 }),
        toolUse("c3", "read", { file: "c.ts", size: 40 }),
      ]),
      turn([answer("c4", { abstain: true, claims: [] })]),
    ]);

    const run = await runAgent({ question: QUESTION, model, tools: sizedTools(), limits: { maxCharsPerRound: 100 } });

    // b.ts foi omitido: nem o intervalo nem o texto dele chegaram ao modelo.
    assert.deepEqual(run.deliveredText, [
      { path: "a.ts", line: 1, text: "início de a.ts", varied: false },
      { path: "c.ts", line: 1, text: "início de c.ts", varied: false },
    ]);
  });

  test("um resultado entra inteiro ou é omitido, e os seguintes ainda podem caber", async () => {
    const model = new ScriptedModel([
      turn([
        toolUse("c1", "read", { file: "a.ts", size: 60 }),
        toolUse("c2", "read", { file: "b.ts", size: 60 }),
        toolUse("c3", "read", { file: "c.ts", size: 40 }),
      ]),
      turn([answer("c4", { abstain: true, claims: [] })]),
    ]);

    const run = await runAgent({
      question: QUESTION,
      model,
      tools: sizedTools(),
      limits: { maxCharsPerRound: 100 },
    });

    const blocks = lastUserBlocks(model.requests[1]!);
    assert.equal(blocks[0]?.["content"], "x".repeat(60));
    assert.match(String(blocks[1]?.["content"]), /Resultado omitido: ele tem 60 caracteres e restavam 40/);
    assert.equal(blocks[1]?.["is_error"], true);
    assert.equal(blocks[2]?.["content"], "x".repeat(40));
    assert.deepEqual(
      run.steps[0]?.calls.map((call) => [call.status, call.chars]),
      [
        ["executed", 60],
        ["omitted_round_chars", 0],
        ["executed", 40],
      ],
    );
  });

  test("o limite vale por rodada: a rodada seguinte começa com o limite inteiro", async () => {
    const model = new ScriptedModel([
      turn([toolUse("c1", "read", { file: "a.ts", size: 90 })]),
      turn([toolUse("c2", "read", { file: "b.ts", size: 90 })]),
      turn([answer("c3", { abstain: true, claims: [] })]),
    ]);

    const run = await runAgent({
      question: QUESTION,
      model,
      tools: sizedTools(),
      limits: { maxCharsPerRound: 100 },
    });

    assert.deepEqual(
      run.steps.slice(0, 2).map((step) => step.calls[0]?.status),
      ["executed", "executed"],
    );
  });

  test("linhas de um resultado omitido não valem como evidência", async () => {
    const model = new ScriptedModel([
      turn([
        toolUse("c1", "read", { file: "a.ts", size: 60 }),
        toolUse("c2", "read", { file: "b.ts", size: 60 }),
      ]),
      turn([
        answer("c3", {
          abstain: false,
          claims: [
            { text: "Sobre a.", citations: [{ path: "a.ts", start_line: 1, end_line: 10 }] },
            { text: "Sobre b.", citations: [{ path: "b.ts", start_line: 1, end_line: 10 }] },
          ],
        }),
      ]),
    ]);

    const run = await runAgent({
      question: QUESTION,
      model,
      tools: sizedTools(),
      limits: { maxCharsPerRound: 100 },
    });

    assert.equal(run.outcome.kind, "answer");
    assert.deepEqual(run.outcome.kind === "answer" && run.outcome.claims.map((claim) => claim.text), [
      "Sobre a.",
    ]);
    // O arquivo b.ts existe no disco, mas nenhuma linha dele chegou ao modelo.
    assert.deepEqual(
      run.outcome.discarded.map((claim) => [claim.text, claim.citations[0]?.state, claim.citations[0]?.deliveredLines]),
      [["Sobre b.", "not_read", 0]],
    );
    assert.deepEqual(run.delivered, [{ path: "a.ts", startLine: 1, endLine: 10 }]);
  });
});

describe("laço do agente: limite de rodadas", () => {
  test("para na última rodada e se abstém quando o modelo não responde", async () => {
    const tools = usualTools();
    const model = new ScriptedModel([
      turn([toolUse("c1", "search", {})]),
      turn([toolUse("c2", "read", {})]),
      turn([toolUse("c3", "read", {})]),
      turn([toolUse("c4", "read", {})]),
    ]);

    const run = await runAgent({ question: QUESTION, model, tools, limits: { maxSteps: 3 } });

    assert.equal(model.requests.length, 3);
    assert.equal(run.steps.length, 3);
    assert.equal(run.outcome.kind, "abstention");
    assert.equal(run.outcome.kind === "abstention" && run.outcome.cause, "step_limit");
  });

  test("avisa o modelo antes da última rodada, e só então", async () => {
    const model = new ScriptedModel([
      turn([toolUse("c1", "search", {})]),
      turn([toolUse("c2", "read", {})]),
      turn([answer("c3", VALID_ANSWER)]),
    ]);
    await runAgent({ question: QUESTION, model, tools: usualTools(), limits: { maxSteps: 3 } });

    const noteIn = (index: number): boolean =>
      lastUserBlocks(model.requests[index]!).some((block) => block["text"] === FINAL_STEP_NOTE);
    assert.equal(noteIn(1), false);
    assert.equal(noteIn(2), true);
    // O aviso vem depois dos resultados das ferramentas, na mesma mensagem.
    assert.equal(lastUserBlocks(model.requests[2]!).at(-1)?.["text"], FINAL_STEP_NOTE);
  });

  test("uma resposta entregue na última rodada é aceita", async () => {
    const model = new ScriptedModel([turn([toolUse("c1", "read", {})]), turn([answer("c2", VALID_ANSWER)])]);
    const run = await runAgent({ question: QUESTION, model, tools: usualTools(), limits: { maxSteps: 2 } });
    assert.equal(run.outcome.kind, "answer");
  });

  test("com uma única rodada, o aviso já vai junto com a pergunta", async () => {
    const model = new ScriptedModel([turn([answer("c1", { abstain: true, claims: [] })])]);
    await runAgent({ question: QUESTION, model, tools: usualTools(), limits: { maxSteps: 1 } });
    assert.equal(model.requests[0]?.messages[0]?.content, `${QUESTION}\n\n${FINAL_STEP_NOTE}`);
  });

  test("recusa limites inválidos", async () => {
    const model = new ScriptedModel([]);
    await assert.rejects(
      runAgent({ question: QUESTION, model, tools: usualTools(), limits: { maxSteps: 0 } }),
      RangeError,
    );
  });
});

describe("laço do agente: resposta final", () => {
  test("separa citação verificada, não lida e inválida, e mantém só a afirmação comprovada", async () => {
    const model = new ScriptedModel([
      turn([toolUse("c1", "read", {})]),
      turn([
        answer("c2", {
          abstain: false,
          claims: [
            { text: "Comprovada.", citations: [{ path: "src/juros.ts", start_line: 40, end_line: 50 }] },
            { text: "Nunca lida.", citations: [{ path: "src/outro.ts", start_line: 1, end_line: 5 }] },
            { text: "Além do que foi lido.", citations: [{ path: "src/juros.ts", start_line: 45, end_line: 60 }] },
            { text: "Arquivo inexistente.", citations: [{ path: "src/fantasma.ts", start_line: 1, end_line: 5 }] },
            { text: "Linhas além do fim.", citations: [{ path: "src/juros.ts", start_line: 85, end_line: 95 }] },
          ],
        }),
      ]),
    ]);

    const run = await runAgent({ question: QUESTION, model, tools: usualTools() });

    assert.equal(run.outcome.kind, "answer");
    assert.deepEqual(run.outcome.kind === "answer" && run.outcome.claims.map((claim) => claim.text), [
      "Comprovada.",
    ]);
    assert.deepEqual(
      run.outcome.discarded.map((claim) => [claim.text, claim.citations[0]?.state, claim.citations[0]?.invalidReason]),
      [
        ["Nunca lida.", "not_read", undefined],
        // 6 das 16 linhas citadas foram lidas: abaixo de 80%.
        ["Além do que foi lido.", "not_read", undefined],
        ["Arquivo inexistente.", "invalid", "file_unavailable"],
        ["Linhas além do fim.", "invalid", "lines_out_of_range"],
      ],
    );
  });

  test("abstém-se quando nenhuma afirmação tem citação verificada", async () => {
    const model = new ScriptedModel([
      turn([
        answer("c1", {
          abstain: false,
          claims: [{ text: "Sem ter lido nada.", citations: [{ path: "src/juros.ts", start_line: 1, end_line: 2 }] }],
        }),
      ]),
    ]);

    const run = await runAgent({ question: QUESTION, model, tools: usualTools() });

    assert.equal(run.outcome.kind, "abstention");
    assert.equal(run.outcome.kind === "abstention" && run.outcome.cause, "no_verified_citations");
    assert.deepEqual(
      run.outcome.discarded.map((claim) => claim.citations.map((citation) => citation.state)),
      [["not_read"]],
    );
  });

  test("arquivo apagado ou encurtado depois da leitura: a citação é inválida, mas guarda o que foi entregue", async () => {
    // As ferramentas mostram as linhas 1 a 10 de dois arquivos. Na hora da
    // conferência, um deles já não existe no disco e o outro tem só 5 linhas.
    const tools = new FakeTools(
      {
        read: (input) => {
          const { path } = input as { path: string };
          return shown(`${path}, linhas 1-10 de 10\n...`, lines(path, 1, 10));
        },
      },
      { "src/encurtado.ts": 5 },
    );
    const model = new ScriptedModel([
      turn([toolUse("c1", "read", { path: "src/apagado.ts" }), toolUse("c2", "read", { path: "src/encurtado.ts" })]),
      turn([
        answer("c3", {
          abstain: false,
          claims: [
            { text: "Sobre o apagado.", citations: [{ path: "src/apagado.ts", start_line: 2, end_line: 9 }] },
            { text: "Sobre o encurtado.", citations: [{ path: "src/encurtado.ts", start_line: 3, end_line: 8 }] },
            { text: "Sobre um nunca lido.", citations: [{ path: "src/fantasma.ts", start_line: 1, end_line: 4 }] },
          ],
        }),
      ]),
    ]);

    const run = await runAgent({ question: QUESTION, model, tools });

    // Nenhuma citação é verificada: as linhas entregues não tornam válida uma citação inválida.
    assert.equal(run.outcome.kind, "abstention");
    assert.deepEqual(
      run.outcome.discarded.map((claim) => {
        const citation = claim.citations[0];
        return [claim.text, citation?.state, citation?.invalidReason, citation?.citedLines, citation?.deliveredLines];
      }),
      [
        ["Sobre o apagado.", "invalid", "file_unavailable", 8, 8],
        ["Sobre o encurtado.", "invalid", "lines_out_of_range", 6, 6],
        // Nunca lido e não verificável: a contagem fica sem valor, e não zero.
        ["Sobre um nunca lido.", "invalid", "file_unavailable", 4, undefined],
      ],
    );
    // O livro de evidências continua dizendo o que chegou ao modelo.
    assert.deepEqual(run.delivered, [lines("src/apagado.ts", 1, 10), lines("src/encurtado.ts", 1, 10)]);
  });

  test("respeita a abstenção declarada pelo modelo", async () => {
    const model = new ScriptedModel([
      turn([answer("c1", { abstain: true, reason: "Não há código de juros no repositório.", claims: [] })]),
    ]);
    const run = await runAgent({ question: QUESTION, model, tools: usualTools() });

    assert.deepEqual(run.outcome, {
      kind: "abstention",
      cause: "model",
      reason: "Não há código de juros no repositório.",
      discarded: [],
    });
  });

  test("resposta com formato inválido volta ao modelo, que pode corrigir", async () => {
    const model = new ScriptedModel([
      turn([answer("c1", { claims: "isto deveria ser uma lista" })]),
      turn([answer("c2", { abstain: true, claims: [] })]),
    ]);
    const run = await runAgent({ question: QUESTION, model, tools: usualTools() });

    const [block] = lastUserBlocks(model.requests[1]!);
    assert.equal(block?.["tool_use_id"], "c1");
    assert.equal(block?.["is_error"], true);
    assert.match(String(block?.["content"]), /Entrada inválida para responder: .*abstain/);
    assert.deepEqual(
      run.steps.map((step) => step.calls[0]?.status),
      ["invalid_answer", "answer"],
    );
  });

  test("consultas pedidas junto com a resposta final não são executadas", async () => {
    const tools = usualTools();
    const model = new ScriptedModel([turn([toolUse("c1", "read", {}), answer("c2", { abstain: true, claims: [] })])]);
    const run = await runAgent({ question: QUESTION, model, tools });

    assert.deepEqual(tools.calls, []);
    assert.deepEqual(
      run.steps[0]?.calls.map((call) => call.status),
      ["skipped_with_answer", "answer"],
    );
  });

  test("texto solto não é aceito como resposta: o modelo é lembrado de usar a ferramenta", async () => {
    const model = new ScriptedModel([turn([text("Os juros ficam em juros.ts.")]), turn([answer("c1", VALID_ANSWER)])]);
    const run = await runAgent({ question: QUESTION, model, tools: usualTools() });

    assert.deepEqual(lastUserBlocks(model.requests[1]!), [{ type: "text", text: USE_ANSWER_TOOL_NOTE }]);
    // A resposta cita linhas que nunca foram mostradas, então termina em abstenção.
    assert.equal(run.outcome.kind === "abstention" && run.outcome.cause, "no_verified_citations");
  });

  test("abstém-se quando o modelo insiste em texto solto até o fim das rodadas", async () => {
    const model = new ScriptedModel([turn([text("um")]), turn([text("dois")])]);
    const run = await runAgent({ question: QUESTION, model, tools: usualTools(), limits: { maxSteps: 2 } });

    assert.equal(run.outcome.kind === "abstention" && run.outcome.cause, "no_structured_answer");
  });
});

describe("laço do agente: falhas", () => {
  test("em recusa do modelo, nada é executado e o resultado é abstenção", async () => {
    const tools = usualTools();
    const model = new ScriptedModel([turn([toolUse("c1", "read", {})], "refusal")]);
    const run = await runAgent({ question: QUESTION, model, tools });

    assert.deepEqual(tools.calls, []);
    assert.equal(run.outcome.kind === "abstention" && run.outcome.cause, "refusal");
  });

  test("em resposta cortada por tamanho, nada é executado e o resultado é abstenção", async () => {
    const tools = usualTools();
    const model = new ScriptedModel([turn([toolUse("c1", "read", {})], "max_tokens")]);
    const run = await runAgent({ question: QUESTION, model, tools });

    assert.deepEqual(tools.calls, []);
    assert.equal(run.outcome.kind === "abstention" && run.outcome.cause, "truncated");
  });

  test("uma ferramenta que falha vira resultado de erro e o laço continua", async () => {
    const tools = new FakeTools({
      read: () => {
        throw new Error("disco indisponível");
      },
    });
    const model = new ScriptedModel([turn([toolUse("c1", "read", {})]), turn([answer("c2", { abstain: true, claims: [] })])]);
    const run = await runAgent({ question: QUESTION, model, tools });

    const [block] = lastUserBlocks(model.requests[1]!);
    assert.equal(block?.["is_error"], true);
    assert.match(String(block?.["content"]), /A ferramenta read falhou: disco indisponível/);
    assert.equal(run.steps[0]?.calls[0]?.status, "failed");
  });

  test("ferramenta inexistente pedida pelo modelo vira resultado de erro", async () => {
    const model = new ScriptedModel([turn([toolUse("c1", "apagar_tudo", {})]), turn([answer("c2", { abstain: true, claims: [] })])]);
    const run = await runAgent({ question: QUESTION, model, tools: usualTools() });

    assert.equal(lastUserBlocks(model.requests[1]!)[0]?.["is_error"], true);
    assert.equal(run.steps[0]?.calls[0]?.status, "failed");
  });

  test("erro devolvido pela ferramenta é repassado ao modelo como erro", async () => {
    const tools = new FakeTools({ read: () => ({ text: "Caminho indisponível", isError: true, evidence: [] }) });
    const model = new ScriptedModel([turn([toolUse("c1", "read", {})]), turn([answer("c2", { abstain: true, claims: [] })])]);
    await runAgent({ question: QUESTION, model, tools });

    assert.deepEqual(lastUserBlocks(model.requests[1]!), [
      { type: "tool_result", tool_use_id: "c1", content: "Caminho indisponível", is_error: true },
    ]);
  });
});

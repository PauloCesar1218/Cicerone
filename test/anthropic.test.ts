import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";

import Anthropic from "@anthropic-ai/sdk";

import { createAnthropicModel, DEFAULT_MODEL, MAX_OUTPUT_TOKENS, ModelCallError } from "../src/agent/anthropic.ts";
import type { CreateMessage } from "../src/agent/anthropic.ts";
import type { TurnRequest } from "../src/agent/model.ts";
import { turn } from "./agent-helpers.ts";

// Nenhum teste aqui toca na rede: a chamada da API é trocada por uma função
// falsa. Estes testes fixam o pedido que enviamos, mas não provam que a API o
// aceita; isso só uma execução com chave real pode mostrar.

const REQUEST: TurnRequest = {
  system: "instruções",
  tools: [{ name: "read", description: "lê", input_schema: { type: "object" } }],
  messages: [{ role: "user", content: "pergunta" }],
};

/** Define variáveis de ambiente até o fim do teste. `undefined` remove a variável. */
function withEnvironment(t: TestContext, values: Readonly<Record<string, string | undefined>>): void {
  for (const [name, value] of Object.entries(values)) {
    const previous = process.env[name];
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }
}

function failingWith(error: unknown): CreateMessage {
  return async () => {
    throw error;
  };
}

describe("pedido enviado à API do modelo", () => {
  test("leva o modelo padrão, os limites de saída e a conversa sem alteração", async (t) => {
    withEnvironment(t, { CICERONE_MODEL: undefined, CICERONE_EFFORT: undefined });
    const sent: unknown[] = [];
    const model = createAnthropicModel({
      create: async (params) => {
        sent.push(params);
        return turn([]);
      },
    });

    await model.createTurn(REQUEST);

    // A lista de campos é exata: um campo a mais, como uma marca de recurso em beta, faz o teste falhar.
    assert.deepEqual(sent, [
      {
        model: DEFAULT_MODEL,
        max_tokens: MAX_OUTPUT_TOKENS,
        output_config: { effort: "medium" },
        cache_control: { type: "ephemeral" },
        system: REQUEST.system,
        tools: REQUEST.tools,
        messages: REQUEST.messages,
      },
    ]);
  });

  test("modelo e esforço podem vir do ambiente", async (t) => {
    withEnvironment(t, { CICERONE_MODEL: "claude-haiku-5-5", CICERONE_EFFORT: "low" });
    let sent: { model?: unknown; output_config?: unknown } = {};
    const model = createAnthropicModel({
      create: async (params) => {
        sent = params;
        return turn([]);
      },
    });

    await model.createTurn(REQUEST);

    assert.equal(sent.model, "claude-haiku-5-5");
    assert.deepEqual(sent.output_config, { effort: "low" });
  });

  test("esforço desconhecido no ambiente é recusado ao criar o modelo", (t) => {
    withEnvironment(t, { CICERONE_EFFORT: "enorme" });
    assert.throws(() => createAnthropicModel({ create: async () => turn([]) }), /CICERONE_EFFORT inválido/);
  });
});

describe("falhas ao chamar o modelo", () => {
  async function messageFor(error: unknown): Promise<string> {
    const model = createAnthropicModel({ create: failingWith(error) });
    try {
      await model.createTurn(REQUEST);
    } catch (caught) {
      assert.ok(caught instanceof ModelCallError);
      assert.equal(caught.cause, error);
      return caught.message;
    }
    throw new Error("a chamada deveria ter falhado");
  }

  test("sem credencial, explica em português como configurar a chave", async () => {
    // O SDK usa um Error comum neste caso, sem classe própria.
    const message = await messageFor(new Error("Could not resolve authentication method."));
    assert.match(message, /^Não foi possível chamar a API do modelo: Could not resolve authentication method\./);
    assert.match(message, /copie \.env\.example para \.env e preencha ANTHROPIC_API_KEY/);
  });

  test("credencial recusada pela API", async () => {
    const error = Anthropic.APIError.generate(401, undefined, "chave inválida", new Headers());
    assert.match(await messageFor(error), /A API recusou a credencial/);
  });

  test("limite de uso atingido", async () => {
    const error = Anthropic.APIError.generate(429, undefined, "devagar", new Headers());
    assert.match(await messageFor(error), /Limite de uso da API atingido/);
  });

  test("falha de rede", async () => {
    assert.match(await messageFor(new Anthropic.APIConnectionError({ message: "sem rede" })), /Não foi possível conectar/);
  });

  test("outros erros da API mostram o código devolvido", async () => {
    const error = Anthropic.APIError.generate(400, undefined, "pedido inválido", new Headers());
    assert.match(await messageFor(error), /A API do modelo devolveu um erro \(400\)/);
  });
});

import Anthropic from "@anthropic-ai/sdk";

import type { ModelClient, ModelTurn } from "./model.ts";

export const DEFAULT_MODEL = "claude-opus-5-5";
export const DEFAULT_EFFORT = "medium";
const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];

export const MAX_OUTPUT_TOKENS = 16_000;

type CreateParams = Anthropic.MessageCreateParamsNonStreaming;

/** A única chamada da API que o agente usa. Os testes a substituem para não tocar na rede. */
export type CreateMessage = (params: CreateParams) => Promise<ModelTurn>;

export interface AnthropicModelOptions {
  readonly model?: string | undefined;
  readonly effort?: Effort | undefined;
  readonly create?: CreateMessage | undefined;
}

/** Falha ao chamar o modelo, já com uma explicação em português para quem usa a ferramenta. */
export class ModelCallError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "ModelCallError";
  }
}

/**
 * Modelo real, pela API da Anthropic.
 *
 * A credencial é lida do ambiente pelo SDK (variável ANTHROPIC_API_KEY); ela
 * não passa por este código nem é repassada ao servidor MCP.
 *
 * O pedido usa só a API estável, sem recursos em beta. Se o modelo recusar um
 * pedido, não há nova tentativa em outro modelo: o laço encerra em abstenção.
 */
export function createAnthropicModel(options: AnthropicModelOptions = {}): ModelClient {
  const model = options.model ?? (process.env["CICERONE_MODEL"] || DEFAULT_MODEL);
  const effort = options.effort ?? effortFromEnvironment();
  const create = options.create ?? sdkCreate();

  return {
    async createTurn({ system, tools, messages }) {
      try {
        return await create({
          model,
          max_tokens: MAX_OUTPUT_TOKENS,
          output_config: { effort },
          // A conversa é reenviada inteira a cada rodada; o cache evita pagar de novo pelo início dela.
          cache_control: { type: "ephemeral" },
          system,
          tools: [...tools],
          messages: [...messages],
        });
      } catch (error) {
        throw new ModelCallError(describeModelError(error), { cause: error });
      }
    },
  };
}

function sdkCreate(): CreateMessage {
  const client = new Anthropic();
  return (params) => client.messages.create(params);
}

function effortFromEnvironment(): Effort {
  const value = process.env["CICERONE_EFFORT"];
  if (value === undefined || value === "") return DEFAULT_EFFORT;
  const effort = EFFORTS.find((candidate) => candidate === value);
  if (effort === undefined) {
    throw new Error(`CICERONE_EFFORT inválido: use um de ${EFFORTS.join(", ")}.`);
  }
  return effort;
}

/** Explica em português uma falha ao chamar o modelo. */
export function describeModelError(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError) {
    return "A API recusou a credencial. Confira a variável ANTHROPIC_API_KEY.";
  }
  if (error instanceof Anthropic.PermissionDeniedError) {
    return "A credencial não tem permissão para usar este modelo.";
  }
  if (error instanceof Anthropic.RateLimitError) {
    return "Limite de uso da API atingido. Tente de novo em alguns instantes.";
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return "Não foi possível conectar à API do modelo. Confira a conexão de rede.";
  }
  if (error instanceof Anthropic.APIError) {
    return `A API do modelo devolveu um erro (${error.status ?? "sem código"}): ${error.message}`;
  }
  // O pedido nem chegou à API. O caso mais comum é não haver credencial
  // configurada, e para ele o SDK não tem uma classe de erro própria.
  const detail = (error instanceof Error ? error.message : String(error)).replace(/[.\s]+$/, "");
  return (
    `Não foi possível chamar a API do modelo: ${detail}. ` +
    "Se a chave ainda não foi configurada, copie .env.example para .env e preencha ANTHROPIC_API_KEY."
  );
}

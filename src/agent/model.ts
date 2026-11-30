import type Anthropic from "@anthropic-ai/sdk";

// O laço do agente conversa com o modelo só por esta interface. Em produção ela
// é atendida pela API da Anthropic; nos testes, por um modelo falso que segue um
// roteiro. Os tipos das mensagens são os do SDK, para não duplicar definições.

export type ModelMessage = Anthropic.MessageParam;
export type ModelTool = Anthropic.Tool;
export type ModelContentBlock = Anthropic.ContentBlock;
export type ToolUseBlock = Anthropic.ToolUseBlock;
export type ToolResultBlock = Anthropic.ToolResultBlockParam;
/** Um bloco de uma mensagem enviada ao modelo: texto ou resultado de ferramenta. */
export type UserContentBlock = Anthropic.ContentBlockParam;

/** O que o laço usa de uma resposta do modelo. */
export interface ModelTurn {
  readonly content: ModelContentBlock[];
  readonly stop_reason: Anthropic.StopReason | null;
  readonly usage: { readonly input_tokens: number; readonly output_tokens: number };
}

export interface TurnRequest {
  readonly system: string;
  readonly tools: readonly ModelTool[];
  readonly messages: readonly ModelMessage[];
}

export interface ModelClient {
  /** Uma rodada: recebe a conversa inteira e devolve a resposta completa do modelo. */
  createTurn(request: TurnRequest): Promise<ModelTurn>;
}

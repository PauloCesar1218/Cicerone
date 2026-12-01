import { ANSWER_TOOL_NAME } from "../src/agent/answer.ts";
import type { AnswerInput } from "../src/agent/answer.ts";
import type {
  ModelClient,
  ModelContentBlock,
  ModelTool,
  ModelTurn,
  TurnRequest,
} from "../src/agent/model.ts";
import type { ToolHost, ToolOutcome } from "../src/agent/tool-host.ts";
import type { EvidenceRange } from "../src/protocol/evidence.ts";
import type { FileCheck } from "../src/protocol/file-check.ts";

export function text(value: string): ModelContentBlock {
  return { type: "text", text: value, citations: null };
}

export function toolUse(id: string, name: string, input: unknown): ModelContentBlock {
  // "direct": a chamada foi feita pelo próprio modelo, como acontece em todas as rodadas do agente.
  return { type: "tool_use", id, name, input, caller: { type: "direct" } };
}

export function answer(id: string, input: AnswerInput | Record<string, unknown>): ModelContentBlock {
  return toolUse(id, ANSWER_TOOL_NAME, input);
}

/** Uma resposta do modelo. O motivo de parada padrão segue o conteúdo, como na API. */
export function turn(
  content: ModelContentBlock[],
  stopReason?: ModelTurn["stop_reason"],
): ModelTurn {
  const hasToolUse = content.some((block) => block.type === "tool_use");
  return {
    content,
    stop_reason: stopReason ?? (hasToolUse ? "tool_use" : "end_turn"),
    usage: { input_tokens: 100, output_tokens: 20 },
  };
}

/** Modelo falso: devolve as respostas de um roteiro, em ordem, e guarda o que recebeu. */
export class ScriptedModel implements ModelClient {
  /** Cópia de cada pedido, tirada no momento em que chegou. */
  readonly requests: TurnRequest[] = [];
  readonly #script: ModelTurn[];

  constructor(script: readonly ModelTurn[]) {
    this.#script = [...script];
  }

  /** Executado antes de cada resposta, com o número da rodada. Serve para mudar o disco no meio da conversa. */
  beforeTurn: ((turnNumber: number) => Promise<void>) | undefined;

  async createTurn(request: TurnRequest): Promise<ModelTurn> {
    this.requests.push(structuredClone(request));
    await this.beforeTurn?.(this.requests.length);
    const next = this.#script.shift();
    if (next === undefined) throw new Error("O roteiro do modelo falso acabou.");
    return next;
  }
}

type Handler = (input: unknown) => ToolOutcome | Promise<ToolOutcome>;

/**
 * Ferramentas falsas, em memória, que guardam as chamadas recebidas.
 * `fileLines` é o "disco" falso: quantas linhas tem cada arquivo que existe.
 */
export class FakeTools implements ToolHost {
  readonly calls: { name: string; input: unknown }[] = [];
  /** Arquivos conferidos no disco pelo harness, na ordem dos pedidos. */
  readonly checkedFiles: string[] = [];
  readonly #handlers: Readonly<Record<string, Handler>>;
  readonly #fileLines: Readonly<Record<string, number>>;

  constructor(handlers: Readonly<Record<string, Handler>>, fileLines: Readonly<Record<string, number>> = {}) {
    this.#handlers = handlers;
    this.#fileLines = fileLines;
  }

  async checkFile(path: string): Promise<FileCheck> {
    this.checkedFiles.push(path);
    const lineCount = this.#fileLines[path];
    return lineCount === undefined
      ? { available: false, path, lineCount: 0 }
      : { available: true, path, lineCount };
  }

  async listTools(): Promise<ModelTool[]> {
    return Object.keys(this.#handlers).map((name) => ({
      name,
      description: `Ferramenta falsa ${name}`,
      input_schema: { type: "object" },
    }));
  }

  async callTool(name: string, input: unknown): Promise<ToolOutcome> {
    this.calls.push({ name, input });
    const handler = this.#handlers[name];
    if (handler === undefined) throw new Error(`Ferramenta desconhecida: ${name}`);
    return handler(input);
  }
}

/** Resultado de ferramenta que mostra as linhas indicadas. */
export function shown(resultText: string, ...evidence: EvidenceRange[]): ToolOutcome {
  return { text: resultText, isError: false, evidence };
}

export function lines(path: string, startLine: number, endLine: number): EvidenceRange {
  return { path, startLine, endLine };
}

/** Blocos da última mensagem de um pedido, que é sempre a que o harness acabou de montar. */
export function lastUserBlocks(request: TurnRequest): Record<string, unknown>[] {
  const content = request.messages.at(-1)?.content;
  return Array.isArray(content) ? (content as unknown as Record<string, unknown>[]) : [];
}

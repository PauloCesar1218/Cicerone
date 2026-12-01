import { abstention, ANSWER_TOOL_NAME, AnswerInputSchema, answerTool, verifyAnswer } from "./answer.ts";
import type { AgentOutcome } from "./answer.ts";
import type { EvidenceRange } from "../protocol/evidence.ts";
import { EvidenceLedger } from "./ledger.ts";
import type { DeliveredLine } from "./ledger.ts";
import { resolveAgentLimits } from "./limits.ts";
import type { AgentLimits } from "./limits.ts";
import type {
  ModelClient,
  ModelMessage,
  ToolResultBlock,
  ToolUseBlock,
  UserContentBlock,
} from "./model.ts";
import { buildSystemPrompt, FINAL_STEP_NOTE, USE_ANSWER_TOOL_NOTE } from "./prompt.ts";
import type { ToolHost, ToolOutcome } from "./tool-host.ts";

/** O que o harness fez com cada chamada de ferramenta pedida pelo modelo. */
export type CallStatus =
  /** Executada, e o resultado foi entregue ao modelo. */
  | "executed"
  /** Executada, e a ferramenta devolveu erro. */
  | "failed"
  /** Não executada: passava do limite de chamadas por rodada. */
  | "skipped_parallel_limit"
  /** Executada, mas o resultado não coube no limite de caracteres da rodada. */
  | "omitted_round_chars"
  /** Resposta final aceita. */
  | "answer"
  /** Resposta final com formato inválido, devolvida ao modelo para correção. */
  | "invalid_answer"
  /** Não executada: veio na mesma rodada que a resposta final. */
  | "skipped_with_answer";

export interface CallRecord {
  readonly name: string;
  readonly input: unknown;
  readonly status: CallStatus;
  /** Caracteres do resultado entregues ao modelo. */
  readonly chars: number;
}

export interface StepRecord {
  /** Número da rodada do modelo, a partir de 1. Zero é a recuperação fixa da linha de base. */
  readonly step: number;
  readonly calls: readonly CallRecord[];
  readonly inputTokens: number;
  readonly outputTokens: number;
}

export interface AgentRun {
  readonly outcome: AgentOutcome;
  readonly steps: readonly StepRecord[];
  readonly limits: AgentLimits;
  readonly usage: { readonly inputTokens: number; readonly outputTokens: number };
  /** Como a pergunta foi respondida: pelo agente, ou pela linha de base de chamada única. */
  readonly strategy: "agent" | "rag";
  /** Livro de evidências: os intervalos de linhas realmente entregues ao modelo. */
  readonly delivered: readonly EvidenceRange[];
  /** As mesmas linhas, com o texto que o modelo recebeu. É o que a página exibe como evidência. */
  readonly deliveredText: readonly DeliveredLine[];
}

export interface AgentOptions {
  readonly question: string;
  readonly model: ModelClient;
  readonly tools: ToolHost;
  readonly limits?: Partial<AgentLimits> | undefined;
  /** Chamada ao fim de cada rodada, para quem quer mostrar as etapas enquanto acontecem. */
  readonly onStep?: ((step: StepRecord) => void) | undefined;
}

type UserContent = UserContentBlock[];

/**
 * Laço do agente. A cada rodada o modelo decide o que consultar; o harness
 * executa as chamadas dentro dos limites, devolve os resultados e registra o
 * que foi mostrado. A conversa termina quando o modelo entrega a resposta
 * final, que tem as citações conferidas, ou quando as rodadas acabam.
 */
export async function runAgent(options: AgentOptions): Promise<AgentRun> {
  const limits = resolveAgentLimits(options.limits);
  const system = buildSystemPrompt(limits);
  const tools = [...(await options.tools.listTools()), answerTool];

  const ledger = new EvidenceLedger();
  const steps: StepRecord[] = [];
  const usage = { inputTokens: 0, outputTokens: 0 };
  const finish = (outcome: AgentOutcome): AgentRun => ({
    outcome,
    steps,
    limits,
    usage,
    strategy: "agent",
    delivered: ledger.ranges(),
    deliveredText: ledger.texts(),
  });

  // A conversa só cresce: nada do que já foi enviado ao modelo é alterado ou removido.
  const messages: ModelMessage[] = [
    {
      role: "user",
      content: limits.maxSteps === 1 ? `${options.question}\n\n${FINAL_STEP_NOTE}` : options.question,
    },
  ];
  let endedWithoutToolCall = false;

  for (let step = 1; step <= limits.maxSteps; step += 1) {
    const turn = await options.model.createTurn({ system, tools, messages });
    usage.inputTokens += turn.usage.input_tokens;
    usage.outputTokens += turn.usage.output_tokens;
    const record = (calls: readonly CallRecord[]): void => {
      const finished: StepRecord = {
        step,
        calls,
        inputTokens: turn.usage.input_tokens,
        outputTokens: turn.usage.output_tokens,
      };
      steps.push(finished);
      options.onStep?.(finished);
    };
    /** Acrescenta o aviso de última rodada quando a próxima rodada for a última. */
    const forNextStep = (content: UserContent): UserContent =>
      step + 1 === limits.maxSteps ? [...content, { type: "text", text: FINAL_STEP_NOTE }] : content;

    // Em recusa ou resposta cortada, as chamadas da rodada podem estar incompletas: nada é executado.
    if (turn.stop_reason === "refusal") {
      record([]);
      return finish(abstention("refusal", "O modelo se recusou a responder a esta pergunta."));
    }
    if (turn.stop_reason === "max_tokens") {
      record([]);
      return finish(abstention("truncated", "A resposta do modelo foi cortada por tamanho antes de terminar."));
    }

    messages.push({ role: "assistant", content: turn.content });
    const calls = turn.content.filter((block): block is ToolUseBlock => block.type === "tool_use");
    endedWithoutToolCall = calls.length === 0;

    // 1. Texto solto, sem chamada de ferramenta: não é aceito como resposta.
    if (calls.length === 0) {
      record([]);
      messages.push({ role: "user", content: forNextStep([{ type: "text", text: USE_ANSWER_TOOL_NOTE }]) });
      continue;
    }

    // 2. Resposta final.
    const answerCall = calls.find((call) => call.name === ANSWER_TOOL_NAME);
    if (answerCall !== undefined) {
      const parsed = AnswerInputSchema.safeParse(answerCall.input);
      if (parsed.success) {
        record(
          calls.map((call) => callRecord(call, call === answerCall ? "answer" : "skipped_with_answer", 0)),
        );
        // Depois da resposta: validação no disco e conferência contra o livro de evidências.
        return finish(await verifyAnswer(parsed.data, ledger, (path) => options.tools.checkFile(path)));
      }

      // Formato inválido: o modelo recebe o erro e pode corrigir, se ainda houver rodadas.
      const problems = parsed.error.issues
        .map((issue) => `${issue.path.join(".") || "(raiz)"}: ${issue.message}`)
        .join("; ");
      record(
        calls.map((call) =>
          callRecord(call, call === answerCall ? "invalid_answer" : "skipped_with_answer", 0),
        ),
      );
      messages.push({
        role: "user",
        content: forNextStep(
          calls.map((call) =>
            errorResult(
              call,
              call === answerCall
                ? `Entrada inválida para ${ANSWER_TOOL_NAME}: ${problems}`
                : `Não executada: veio na mesma rodada que ${ANSWER_TOOL_NAME}.`,
            ),
          ),
        ),
      });
      continue;
    }

    // 3. Consultas ao repositório. Só as primeiras, até o limite, são executadas, em paralelo.
    const outcomes = await Promise.all(
      calls.slice(0, limits.maxParallelCalls).map((call) => callSafely(options.tools, call)),
    );

    const results: ToolResultBlock[] = [];
    const records: CallRecord[] = [];
    let remainingChars = limits.maxCharsPerRound;

    for (const [position, call] of calls.entries()) {
      const outcome = outcomes[position];
      if (outcome === undefined) {
        results.push(
          errorResult(
            call,
            `Não executada: o limite é de ${limits.maxParallelCalls} chamadas por rodada. ` +
              "Repita-a na próxima rodada se ainda precisar.",
          ),
        );
        records.push(callRecord(call, "skipped_parallel_limit", 0));
        continue;
      }

      // Um resultado entra inteiro ou não entra. Assim o livro de evidências
      // nunca inclui linhas que o modelo não chegou a receber.
      if (outcome.text.length > remainingChars) {
        results.push(
          errorResult(
            call,
            `Resultado omitido: ele tem ${outcome.text.length} caracteres e restavam ${remainingChars} ` +
              `do limite de ${limits.maxCharsPerRound} por rodada. Peça menos conteúdo.`,
          ),
        );
        records.push(callRecord(call, "omitted_round_chars", 0));
        continue;
      }

      remainingChars -= outcome.text.length;
      for (const range of outcome.evidence) ledger.add(range);
      for (const shown of outcome.lines ?? []) ledger.addText(shown);
      results.push({
        type: "tool_result",
        tool_use_id: call.id,
        content: outcome.text,
        ...(outcome.isError && { is_error: true }),
      });
      records.push(callRecord(call, outcome.isError ? "failed" : "executed", outcome.text.length));
    }

    record(records);
    // Todos os resultados da rodada voltam em uma única mensagem.
    messages.push({ role: "user", content: forNextStep(results) });
  }

  return finish(
    endedWithoutToolCall
      ? abstention("no_structured_answer", `O modelo não entregou a resposta pela ferramenta ${ANSWER_TOOL_NAME}.`)
      : abstention(
          "step_limit",
          `O limite de ${limits.maxSteps} rodadas foi atingido antes de o modelo entregar a resposta.`,
        ),
  );
}

/** Uma falha ao chamar a ferramenta vira um resultado de erro, e o laço continua. */
async function callSafely(tools: ToolHost, call: ToolUseBlock): Promise<ToolOutcome> {
  try {
    return await tools.callTool(call.name, call.input);
  } catch (error) {
    return {
      text: `A ferramenta ${call.name} falhou: ${error instanceof Error ? error.message : String(error)}`,
      isError: true,
      evidence: [],
    };
  }
}

function errorResult(call: ToolUseBlock, message: string): ToolResultBlock {
  return { type: "tool_result", tool_use_id: call.id, content: message, is_error: true };
}

function callRecord(call: ToolUseBlock, status: CallStatus, chars: number): CallRecord {
  return { name: call.name, input: call.input, status, chars };
}

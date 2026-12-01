import { abstention, ANSWER_TOOL_NAME, AnswerInputSchema, answerTool, verifyAnswer } from "./answer.ts";
import type { AgentOutcome } from "./answer.ts";
import { EvidenceLedger } from "./ledger.ts";
import { resolveAgentLimits } from "./limits.ts";
import type { AgentLimits } from "./limits.ts";
import type { AgentRun, CallRecord, StepRecord } from "./loop.ts";
import type { ModelClient, ToolUseBlock } from "./model.ts";
import { buildBaselinePrompt } from "./prompt.ts";
import type { ToolHost, ToolOutcome } from "./tool-host.ts";

/** Quantos trechos a busca devolve para montar o contexto. */
export const DEFAULT_BASELINE_CHUNKS = 6;
/** Tamanho máximo da consulta enviada à busca. A pergunta inteira vai ao modelo de qualquer forma. */
const MAX_QUERY_CHARS = 300;
/** Número da etapa de recuperação, que acontece antes da única rodada do modelo. */
export const RETRIEVAL_STEP = 0;

export interface BaselineOptions {
  readonly question: string;
  readonly model: ModelClient;
  readonly tools: ToolHost;
  readonly limits?: Partial<AgentLimits> | undefined;
  readonly chunks?: number | undefined;
  readonly onStep?: ((step: StepRecord) => void) | undefined;
}

/**
 * Linha de base: RAG clássico, de chamada única.
 *
 * O harness faz uma busca com a própria pergunta, lê os trechos encontrados e
 * entrega tudo ao modelo de uma vez. O modelo não decide nenhuma consulta: só
 * responde, com a mesma ferramenta de resposta e a mesma conferência de
 * citações usadas pelo agente. Serve de comparação para o agente.
 */
export async function runBaseline(options: BaselineOptions): Promise<AgentRun> {
  const limits = { ...resolveAgentLimits(options.limits), maxSteps: 1 };
  const ledger = new EvidenceLedger();
  const steps: StepRecord[] = [];
  const usage = { inputTokens: 0, outputTokens: 0 };

  const record = (step: StepRecord): void => {
    steps.push(step);
    options.onStep?.(step);
  };
  const finish = (outcome: AgentOutcome): AgentRun => ({
    outcome,
    steps,
    limits,
    usage,
    strategy: "rag",
    delivered: ledger.ranges(),
    deliveredText: ledger.texts(),
  });

  // 1. Recuperação fixa, feita pelo harness e não pelo modelo.
  const retrieval: CallRecord[] = [];
  const excerpts: string[] = [];
  let remainingChars = limits.maxCharsPerRound;

  const searchInput = {
    query: options.question.slice(0, MAX_QUERY_CHARS),
    limit: options.chunks ?? DEFAULT_BASELINE_CHUNKS,
  };
  const search = await callSafely(options.tools, "search", searchInput);
  retrieval.push({ name: "search", input: searchInput, status: search.isError ? "failed" : "executed", chars: 0 });

  for (const hit of search.hits ?? []) {
    const readInput = { path: hit.path, start_line: hit.startLine, end_line: hit.endLine };
    const read = await callSafely(options.tools, "read", readInput);
    if (read.isError) {
      retrieval.push({ name: "read", input: readInput, status: "failed", chars: 0 });
      continue;
    }
    // Mesma regra do agente: um trecho entra inteiro no contexto ou não entra,
    // e só o que entra é registrado no livro de evidências.
    if (read.text.length > remainingChars) {
      retrieval.push({ name: "read", input: readInput, status: "omitted_round_chars", chars: 0 });
      continue;
    }
    remainingChars -= read.text.length;
    for (const range of read.evidence) ledger.add(range);
    for (const shown of read.lines ?? []) ledger.addText(shown);
    excerpts.push(read.text);
    retrieval.push({ name: "read", input: readInput, status: "executed", chars: read.text.length });
  }
  record({ step: RETRIEVAL_STEP, calls: retrieval, inputTokens: 0, outputTokens: 0 });

  // 2. Uma única chamada ao modelo, que só pode responder.
  const context =
    excerpts.length > 0 ? excerpts.join("\n\n") : "A busca não encontrou nenhum trecho para esta pergunta.";
  const turn = await options.model.createTurn({
    system: buildBaselinePrompt(),
    tools: [answerTool],
    messages: [
      {
        role: "user",
        // A pergunta e os trechos vão em blocos separados: o primeiro bloco é sempre a pergunta.
        content: [
          { type: "text", text: options.question },
          { type: "text", text: `${CONTEXT_HEADING}\n\n${context}` },
        ],
      },
    ],
  });
  usage.inputTokens += turn.usage.input_tokens;
  usage.outputTokens += turn.usage.output_tokens;

  const answerCall = turn.content.find(
    (block): block is ToolUseBlock => block.type === "tool_use" && block.name === ANSWER_TOOL_NAME,
  );
  const answerStep = (status: CallRecord["status"]): StepRecord => ({
    step: 1,
    calls: answerCall === undefined ? [] : [{ name: answerCall.name, input: answerCall.input, status, chars: 0 }],
    inputTokens: turn.usage.input_tokens,
    outputTokens: turn.usage.output_tokens,
  });

  if (turn.stop_reason === "refusal") {
    record({ ...answerStep("answer"), calls: [] });
    return finish(abstention("refusal", "O modelo se recusou a responder a esta pergunta."));
  }
  if (turn.stop_reason === "max_tokens") {
    record({ ...answerStep("answer"), calls: [] });
    return finish(abstention("truncated", "A resposta do modelo foi cortada por tamanho antes de terminar."));
  }
  if (answerCall === undefined) {
    record(answerStep("answer"));
    return finish(
      abstention("no_structured_answer", `O modelo não entregou a resposta pela ferramenta ${ANSWER_TOOL_NAME}.`),
    );
  }

  const parsed = AnswerInputSchema.safeParse(answerCall.input);
  if (!parsed.success) {
    // Com uma chamada só, não há rodada seguinte para o modelo corrigir o formato.
    record(answerStep("invalid_answer"));
    return finish(abstention("no_structured_answer", "A resposta do modelo veio em formato inválido."));
  }

  record(answerStep("answer"));
  return finish(await verifyAnswer(parsed.data, ledger, (path) => options.tools.checkFile(path)));
}

/** Título do bloco de contexto entregue ao modelo. */
export const CONTEXT_HEADING = "Trechos recuperados do repositório:";

async function callSafely(tools: ToolHost, name: string, input: unknown): Promise<ToolOutcome> {
  try {
    return await tools.callTool(name, input);
  } catch (error) {
    return {
      text: `A ferramenta ${name} falhou: ${error instanceof Error ? error.message : String(error)}`,
      isError: true,
      evidence: [],
    };
  }
}

import { runBaseline } from "./baseline.ts";
import { runAgent } from "./loop.ts";
import type { AgentOptions, AgentRun } from "./loop.ts";

/** "agent": o modelo decide as consultas. "rag": linha de base, com recuperação fixa e uma chamada. */
export type Strategy = "agent" | "rag";

export const STRATEGIES: readonly Strategy[] = ["agent", "rag"];

export const STRATEGY_LABELS: Readonly<Record<Strategy, string>> = {
  agent: "agente",
  rag: "RAG de chamada única (linha de base)",
};

export function isStrategy(value: unknown): value is Strategy {
  return value === "agent" || value === "rag";
}

/** Responde a uma pergunta pela estratégia escolhida. As duas devolvem o mesmo tipo de resultado. */
export function answerQuestion(strategy: Strategy, options: AgentOptions): Promise<AgentRun> {
  return strategy === "rag" ? runBaseline(options) : runAgent(options);
}

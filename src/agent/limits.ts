export interface AgentLimits {
  /** Rodadas do modelo por pergunta, contando a da resposta final. */
  readonly maxSteps: number;
  /** Chamadas de ferramenta executadas em uma rodada. As excedentes não são executadas. */
  readonly maxParallelCalls: number;
  /** Soma, em caracteres, dos resultados de ferramenta entregues em uma rodada. */
  readonly maxCharsPerRound: number;
}

export const DEFAULT_AGENT_LIMITS: AgentLimits = {
  maxSteps: 8,
  maxParallelCalls: 4,
  maxCharsPerRound: 24_000,
};

export function resolveAgentLimits(overrides: Partial<AgentLimits> = {}): AgentLimits {
  const limits = { ...DEFAULT_AGENT_LIMITS, ...overrides };
  for (const [name, value] of Object.entries(limits)) {
    if (!Number.isInteger(value) || value < 1) {
      throw new RangeError(`Limite inválido: ${name} deve ser um inteiro positivo.`);
    }
  }
  return limits;
}

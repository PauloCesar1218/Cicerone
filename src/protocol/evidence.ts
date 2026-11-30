import { z } from "zod";

/**
 * Linhas de um arquivo que uma ferramenta realmente mostrou.
 *
 * É o contrato entre o servidor MCP e o agente: o servidor informa o que
 * mostrou, e o agente usa isso para conferir as citações da resposta final.
 */
export const EvidenceRangeSchema = z.object({
  path: z.string(),
  startLine: z.number().int().min(1),
  endLine: z.number().int().min(1),
});

export type EvidenceRange = z.infer<typeof EvidenceRangeSchema>;

/** Forma do `structuredContent` devolvido por todas as ferramentas do servidor. */
export const toolStructuredContentShape = {
  evidence: z.array(EvidenceRangeSchema),
};

export const ToolStructuredContentSchema = z.object(toolStructuredContentShape);

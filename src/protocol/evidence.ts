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

/**
 * O texto de uma linha de arquivo exatamente como a ferramenta a mostrou:
 * depois da máscara de tokens e dos cortes de linha longa. É o que permite
 * exibir a evidência que o modelo recebeu, sem reler o arquivo depois.
 */
export const ShownLineSchema = z.object({
  path: z.string(),
  line: z.number().int().min(1),
  text: z.string(),
});

export type ShownLine = z.infer<typeof ShownLineSchema>;

/** Um trecho devolvido pela busca: onde ele fica e a sua pontuação. */
export const SearchHitSchema = z.object({
  path: z.string(),
  startLine: z.number().int().min(1),
  endLine: z.number().int().min(1),
  score: z.number(),
});

export type SearchHit = z.infer<typeof SearchHitSchema>;

/** Forma do `structuredContent` devolvido pelas ferramentas de leitura do servidor. */
export const toolStructuredContentShape = {
  evidence: z.array(EvidenceRangeSchema),
  /** O texto de cada linha que está em `evidence`, como foi mostrado. */
  lines: z.array(ShownLineSchema),
};

/** A busca informa também os trechos encontrados, para quem monta o contexto sem o modelo. */
export const searchStructuredContentShape = {
  ...toolStructuredContentShape,
  hits: z.array(SearchHitSchema),
};

/** O que o agente lê de qualquer resultado: a evidência e, quando houver, os trechos da busca. */
export const ToolStructuredContentSchema = z.object({
  evidence: z.array(EvidenceRangeSchema),
  lines: z.array(ShownLineSchema).optional(),
  hits: z.array(SearchHitSchema).optional(),
});

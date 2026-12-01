import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { z } from "zod";

import { EvidenceRangeSchema } from "../protocol/evidence.ts";

// O gabarito é um arquivo do próprio Cicerone, e não do repositório analisado:
// por isso é lido aqui, e não pelo Workspace.

/** Gabarito que acompanha o projeto, sobre o repositório de exemplo. */
export const DEFAULT_GABARITO = fileURLToPath(new URL("../../eval/gabarito.json", import.meta.url));

const AnswerableSchema = z.object({
  id: z.string().min(1),
  kind: z.literal("answerable"),
  question: z.string().min(1),
  /** Linhas em que a resposta está. Citar qualquer um dos intervalos conta. */
  evidence: z.array(EvidenceRangeSchema).min(1),
  /** Uma resposta correta contém pelo menos um destes textos. */
  answerContainsAny: z.array(z.string().min(1)).min(1),
});

const TrapSchema = z.object({
  id: z.string().min(1),
  kind: z.literal("trap"),
  question: z.string().min(1),
  /** "high": a pergunta usa palavras do repositório, e a busca devolve trechos parecidos. */
  lexicalOverlap: z.enum(["low", "high"]),
  /** Por que o repositório não responde a esta pergunta. */
  why: z.string().min(1),
});

const GabaritoSchema = z.object({
  description: z.string(),
  /** Pasta do repositório de exemplo, relativa ao arquivo do gabarito. */
  corpus: z.string().min(1),
  questions: z.array(z.discriminatedUnion("kind", [AnswerableSchema, TrapSchema])).min(1),
});

export type AnswerableQuestion = z.infer<typeof AnswerableSchema>;
export type TrapQuestion = z.infer<typeof TrapSchema>;
export type EvalQuestion = AnswerableQuestion | TrapQuestion;

export interface Gabarito {
  readonly file: string;
  /** Caminho absoluto do repositório de exemplo. */
  readonly corpusRoot: string;
  readonly questions: readonly EvalQuestion[];
}

export async function loadGabarito(file: string = DEFAULT_GABARITO): Promise<Gabarito> {
  let raw: string;
  try {
    raw = await readFile(file, "utf8");
  } catch (error) {
    throw new Error(`Não foi possível ler o gabarito: ${file}`, { cause: error });
  }

  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (error) {
    throw new Error(`O gabarito não é um JSON válido: ${file}`, { cause: error });
  }
  const parsed = GabaritoSchema.safeParse(json);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "(raiz)"}: ${issue.message}`)
      .join("; ");
    throw new Error(`O gabarito tem formato inválido: ${problems}`);
  }

  const ids = parsed.data.questions.map((question) => question.id);
  const repeated = ids.find((id, position) => ids.indexOf(id) !== position);
  if (repeated !== undefined) throw new Error(`O gabarito repete o identificador "${repeated}".`);

  return {
    file,
    corpusRoot: path.resolve(path.dirname(file), parsed.data.corpus),
    questions: parsed.data.questions,
  };
}

import { readFile } from "node:fs/promises";

import { decodeText, splitLines } from "../index/text.ts";
import type { FileCheck } from "../protocol/file-check.ts";
import { resolveAllowedFile } from "./context.ts";
import type { ToolContext } from "./context.ts";

/**
 * Diz se um arquivo pode ser lido pelas ferramentas e quantas linhas ele tem
 * agora, no disco. Vale a mesma regra da leitura: um arquivo que a ferramenta
 * de leitura recusaria é dado como indisponível, sem dizer por quê.
 */
export async function fileCheck(context: ToolContext, requested: string): Promise<FileCheck> {
  const unavailable: FileCheck = { available: false, path: requested, lineCount: 0 };

  const file = await resolveAllowedFile(context, requested);
  if (file === undefined) return unavailable;

  const bytes = await readFile(file.absolutePath).catch(() => undefined);
  if (bytes === undefined || bytes.length > context.settings.maxFileBytes) return unavailable;

  const text = decodeText(bytes);
  if (text === undefined) return unavailable;

  return { available: true, path: file.relativePath, lineCount: splitLines(text).length };
}

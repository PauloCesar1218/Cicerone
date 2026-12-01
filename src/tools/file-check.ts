import type { FileCheck } from "../protocol/file-check.ts";
import { splitLines } from "../workspace/text-file.ts";
import type { ToolContext } from "./context.ts";

/**
 * Diz se um arquivo pode ser lido pelas ferramentas e quantas linhas ele tem
 * agora, no disco. Vale a mesma regra da leitura: um arquivo que a ferramenta
 * de leitura recusaria é dado como indisponível, sem dizer por quê.
 */
export async function fileCheck(context: ToolContext, requested: string): Promise<FileCheck> {
  const found = await context.workspace.read(requested, context.settings.maxFileBytes);
  if (typeof found === "string") return { available: false, path: requested, lineCount: 0 };
  return { available: true, path: found.path, lineCount: splitLines(found.file.text).length };
}

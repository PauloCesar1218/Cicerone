import { readFile } from "node:fs/promises";

import { decodeText, splitLines } from "../index/text.ts";
import { resolveAllowedFile } from "./context.ts";
import type { ToolContext } from "./context.ts";
import { clipLine, OutputBuilder, toolError, unavailablePath } from "./output.ts";
import type { ToolOutput } from "./output.ts";

/** Quantidade máxima de linhas devolvidas por chamada. */
export const MAX_READ_LINES = 200;

export interface ReadInput {
  readonly path: string;
  readonly start_line?: number | undefined;
  readonly end_line?: number | undefined;
}

/** Devolve um intervalo de linhas de um arquivo, cada uma precedida pelo seu número. */
export async function readTool(context: ToolContext, input: ReadInput): Promise<ToolOutput> {
  const file = await resolveAllowedFile(context, input.path);
  if (file === undefined) return unavailablePath(input.path);

  const bytes = await readFile(file.absolutePath).catch(() => undefined);
  if (bytes === undefined) return unavailablePath(input.path);
  if (bytes.length > context.settings.maxFileBytes) {
    return toolError(
      `O arquivo ${file.relativePath} tem ${bytes.length} bytes e passa do limite de ${context.settings.maxFileBytes}.`,
    );
  }
  const text = decodeText(bytes);
  if (text === undefined) {
    return toolError(`O arquivo ${file.relativePath} não é um arquivo de texto UTF-8.`);
  }

  const lines = splitLines(text);
  const start = input.start_line ?? 1;
  if (lines.length === 0) return toolError(`O arquivo ${file.relativePath} está vazio.`);
  if (start > lines.length) {
    return toolError(`O arquivo ${file.relativePath} tem ${lines.length} linha(s); a linha ${start} não existe.`);
  }
  const requestedEnd = Math.min(input.end_line ?? lines.length, lines.length);
  if (requestedEnd < start) {
    return toolError("end_line não pode ser menor que start_line.");
  }
  const end = Math.min(requestedEnd, start + MAX_READ_LINES - 1);

  const output = new OutputBuilder();
  let shownEnd = start - 1;
  for (let line = start; line <= end; line += 1) {
    const added = output.add(`${line} | ${clipLine(lines[line - 1] ?? "")}`, {
      path: file.relativePath,
      line,
    });
    if (!added) break;
    shownEnd = line;
  }

  const header = `${file.relativePath}, linhas ${start}-${shownEnd} de ${lines.length}`;
  const body = output.build(
    shownEnd < requestedEnd
      ? `Mostradas as linhas ${start}-${shownEnd}. Para continuar, peça start_line=${shownEnd + 1}.`
      : undefined,
  );
  return { ...body, text: `${header}\n${body.text}` };
}

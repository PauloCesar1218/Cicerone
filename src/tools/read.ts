import { splitLines } from "../workspace/text-file.ts";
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
  // O Workspace rejeita o que está fora da raiz, credenciais e arquivos ignorados,
  // e devolve o texto já com os tokens conhecidos mascarados.
  const found = await context.workspace.read(input.path, context.settings.maxFileBytes);
  if (found === "unavailable" || found === "unreadable") return unavailablePath(input.path);
  if (found === "too_large") {
    return toolError(`O arquivo passa do limite de ${context.settings.maxFileBytes} bytes.`);
  }
  if (found === "not_text") return toolError("O arquivo não é um arquivo de texto UTF-8.");

  const file = { relativePath: found.path };
  const lines = splitLines(found.file.text);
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
    const shown = clipLine(lines[line - 1] ?? "");
    const added = output.add(`${line} | ${shown}`, { path: file.relativePath, line, text: shown });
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

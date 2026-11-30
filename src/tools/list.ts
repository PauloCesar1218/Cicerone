import { listRepoFiles } from "../repo/files.ts";
import { filesUnder, normalizeDirectory } from "./context.ts";
import type { ToolContext } from "./context.ts";
import { OutputBuilder, unavailablePath } from "./output.ts";
import type { ToolOutput } from "./output.ts";

export interface ListInput {
  readonly directory?: string | undefined;
}

/**
 * Lista o conteúdo direto de uma pasta: subpastas, com a quantidade de arquivos
 * abaixo delas, e arquivos. Só mostra o que as outras ferramentas podem ler.
 */
export async function listTool(context: ToolContext, input: ListInput): Promise<ToolOutput> {
  const directory = normalizeDirectory(input.directory);
  if (directory === undefined) return unavailablePath(input.directory ?? ".");

  const listing = await listRepoFiles(context.root);
  const prefix = directory === "" ? "" : `${directory}/`;
  const inside = filesUnder(listing.files, directory).filter((file) => file.startsWith(prefix));
  if (inside.length === 0) return unavailablePath(input.directory ?? ".");

  const directories = new Map<string, number>();
  const files: string[] = [];
  for (const file of inside) {
    const rest = file.slice(prefix.length);
    const separator = rest.indexOf("/");
    if (separator === -1) {
      files.push(rest);
    } else {
      const name = rest.slice(0, separator);
      directories.set(name, (directories.get(name) ?? 0) + 1);
    }
  }

  const output = new OutputBuilder();
  output.add(
    `Conteúdo de ${directory === "" ? "." : directory}: ${directories.size} pasta(s) e ${files.length} arquivo(s).`,
  );
  for (const [name, count] of [...directories].sort(([a], [b]) => a.localeCompare(b))) {
    output.add(`${prefix}${name}/  (${count} arquivo(s))`);
  }
  for (const name of files.sort()) {
    output.add(`${prefix}${name}`);
  }

  return output.build(
    output.full ? "A lista foi cortada por tamanho. Liste uma subpasta para ver o restante." : undefined,
  );
}

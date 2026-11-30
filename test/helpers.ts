import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";

/** Cria um diretório temporário que é apagado quando o teste termina. */
export async function makeTempDir(t: TestContext): Promise<string> {
  const directory = await realpath(await mkdtemp(path.join(os.tmpdir(), "entende-repo-")));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

/** Grava arquivos a partir de um mapa de caminho relativo para conteúdo. */
export async function writeTree(
  base: string,
  tree: Readonly<Record<string, string | Uint8Array>>,
): Promise<void> {
  for (const [relativePath, content] of Object.entries(tree)) {
    const target = path.join(base, relativePath);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
}

/** Retrato de uma pasta: caminho de cada entrada e, para arquivos, o hash do conteúdo. */
export async function snapshot(base: string): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  const entries = await readdir(base, { recursive: true, withFileTypes: true });
  for (const entry of entries) {
    const absolute = path.join(entry.parentPath, entry.name);
    const relative = path.relative(base, absolute);
    result[relative] = entry.isFile()
      ? createHash("sha256").update(await readFile(absolute)).digest("hex")
      : "(não é arquivo)";
  }
  return result;
}

/** Texto com `count` linhas numeradas; `special` troca o conteúdo de linhas específicas. */
export function numberedLines(count: number, special: Readonly<Record<number, string>> = {}): string {
  const lines: string[] = [];
  for (let line = 1; line <= count; line += 1) {
    lines.push(special[line] ?? `// linha ${line}`);
  }
  return `${lines.join("\n")}\n`;
}

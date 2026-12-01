import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

// Regras de arquitetura conferidas por teste: se alguém passar a ler arquivos
// fora do Workspace, este teste falha e obriga a decisão a ser explícita.

const SRC = path.resolve(fileURLToPath(new URL("../src", import.meta.url)));

/** Arquivos de código e, para cada um, os módulos do Node que ele importa. */
async function nodeImports(): Promise<Map<string, Set<string>>> {
  const imports = new Map<string, Set<string>>();
  const entries = await readdir(SRC, { recursive: true, withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".ts")) continue;
    const absolute = path.join(entry.parentPath, entry.name);
    const source = await readFile(absolute, "utf8");
    const modules = [...source.matchAll(/from "(node:[a-z_/]+)"/g)].map((match) => match[1] ?? "");
    imports.set(path.relative(SRC, absolute).split(path.sep).join("/"), new Set(modules));
  }
  return imports;
}

function filesImporting(imports: Map<string, Set<string>>, ...modules: string[]): string[] {
  return [...imports]
    .filter(([, used]) => modules.some((module) => used.has(module)))
    .map(([file]) => file)
    .sort();
}

describe("arquitetura: acesso a arquivos", () => {
  test("só o Workspace lê os arquivos do repositório analisado", async () => {
    const imports = await nodeImports();

    assert.deepEqual(filesImporting(imports, "node:fs", "node:fs/promises"), [
      // Lê o arquivo .env do próprio Cicerone, e não do repositório analisado.
      "cli/run.ts",
      // Lê o gabarito de avaliação, que é um arquivo do Cicerone ou indicado por quem roda a avaliação.
      "eval/gabarito.ts",
      // Lê e grava o cache do índice, que fica fora do repositório analisado.
      "index/cache.ts",
      // O Workspace e as suas partes: os únicos que tocam no repositório analisado.
      "workspace/confinement.ts",
      "workspace/files.ts",
      "workspace/text-file.ts",
    ]);
  });

  test("só a listagem do Workspace executa outro programa, e só o grep cria threads", async () => {
    const imports = await nodeImports();

    assert.deepEqual(filesImporting(imports, "node:child_process"), ["workspace/files.ts"]);
    assert.deepEqual(filesImporting(imports, "node:worker_threads"), ["tools/grep-worker.ts", "tools/grep.ts"]);
  });

  test("a avaliação lexical e o modelo offline não alcançam o modelo de linguagem", async () => {
    const importsOf = async (relative: string): Promise<string[]> => {
      const source = await readFile(path.join(SRC, relative), "utf8");
      return [...source.matchAll(/from "([^"]+)"/g)].map((match) => match[1] ?? "").sort();
    };

    // Avaliação lexical: só índice, busca e Workspace. Nada do agente.
    assert.deepEqual(await importsOf("eval/lexical.ts"), [
      "../index/indexer.ts",
      "../index/search.ts",
      "../protocol/evidence.ts",
      "../workspace/workspace.ts",
      "./gabarito.ts",
    ]);
    // Modelo offline: regras em memória. Sem rede, sem arquivos e sem o SDK;
    // de model.ts vêm apenas tipos.
    assert.deepEqual(await importsOf("agent/offline-model.ts"), [
      "../index/tokenize.ts",
      "./answer.ts",
      "./answer.ts",
      "./model.ts",
    ]);
  });

  test("index e search não importam o SDK do modelo", async () => {
    const offenders: string[] = [];
    const entries = await readdir(SRC, { recursive: true, withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".ts")) continue;
      const absolute = path.join(entry.parentPath, entry.name);
      const relative = path.relative(SRC, absolute).split(path.sep).join("/");
      const source = await readFile(absolute, "utf8");
      // O SDK só pode ser carregado de verdade no adaptador do modelo.
      if (/^import (?!type )[^;]*from "@anthropic-ai\/sdk"/m.test(source) && relative !== "agent/anthropic.ts") {
        offenders.push(relative);
      }
    }
    assert.deepEqual(offenders, []);
  });
});

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, open, rename, symlink } from "node:fs/promises";
import path from "node:path";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";
import { promisify } from "node:util";

import { Worker } from "node:worker_threads";

import type { GrepJob, GrepResult } from "../src/tools/grep-worker.ts";
import { isOpenedInsideRoot, isOpenedInsideRootSync, readTextFile, readTextFileSync } from "../src/workspace/text-file.ts";
import type { ReadFailure, TextFile } from "../src/workspace/text-file.ts";
import { Workspace } from "../src/workspace/workspace.ts";
import { makeTempDir, writeTree } from "./helpers.ts";

const execFileAsync = promisify(execFile);
const MAX_BYTES = 1000;

// A leitura de um arquivo do repositório não pode ter brecha entre conferir e
// abrir: o arquivo é aberto primeiro, e o que foi aberto precisa ser o arquivo
// que está dentro da raiz. Cada teste roda nas duas versões da leitura: a com
// esperas, usada pelo Workspace, e a sem esperas, usada pela thread do grep.

/**
 * base/
 *   fora/segredo.txt              (fora do repositório)
 *   fora/grande.txt               (fora, maior que o limite)
 *   repo/src/app.ts
 *   repo/src/outro.ts
 *   repo/grande.txt               (dentro, maior que o limite)
 */
async function setup(t: TestContext): Promise<{ base: string; repo: string; outside: string }> {
  const base = await makeTempDir(t);
  await writeTree(base, {
    "fora/segredo.txt": "conteúdo de fora\n",
    "fora/grande.txt": "x".repeat(MAX_BYTES + 1),
    "repo/src/app.ts": "export const app = 1;\n",
    "repo/src/outro.ts": "export const outro = 2;\n",
    "repo/grande.txt": "x".repeat(MAX_BYTES + 1),
  });
  return { base, repo: path.join(base, "repo"), outside: path.join(base, "fora") };
}

type Reader = (root: string, absolutePath: string, maxBytes: number) => Promise<TextFile | ReadFailure>;
const READERS: readonly (readonly [string, Reader])[] = [
  ["com esperas", readTextFile],
  ["sem esperas", async (root, absolutePath, maxBytes) => readTextFileSync(root, absolutePath, maxBytes)],
];

function textOf(result: TextFile | ReadFailure): string {
  return typeof result === "string" ? result : result.text;
}

for (const [name, read] of READERS) {
  describe(`leitura de arquivo (${name})`, () => {
    test("lê um arquivo comum dentro da raiz", async (t) => {
      const { repo } = await setup(t);
      assert.equal(textOf(await read(repo, path.join(repo, "src", "app.ts"), MAX_BYTES)), "export const app = 1;\n");
    });

    test("não segue link simbólico no último nome, nem para dentro da raiz", async (t) => {
      const { repo } = await setup(t);
      await symlink(path.join("src", "app.ts"), path.join(repo, "atalho.ts"));
      assert.equal(await read(repo, path.join(repo, "atalho.ts"), MAX_BYTES), "unreadable");
    });

    test("recusa um caminho que passa por uma pasta trocada por link para fora", async (t) => {
      const { repo, outside } = await setup(t);
      // A pasta src vira um link para fora, com um arquivo de mesmo nome lá.
      await rename(path.join(repo, "src"), path.join(repo, "src-antiga"));
      await writeTree(outside, { "app.ts": "segredo de fora\n" });
      await symlink(outside, path.join(repo, "src"));

      assert.equal(await read(repo, path.join(repo, "src", "app.ts"), MAX_BYTES), "unreadable");
    });

    test("recusa um caminho fora da raiz, mesmo sem nenhum link", async (t) => {
      const { repo, outside } = await setup(t);
      assert.equal(await read(repo, path.join(outside, "segredo.txt"), MAX_BYTES), "unreadable");
    });

    test("arquivo grande de fora não revela o tamanho: é recusado antes", async (t) => {
      const { repo, outside } = await setup(t);
      await symlink(outside, path.join(repo, "pasta-de-fora"));

      assert.equal(await read(repo, path.join(repo, "grande.txt"), MAX_BYTES), "too_large");
      assert.equal(await read(repo, path.join(repo, "pasta-de-fora", "grande.txt"), MAX_BYTES), "unreadable");
    });

    test("um pipe no lugar do arquivo é recusado sem travar a leitura", { timeout: 5000 }, async (t) => {
      const { repo } = await setup(t);
      try {
        await execFileAsync("mkfifo", [path.join(repo, "pipe.txt")]);
      } catch {
        t.skip("mkfifo não está disponível neste sistema");
        return;
      }
      assert.equal(await read(repo, path.join(repo, "pipe.txt"), MAX_BYTES), "unreadable");
    });
  });
}

describe("conferência do arquivo já aberto", () => {
  type Check = (root: string, absolutePath: string, opened: Awaited<ReturnType<typeof statOf>>) => Promise<boolean>;
  const CHECKS: readonly (readonly [string, Check])[] = [
    ["com esperas", isOpenedInsideRoot],
    ["sem esperas", async (root, absolutePath, opened) => isOpenedInsideRootSync(root, absolutePath, opened)],
  ];

  /** Abre um arquivo e devolve a identificação do arquivo aberto, como a leitura faz. */
  async function statOf(t: TestContext, absolutePath: string) {
    const handle = await open(absolutePath);
    t.after(() => handle.close());
    return handle.stat({ bigint: true });
  }

  for (const [name, check] of CHECKS) {
    test(`${name}: o arquivo aberto é o que está no caminho, dentro da raiz`, async (t) => {
      const { repo } = await setup(t);
      const target = path.join(repo, "src", "app.ts");
      assert.equal(await check(repo, target, await statOf(t, target)), true);
    });

    test(`${name}: o caminho foi trocado por outro arquivo depois da abertura`, async (t) => {
      const { repo } = await setup(t);
      const target = path.join(repo, "src", "app.ts");
      const opened = await statOf(t, target);
      // Depois de aberto, outro arquivo de dentro da raiz toma o lugar do caminho.
      await rename(path.join(repo, "src", "outro.ts"), target);

      assert.equal(await check(repo, target, opened), false);
    });

    test(`${name}: o arquivo aberto é de fora, mesmo que o caminho agora aponte para dentro`, async (t) => {
      const { repo, outside } = await setup(t);
      // Simula a troca: o arquivo aberto foi o de fora; quando a conferência
      // acontece, o caminho já voltou a apontar para um arquivo de dentro.
      const opened = await statOf(t, path.join(outside, "segredo.txt"));

      assert.equal(await check(repo, path.join(repo, "src", "app.ts"), opened), false);
    });
  }
});

describe("Workspace: pasta trocada por link entre a listagem e a leitura", () => {
  test("um arquivo listado não é lido se a pasta dele virou um link para fora", async (t) => {
    const { repo, outside } = await setup(t);
    await mkdir(path.join(outside, "src"));
    await writeTree(outside, { "src/app.ts": "segredo de fora\n" });
    const workspace = await Workspace.open(repo);

    const listing = await workspace.list();
    assert.ok(listing.files.includes("src/app.ts"));

    // Entre a listagem e a leitura, a pasta src é trocada por um link para fora.
    await rename(path.join(repo, "src"), path.join(repo, "src-antiga"));
    await symlink(path.join(outside, "src"), path.join(repo, "src"));

    assert.equal(await workspace.readListed("src/app.ts", MAX_BYTES), "unreadable");
    assert.equal(await workspace.read("src/app.ts", MAX_BYTES, listing), "unavailable");
  });
});

describe("thread do grep: arquivo listado cuja pasta virou link para fora", () => {
  /** Roda a thread de busca com um trabalho montado à mão, como o grep montaria. */
  function runWorker(job: GrepJob): Promise<GrepResult> {
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL("../src/tools/grep-worker.ts", import.meta.url), { workerData: job });
      worker.once("message", resolve);
      worker.once("error", reject);
    });
  }

  test("a thread só lê arquivos que estão dentro da raiz do trabalho", async (t) => {
    const { repo, outside } = await setup(t);
    await writeTree(outside, { "src/app.ts": "segredo de fora\n" });
    // A listagem foi feita antes da troca: src/app.ts estava dentro da raiz.
    await rename(path.join(repo, "src"), path.join(repo, "src-antiga"));
    await symlink(path.join(outside, "src"), path.join(repo, "src"));

    const result = await runWorker({
      root: repo,
      files: [{ path: "src/app.ts", absolutePath: path.join(repo, "src", "app.ts") }],
      pattern: "segredo",
      flags: "",
      maxFileBytes: MAX_BYTES,
      maxMatches: 10,
    });

    assert.deepEqual(result, { matches: [], more: false });
  });
});

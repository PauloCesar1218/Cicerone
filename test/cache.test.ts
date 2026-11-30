import assert from "node:assert/strict";
import { mkdir, readdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";

import { Bm25Builder } from "../src/index/bm25.ts";
import {
  CacheLocationError,
  IndexUnavailableError,
  loadCache,
  resolveCacheDirectory,
  saveCache,
} from "../src/index/cache.ts";
import type { IndexCache } from "../src/index/cache.ts";
import { DEFAULT_INDEX_SETTINGS } from "../src/index/settings.ts";
import { openRepoRoot } from "../src/repo/confinement.ts";
import type { RepoRoot } from "../src/repo/confinement.ts";
import { makeTempDir } from "./helpers.ts";

/** Cria `base/repo` (com um arquivo) e devolve a base e a raiz aberta. */
async function setup(t: TestContext): Promise<{ base: string; root: RepoRoot }> {
  const base = await makeTempDir(t);
  await mkdir(path.join(base, "repo"));
  await writeFile(path.join(base, "repo", "a.ts"), "a\n");
  return { base, root: await openRepoRoot(path.join(base, "repo")) };
}

function sampleCache(): IndexCache {
  const builder = new Bm25Builder();
  builder.add({ file: 0, startLine: 1, endLine: 2 }, ["alfa", "beta", "alfa"]);
  builder.add({ file: 0, startLine: 3, endLine: 3 }, ["constructor"]);
  return {
    createdAt: "2026-11-30T12:00:00.000Z",
    settings: DEFAULT_INDEX_SETTINGS,
    files: [{ path: "a.ts", hash: "abc123" }],
    index: builder.build(),
  };
}

describe("resolveCacheDirectory", () => {
  test("usa a pasta pedida e acrescenta uma chave própria do repositório", async (t) => {
    const { base, root } = await setup(t);
    const directory = await resolveCacheDirectory(root, path.join(base, "cache"));

    assert.equal(path.dirname(directory), path.join(base, "cache"));
    assert.match(path.basename(directory), /^[0-9a-f]{16}$/);
  });

  test("repositórios diferentes recebem pastas diferentes", async (t) => {
    const { base, root } = await setup(t);
    await mkdir(path.join(base, "outro"));
    const other = await openRepoRoot(path.join(base, "outro"));
    const cacheBase = path.join(base, "cache");

    assert.notEqual(
      await resolveCacheDirectory(root, cacheBase),
      await resolveCacheDirectory(other, cacheBase),
    );
  });

  test("não cria nada em disco", async (t) => {
    const { base, root } = await setup(t);
    await resolveCacheDirectory(root, path.join(base, "cache"));
    assert.deepEqual(await readdir(base), ["repo"]);
  });

  test("recusa pasta dentro do repositório analisado, sem criar nada", async (t) => {
    const { root } = await setup(t);
    await assert.rejects(
      resolveCacheDirectory(root, path.join(root.absolutePath, "sub", "cache")),
      CacheLocationError,
    );
    assert.deepEqual(await readdir(root.absolutePath), ["a.ts"]);
  });

  test("recusa a própria raiz do repositório", async (t) => {
    const { root } = await setup(t);
    await assert.rejects(resolveCacheDirectory(root, root.absolutePath), CacheLocationError);
  });

  test("recusa pasta que chega ao repositório por link simbólico", async (t) => {
    const { base, root } = await setup(t);
    await symlink(root.absolutePath, path.join(base, "atalho"));
    await assert.rejects(
      resolveCacheDirectory(root, path.join(base, "atalho", "cache")),
      CacheLocationError,
    );
  });
});

describe("saveCache e loadCache", () => {
  test("o que é gravado é lido de volta sem alteração", async (t) => {
    const { base, root } = await setup(t);
    const directory = await resolveCacheDirectory(root, path.join(base, "cache"));
    const original = sampleCache();

    const file = await saveCache(directory, root, original);
    const loaded = await loadCache(directory, root);

    assert.equal(file, path.join(directory, "index.json"));
    assert.deepEqual(loaded, original);
    assert.deepEqual(await readdir(directory), ["index.json"]);
  });

  test("sem índice gravado, orienta a executar index", async (t) => {
    const { base, root } = await setup(t);
    const directory = await resolveCacheDirectory(root, path.join(base, "cache"));
    await assert.rejects(loadCache(directory, root), (error) => {
      assert.ok(error instanceof IndexUnavailableError);
      assert.match(error.message, /Índice não encontrado/);
      return true;
    });
  });

  test("recusa arquivo de cache corrompido", async (t) => {
    const { base, root } = await setup(t);
    const directory = path.join(base, "cache");
    await mkdir(directory);
    await writeFile(path.join(directory, "index.json"), "{ isto não é JSON");
    await assert.rejects(loadCache(directory, root), /corrompido/);
  });

  test("recusa JSON válido com formato desconhecido", async (t) => {
    const { base, root } = await setup(t);
    const directory = path.join(base, "cache");
    await mkdir(directory);
    await writeFile(path.join(directory, "index.json"), JSON.stringify({ version: 1 }));
    await assert.rejects(loadCache(directory, root), /formato desconhecido/);
  });

  test("recusa cache gravado para outro repositório", async (t) => {
    const { base, root } = await setup(t);
    await mkdir(path.join(base, "outro"));
    const other = await openRepoRoot(path.join(base, "outro"));
    const directory = path.join(base, "cache");

    await saveCache(directory, other, sampleCache());
    await assert.rejects(loadCache(directory, root), /outro repositório/);
  });
});

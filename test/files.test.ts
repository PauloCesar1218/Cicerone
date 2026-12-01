import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { symlink } from "node:fs/promises";
import path from "node:path";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";
import { promisify } from "node:util";

import { openRepoRoot } from "../src/workspace/confinement.ts";
import { listRepoFiles } from "../src/workspace/files.ts";
import { isSensitivePath } from "../src/workspace/sensitive.ts";
import { makeTempDir, writeTree } from "./helpers.ts";

const execFileAsync = promisify(execFile);

/** Faz o Git ignorar a configuração global e a do usuário até o fim do teste. */
function isolateGitConfiguration(t: TestContext, emptyDirectory: string): void {
  const overrides = {
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    XDG_CONFIG_HOME: emptyDirectory,
  };
  for (const [name, value] of Object.entries(overrides)) {
    const previous = process.env[name];
    process.env[name] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }
}

describe("isSensitivePath", () => {
  const sensitive = [
    ".env",
    ".env.local",
    ".env.production",
    "config/prod.env",
    "certs/servidor.pem",
    "certs/servidor.KEY",
    "deploy/id_rsa",
    ".npmrc",
    ".aws/credentials",
    "android/release.keystore",
  ];
  const ordinary = [
    ".env.example",
    ".env.sample",
    "src/env.ts",
    "src/environment.ts",
    "docs/chaves.md",
    "deploy/id_rsa.pub",
    "src/keyboard.ts",
    "README.md",
  ];

  for (const file of sensitive) {
    test(`trata como segredo: ${file}`, () => assert.equal(isSensitivePath(file), true));
  }
  for (const file of ordinary) {
    test(`trata como arquivo comum: ${file}`, () => assert.equal(isSensitivePath(file), false));
  }
});

describe("listRepoFiles", () => {
  test("sem Git: pula pastas conhecidas, segredos e links simbólicos", async (t) => {
    const base = await makeTempDir(t);
    await writeTree(base, {
      "src/b.ts": "b",
      "src/a.ts": "a",
      "node_modules/pacote/index.js": "x",
      ".env": "SEGREDO=1",
      ".env.example": "SEGREDO=",
    });
    await symlink(path.join("src", "a.ts"), path.join(base, "atalho.ts"));

    const listing = await listRepoFiles(await openRepoRoot(base));

    assert.deepEqual(listing, {
      files: [".env.example", "src/a.ts", "src/b.ts"],
      listedBy: "walk",
      sensitiveSkipped: 1,
    });
  });

  test("com Git: respeita o .gitignore e inclui arquivos ainda não rastreados", async (t) => {
    const base = await makeTempDir(t);
    await writeTree(base, {
      ".gitignore": "ignorado/\n*.log\n",
      "src/a.ts": "a",
      "ignorado/x.ts": "x",
      "depuracao.log": "log",
      ".env": "SEGREDO=1",
    });
    await execFileAsync("git", ["init", "--quiet"], { cwd: base });
    // Isola o teste das regras de ignorar globais de quem o executa.
    isolateGitConfiguration(t, await makeTempDir(t));

    const listing = await listRepoFiles(await openRepoRoot(base));

    assert.deepEqual(listing, {
      files: [".gitignore", "src/a.ts"],
      listedBy: "git",
      sensitiveSkipped: 1,
    });
  });
});

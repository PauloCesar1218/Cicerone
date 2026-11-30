import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";

import { confinePath, openRepoRoot } from "../src/repo/confinement.ts";
import type { ConfinementFailure, RepoRoot } from "../src/repo/confinement.ts";

// Estrutura criada em um diretório temporário:
//
//   base/
//     segredo.txt
//     atalho-repo -> repo
//     repo-vizinho/segredo.txt
//     repo/
//       src/a.ts
//       ..notas.txt
//       link-interno -> src/a.ts
//       link-para-fora -> ../segredo.txt
//       dir-para-fora -> ../repo-vizinho
let base: string;
let root: RepoRoot;

before(async () => {
  base = await realpath(await mkdtemp(path.join(os.tmpdir(), "confinement-")));
  const repo = path.join(base, "repo");

  await mkdir(path.join(repo, "src"), { recursive: true });
  await mkdir(path.join(base, "repo-vizinho"));
  await writeFile(path.join(repo, "src", "a.ts"), "export const a = 1;\n");
  await writeFile(path.join(repo, "..notas.txt"), "notas\n");
  await writeFile(path.join(base, "segredo.txt"), "segredo\n");
  await writeFile(path.join(base, "repo-vizinho", "segredo.txt"), "segredo\n");

  await symlink(path.join("src", "a.ts"), path.join(repo, "link-interno"));
  await symlink(path.join("..", "segredo.txt"), path.join(repo, "link-para-fora"));
  await symlink(path.join("..", "repo-vizinho"), path.join(repo, "dir-para-fora"));
  await symlink("repo", path.join(base, "atalho-repo"));

  root = await openRepoRoot(repo);
});

after(async () => {
  await rm(base, { recursive: true, force: true });
});

async function assertRejected(requested: string, reason: ConfinementFailure): Promise<void> {
  assert.deepEqual(await confinePath(root, requested), { ok: false, reason });
}

describe("confinePath aceita caminhos dentro da raiz", () => {
  test("arquivo com caminho relativo simples", async () => {
    assert.deepEqual(await confinePath(root, "src/a.ts"), {
      ok: true,
      absolutePath: path.join(root.absolutePath, "src", "a.ts"),
      relativePath: "src/a.ts",
    });
  });

  test('"." representa a própria raiz', async () => {
    assert.deepEqual(await confinePath(root, "."), {
      ok: true,
      absolutePath: root.absolutePath,
      relativePath: ".",
    });
  });

  test('normaliza ".." que permanece dentro da raiz', async () => {
    const result = await confinePath(root, "src/../src/a.ts");
    assert.equal(result.ok && result.relativePath, "src/a.ts");
  });

  test('arquivo cujo nome começa com ".." não é confundido com subida de diretório', async () => {
    const result = await confinePath(root, "..notas.txt");
    assert.equal(result.ok && result.relativePath, "..notas.txt");
  });

  test("link simbólico interno devolve o caminho real do alvo", async () => {
    const result = await confinePath(root, "link-interno");
    assert.equal(result.ok && result.relativePath, "src/a.ts");
  });
});

describe("confinePath rejeita entradas inválidas", () => {
  test("caminho vazio", async () => {
    await assertRejected("", "empty");
  });

  test("caractere nulo", async () => {
    await assertRejected("src/a.ts\0.png", "invalid_characters");
  });

  test("caminho absoluto", async () => {
    await assertRejected("/etc/passwd", "absolute");
  });

  test("caminho absoluto que aponta para dentro da raiz", async () => {
    await assertRejected(path.join(root.absolutePath, "src", "a.ts"), "absolute");
  });

  test("arquivo inexistente", async () => {
    await assertRejected("src/nao-existe.ts", "not_found");
  });

  test("caminho que atravessa um arquivo como se fosse diretório", async () => {
    await assertRejected("src/a.ts/outro.ts", "not_found");
  });
});

describe("confinePath rejeita fugas da raiz", () => {
  test('subida direta com ".."', async () => {
    await assertRejected("../segredo.txt", "outside_root");
  });

  test('subida com ".." no meio do caminho', async () => {
    await assertRejected("src/../../segredo.txt", "outside_root");
  });

  // Sem a verificação feita só com o texto, a resposta seria "not_found" para
  // arquivos inexistentes e "outside_root" para os existentes, o que permitiria
  // descobrir quais arquivos existem fora da raiz.
  test("caminho inexistente fora da raiz não revela se o arquivo existe", async () => {
    await assertRejected("../nao-existe.txt", "outside_root");
  });

  test("a raiz do sistema alcançada por muitas subidas", async () => {
    await assertRejected("../".repeat(40) + "etc/passwd", "outside_root");
  });

  test("diretório vizinho cujo nome começa igual ao da raiz", async () => {
    await assertRejected("../repo-vizinho/segredo.txt", "outside_root");
  });

  test("link simbólico para arquivo fora da raiz", async () => {
    await assertRejected("link-para-fora", "outside_root");
  });

  test("arquivo alcançado por link simbólico de diretório para fora da raiz", async () => {
    await assertRejected("dir-para-fora/segredo.txt", "outside_root");
  });
});

describe("openRepoRoot", () => {
  test("resolve um link simbólico para o caminho real da raiz", async () => {
    const opened = await openRepoRoot(path.join(base, "atalho-repo"));
    assert.equal(opened.absolutePath, path.join(base, "repo"));
  });

  test("rejeita diretório inexistente", async () => {
    await assert.rejects(openRepoRoot(path.join(base, "nao-existe")), /Não foi possível abrir/);
  });

  test("rejeita um arquivo no lugar de um diretório", async () => {
    await assert.rejects(openRepoRoot(path.join(base, "segredo.txt")), /não é um diretório/);
  });
});

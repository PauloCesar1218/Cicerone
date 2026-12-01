import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";
import { promisify } from "node:util";

import { buildIndex } from "../src/index/indexer.ts";
import { searchIndex } from "../src/index/search.ts";
import { maskedToken } from "../src/workspace/masking.ts";
import { hashContent } from "../src/workspace/text-file.ts";
import { Workspace } from "../src/workspace/workspace.ts";
import { FAKE_TOKENS } from "./fake-tokens.ts";
import { makeTempDir, snapshot, writeTree } from "./helpers.ts";

const execFileAsync = promisify(execFile);
const MAX_BYTES = 100_000;

const CONFIG = `export const url = "https://exemplo.test";\nexport const token = "${FAKE_TOKENS.GitHub}";\n`;

/**
 * base/
 *   fora.txt                      (fora do repositório)
 *   repo/
 *     src/app.ts, src/config.ts   (config.ts contém um token falso)
 *     docs/guia.md, docs/rascunhos/ideia.md
 *     dados/grande.csv, imagem.bin
 *     .env, certs/servidor.pem    (credenciais)
 *     atalho.ts -> src/app.ts     (link interno)
 *     fuga.txt -> ../fora.txt     (link para fora)
 */
async function setup(
  t: TestContext,
  extra: Readonly<Record<string, string>> = {},
): Promise<{ base: string; repo: string; workspace: Workspace }> {
  const base = await makeTempDir(t);
  const repo = path.join(base, "repo");
  await mkdir(repo);
  await writeTree(base, { "fora.txt": "conteúdo de fora\n" });
  await writeTree(repo, {
    "src/app.ts": "export const app = 1;\n",
    "src/config.ts": CONFIG,
    "docs/guia.md": "# Guia\n",
    "docs/rascunhos/ideia.md": "rascunho\n",
    "dados/grande.csv": "a,b\n".repeat(50_000),
    "imagem.bin": new Uint8Array([0x89, 0x50, 0x00, 0x01]),
    ".env": "SENHA=abc\n",
    "certs/servidor.pem": "chave\n",
    ...extra,
  });
  await symlink(path.join("src", "app.ts"), path.join(repo, "atalho.ts"));
  await symlink(path.join("..", "fora.txt"), path.join(repo, "fuga.txt"));
  return { base, repo, workspace: await Workspace.open(repo) };
}

describe("Workspace: abertura", () => {
  test("guarda o caminho real da raiz", async (t) => {
    const { base, repo } = await setup(t);
    await symlink(repo, path.join(base, "atalho-repo"));
    const workspace = await Workspace.open(path.join(base, "atalho-repo"));
    assert.equal(workspace.root, repo);
  });

  test("falha para pasta inexistente e para arquivo", async (t) => {
    const { base } = await setup(t);
    await assert.rejects(Workspace.open(path.join(base, "nao-existe")), /Não foi possível abrir/);
    await assert.rejects(Workspace.open(path.join(base, "fora.txt")), /não é um diretório/);
  });

  test("só tem operações de leitura", () => {
    const methods = Object.getOwnPropertyNames(Workspace.prototype).filter((name) => name !== "constructor");
    assert.deepEqual(methods.sort(), ["absolutePathOfListed", "contains", "list", "read", "readListed"]);
  });
});

describe("Workspace: listagem", () => {
  test("lista só o que pode ser lido: sem credenciais e sem links simbólicos", async (t) => {
    const { workspace } = await setup(t);
    const listing = await workspace.list();

    assert.deepEqual(listing.files, [
      "dados/grande.csv",
      "docs/guia.md",
      "docs/rascunhos/ideia.md",
      "imagem.bin",
      "src/app.ts",
      "src/config.ts",
    ]);
    assert.deepEqual(listing.skipped, { credentials: 2, ignored: 0 });
    assert.equal(listing.listedBy, "walk");
    assert.deepEqual(listing.ignoreWarnings, []);
  });

  test("aplica o .ciceroneignore e conta o que ele escondeu", async (t) => {
    const { workspace } = await setup(t, { ".ciceroneignore": "# rascunhos não entram\ndocs/rascunhos/\n*.csv\n" });
    const listing = await workspace.list();

    assert.deepEqual(listing.files, [".ciceroneignore", "docs/guia.md", "imagem.bin", "src/app.ts", "src/config.ts"]);
    assert.deepEqual(listing.skipped, { credentials: 2, ignored: 2 });
  });

  test("o .ciceroneignore não consegue liberar credenciais", async (t) => {
    const { workspace } = await setup(t, { ".ciceroneignore": "!.env\n!certs/servidor.pem\n" });
    const listing = await workspace.list();

    assert.equal(listing.files.includes(".env"), false);
    assert.equal(listing.files.includes("certs/servidor.pem"), false);
    assert.equal(listing.ignoreWarnings.length, 2);
    assert.equal(await workspace.read(".env", MAX_BYTES), "unavailable");
  });

  test("com Git, soma o .gitignore e o .ciceroneignore, mesmo que este esteja ignorado pelo Git", async (t) => {
    const { repo, workspace } = await setup(t, {
      ".gitignore": "dados/\n.ciceroneignore\n",
      ".ciceroneignore": "docs/rascunhos/\n",
    });
    await execFileAsync("git", ["init", "--quiet"], { cwd: repo });
    const listing = await workspace.list();

    assert.equal(listing.listedBy, "git");
    assert.equal(listing.files.includes("dados/grande.csv"), false);
    assert.equal(listing.files.includes("docs/rascunhos/ideia.md"), false);
    assert.equal(listing.files.includes("docs/guia.md"), true);
  });

  test("um .ciceroneignore que é link simbólico não é seguido", async (t) => {
    const { base, repo, workspace } = await setup(t);
    await writeFile(path.join(base, "regras-de-fora"), "src/\n");
    await symlink(path.join("..", "regras-de-fora"), path.join(repo, ".ciceroneignore"));

    assert.equal((await workspace.list()).files.includes("src/app.ts"), true);
  });
});

describe("Workspace: leitura de um caminho vindo de fora", () => {
  test("devolve o caminho na forma padrão e o hash do conteúdo original", async (t) => {
    const { workspace } = await setup(t);
    const found = await workspace.read("./docs/../src/app.ts", MAX_BYTES);

    assert.ok(typeof found !== "string");
    assert.equal(found.path, "src/app.ts");
    assert.equal(found.file.text, "export const app = 1;\n");
    assert.equal(found.file.hash, hashContent(new TextEncoder().encode("export const app = 1;\n")));
    assert.equal(found.file.maskedTokens, 0);
  });

  test("entrega o texto com tokens mascarados e o hash do arquivo sem máscara", async (t) => {
    const { workspace } = await setup(t);
    const found = await workspace.read("src/config.ts", MAX_BYTES);

    assert.ok(typeof found !== "string");
    assert.equal(found.file.text, CONFIG.replace(FAKE_TOKENS.GitHub, maskedToken("GitHub")));
    assert.equal(found.file.maskedTokens, 1);
    assert.equal(found.file.hash, hashContent(new TextEncoder().encode(CONFIG)));
  });

  test("link simbólico interno leva ao arquivo real", async (t) => {
    const { workspace } = await setup(t);
    const found = await workspace.read("atalho.ts", MAX_BYTES);
    assert.equal(typeof found !== "string" && found.path, "src/app.ts");
  });

  test("tudo o que não pode ser lido recebe a mesma resposta", async (t) => {
    const { base, workspace } = await setup(t, { ".ciceroneignore": "docs/rascunhos/\n" });
    const requests = {
      "fora da raiz, com ..": "../fora.txt",
      "caminho absoluto": path.join(base, "fora.txt"),
      "link simbólico para fora": "fuga.txt",
      "credencial pelo nome": ".env",
      "credencial pela extensão": "certs/servidor.pem",
      "escondido pelo .ciceroneignore": "docs/rascunhos/ideia.md",
      "inexistente": "src/nao-existe.ts",
      "pasta": "src",
      "vazio": "",
    };
    for (const [name, requested] of Object.entries(requests)) {
      assert.equal(await workspace.read(requested, MAX_BYTES), "unavailable", name);
    }
  });

  test("arquivo grande demais e arquivo binário são recusados com o motivo", async (t) => {
    const { workspace } = await setup(t);
    assert.equal(await workspace.read("dados/grande.csv", MAX_BYTES), "too_large");
    assert.equal(await workspace.read("imagem.bin", MAX_BYTES), "not_text");
  });

  test("aceita uma listagem já feita, e ela continua valendo como filtro", async (t) => {
    const { repo, workspace } = await setup(t);
    const listing = await workspace.list();
    await writeFile(path.join(repo, "novo.ts"), "novo\n");

    assert.equal(await workspace.read("novo.ts", MAX_BYTES, listing), "unavailable");
    assert.equal(typeof (await workspace.read("novo.ts", MAX_BYTES)), "object");
  });
});

describe("Workspace: leitura de um arquivo listado", () => {
  test("também entrega o texto mascarado", async (t) => {
    const { workspace } = await setup(t);
    const file = await workspace.readListed("src/config.ts", MAX_BYTES);

    assert.ok(typeof file !== "string");
    assert.equal(file.text.includes(FAKE_TOKENS.GitHub), false);
    assert.equal(file.text.includes(maskedToken("GitHub")), true);
  });

  test("não segue link simbólico", async (t) => {
    const { workspace } = await setup(t);
    assert.equal(await workspace.readListed("fuga.txt", MAX_BYTES), "unreadable");
  });
});

describe("Workspace: dentro ou fora da raiz", () => {
  test("reconhece caminhos dentro e fora, inclusive os que ainda não existem", async (t) => {
    const { base, repo, workspace } = await setup(t);

    assert.equal(await workspace.contains(repo), true);
    assert.equal(await workspace.contains(path.join(repo, "novo", "cache")), true);
    assert.equal(await workspace.contains(base), false);
    assert.equal(await workspace.contains(path.join(base, "cache")), false);
    assert.equal(await workspace.contains(`${repo}-vizinho`), false);
  });

  test("resolve links simbólicos antes de decidir", async (t) => {
    const { base, repo, workspace } = await setup(t);
    await symlink(repo, path.join(base, "atalho"));
    assert.equal(await workspace.contains(path.join(base, "atalho", "cache")), true);
  });
});

describe("Workspace: efeito no índice e na busca", () => {
  test("tokens não entram no índice gravado nem aparecem na busca", async (t) => {
    const { base, workspace } = await setup(t);
    const cacheDir = path.join(base, "cache");
    const report = await buildIndex(workspace, { cacheDir, settings: { maxFileBytes: MAX_BYTES } });

    const cacheText = await readFile(report.cacheFile, "utf8");
    assert.equal(cacheText.includes(FAKE_TOKENS.GitHub), false);
    assert.equal(cacheText.toLowerCase().includes(FAKE_TOKENS.GitHub.toLowerCase()), false);

    const byToken = await searchIndex(workspace, FAKE_TOKENS.GitHub, { cacheDir });
    assert.deepEqual(byToken.hits, []);
    const byWord = await searchIndex(workspace, "token", { cacheDir });
    assert.equal(byWord.hits[0]?.path, "src/config.ts");
    assert.equal(JSON.stringify(byWord.hits).includes(FAKE_TOKENS.GitHub), false);
    assert.equal(JSON.stringify(byWord.hits).includes(maskedToken("GitHub")), true);
  });

  test("o que o .ciceroneignore esconde não é indexado, e o relatório conta", async (t) => {
    const { base, workspace } = await setup(t, { ".ciceroneignore": "docs/rascunhos/\n" });
    const cacheDir = path.join(base, "cache");
    const report = await buildIndex(workspace, { cacheDir, settings: { maxFileBytes: MAX_BYTES } });

    assert.equal(report.skipped.ignored, 1);
    assert.deepEqual((await searchIndex(workspace, "rascunho", { cacheDir })).hits, []);
  });

  test("mudar o .ciceroneignore muda o que a busca alcança, sem reindexar", async (t) => {
    const { base, repo, workspace } = await setup(t);
    const cacheDir = path.join(base, "cache");
    await buildIndex(workspace, { cacheDir, settings: { maxFileBytes: MAX_BYTES } });
    assert.equal((await searchIndex(workspace, "rascunho", { cacheDir })).hits.length, 1);

    // O arquivo foi indexado antes de ser escondido: a busca deixa de devolvê-lo na hora.
    await writeFile(path.join(repo, ".ciceroneignore"), "docs/rascunhos/\n");
    const after = await searchIndex(workspace, "rascunho", { cacheDir });

    assert.deepEqual(after.hits, []);
    assert.deepEqual(after.staleFiles, ["docs/rascunhos/ideia.md"]);
  });

  test("ler, listar e indexar não alteram nada no repositório", async (t) => {
    const { base, repo, workspace } = await setup(t, { ".ciceroneignore": "*.csv\n" });
    const before = await snapshot(repo);

    await workspace.list();
    await workspace.read("src/config.ts", MAX_BYTES);
    await buildIndex(workspace, { cacheDir: path.join(base, "cache"), settings: { maxFileBytes: MAX_BYTES } });

    assert.deepEqual(await snapshot(repo), before);
  });
});

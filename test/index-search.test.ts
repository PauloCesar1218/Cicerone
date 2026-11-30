import assert from "node:assert/strict";
import { appendFile, mkdir, readFile, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import { IndexUnavailableError } from "../src/index/cache.ts";
import { buildIndex, ensureIndex } from "../src/index/indexer.ts";
import { searchIndex } from "../src/index/search.ts";
import { hashContent } from "../src/index/text.ts";
import { openRepoRoot } from "../src/repo/confinement.ts";
import type { RepoRoot } from "../src/repo/confinement.ts";
import { makeTempDir, numberedLines, snapshot, writeTree } from "./helpers.ts";

const PAGAMENTO = numberedLines(60, {
  45: "export function calcularJurosCompostos(capital: number, taxa: number): number {",
});
const USUARIO = numberedLines(10, { 3: "export interface Usuario { nome: string }" });

interface Fixture {
  readonly base: string;
  readonly root: RepoRoot;
  /** Pasta de cache fora do repositório, usada em todas as chamadas do teste. */
  readonly cacheDir: string;
}

/**
 * Repositório de exemplo, sem Git. Em ordem de listagem:
 *   docs/guia.md, grande.txt, imagem.bin, src/pagamento.ts, src/usuario.ts
 * e mais um `.env`, que nem chega a ser listado.
 */
async function setup(t: TestContext): Promise<Fixture> {
  const base = await makeTempDir(t);
  const repo = path.join(base, "repo");
  await mkdir(repo);
  await writeTree(repo, {
    "src/pagamento.ts": PAGAMENTO,
    "src/usuario.ts": USUARIO,
    "docs/guia.md": "# Guia\n\nComo configurar o ambiente de desenvolvimento.\n",
    "imagem.bin": new Uint8Array([0x89, 0x50, 0x00, 0x01, 0x02]),
    "grande.txt": `${"palavra ".repeat(1000)}\n`,
    ".env": "SENHA_SUPERSECRETA=abc123\n",
  });
  return { base, root: await openRepoRoot(repo), cacheDir: path.join(base, "cache") };
}

/** Limite de tamanho que deixa `grande.txt` (8001 bytes) de fora e os demais dentro. */
const SMALL_FILES_ONLY = { maxFileBytes: 4000 };

describe("buildIndex", () => {
  test("indexa os arquivos de texto e relata o que ficou de fora", async (t) => {
    const { base, root, cacheDir } = await setup(t);
    const report = await buildIndex(root, { cacheDir, settings: SMALL_FILES_ONLY });

    assert.equal(report.listedBy, "walk");
    assert.equal(report.indexedFiles, 3);
    assert.equal(report.chunks, 4);
    assert.deepEqual(report.skipped, { sensitive: 1, tooLarge: 1, notText: 1, unreadable: 0 });
    assert.equal(report.notExamined, 0);
    assert.ok(report.cacheFile.startsWith(path.join(base, "cache") + path.sep));
  });

  test("não altera nada no repositório analisado", async (t) => {
    const { root, cacheDir } = await setup(t);
    const before = await snapshot(root.absolutePath);

    await buildIndex(root, { cacheDir });
    await searchIndex(root, "calcularJurosCompostos", { cacheDir });

    assert.deepEqual(await snapshot(root.absolutePath), before);
  });

  test("para no limite de quantidade de arquivos e informa quantos não examinou", async (t) => {
    const { root, cacheDir } = await setup(t);
    const report = await buildIndex(root, { cacheDir, settings: { maxFiles: 1 } });

    assert.equal(report.indexedFiles, 1);
    assert.equal(report.notExamined, 4);
  });

  test("para no limite de tamanho total e informa quantos não examinou", async (t) => {
    const { root, cacheDir } = await setup(t);
    // docs/guia.md cabe; grande.txt é pulado pelo tamanho; imagem.bin não é texto;
    // src/pagamento.ts estouraria o total e interrompe a indexação.
    const report = await buildIndex(root, {
      cacheDir,
      settings: { ...SMALL_FILES_ONLY, maxTotalBytes: 100 },
    });

    assert.equal(report.indexedFiles, 1);
    assert.equal(report.notExamined, 2);
  });

  test("recusa cache dentro do repositório sem criar nada nele", async (t) => {
    const { root } = await setup(t);
    const before = await snapshot(root.absolutePath);

    await assert.rejects(
      buildIndex(root, { cacheDir: path.join(root.absolutePath, ".cache") }),
      /dentro do repositório analisado/,
    );
    assert.deepEqual(await snapshot(root.absolutePath), before);
  });

  test("recusa configuração inválida", async (t) => {
    const { root, cacheDir } = await setup(t);
    await assert.rejects(buildIndex(root, { cacheDir, settings: { maxFiles: 0 } }), RangeError);
    await assert.rejects(buildIndex(root, { cacheDir, settings: { linesPerChunk: 1.5 } }), RangeError);
  });
});

describe("ensureIndex", () => {
  /** Momento em que o índice em uso foi gravado. Só muda quando o índice é refeito. */
  async function indexedAt(fixture: Fixture): Promise<string> {
    return (await searchIndex(fixture.root, "linha", { cacheDir: fixture.cacheDir })).indexedAt;
  }

  /** Espera o bastante para um índice refeito ganhar outro horário de gravação. */
  const tick = (): Promise<void> => delay(5);

  test("cria o índice na primeira vez e o reaproveita enquanto nada muda", async (t) => {
    const fixture = await setup(t);
    const { root, cacheDir } = fixture;

    const first = await ensureIndex(root, { cacheDir });
    const firstIndexedAt = await indexedAt(fixture);
    await tick();
    const second = await ensureIndex(root, { cacheDir });

    assert.equal(first.reused, false);
    assert.equal(second.reused, true);
    // O relatório da validação descreve o mesmo índice que o da criação.
    assert.deepEqual(second.report, first.report);
    assert.equal(await indexedAt(fixture), firstIndexedAt);
  });

  test("refaz quando o conteúdo muda, mesmo com o mesmo tamanho e a mesma data", async (t) => {
    const fixture = await setup(t);
    const { root, cacheDir } = fixture;
    const file = path.join(root.absolutePath, "src", "usuario.ts");
    // Data em segundo inteiro, para poder ser restaurada exatamente depois da alteração.
    const fixedDate = new Date("2026-01-01T00:00:00Z");
    await utimes(file, fixedDate, fixedDate);
    await ensureIndex(root, { cacheDir });

    // "Cliente" tem o mesmo número de letras que "Usuario", e a data do arquivo é restaurada:
    // só a comparação do conteúdo percebe a mudança.
    const before = await stat(file);
    await writeFile(file, USUARIO.replace("Usuario", "Cliente"));
    await utimes(file, fixedDate, fixedDate);
    const after = await stat(file);
    assert.equal(after.size, before.size);
    assert.equal(after.mtimeMs, before.mtimeMs);

    const result = await ensureIndex(root, { cacheDir });

    assert.equal(result.reused, false);
    const { hits } = await searchIndex(root, "Cliente", { cacheDir });
    assert.equal(hits[0]?.path, "src/usuario.ts");
  });

  test("refaz quando um arquivo é criado", async (t) => {
    const { root, cacheDir } = await setup(t);
    await ensureIndex(root, { cacheDir });
    await writeFile(path.join(root.absolutePath, "src", "novo.ts"), "export const novidade = 1;\n");

    const result = await ensureIndex(root, { cacheDir });

    assert.equal(result.reused, false);
    assert.equal((await searchIndex(root, "novidade", { cacheDir })).hits[0]?.path, "src/novo.ts");
  });

  test("refaz quando um arquivo é renomeado sem mudar de conteúdo", async (t) => {
    const { root, cacheDir } = await setup(t);
    await ensureIndex(root, { cacheDir });
    await rename(path.join(root.absolutePath, "src", "usuario.ts"), path.join(root.absolutePath, "src", "usuaria.ts"));

    const result = await ensureIndex(root, { cacheDir });

    assert.equal(result.reused, false);
    assert.equal((await searchIndex(root, "Usuario", { cacheDir })).hits[0]?.path, "src/usuaria.ts");
  });

  test("refaz quando um arquivo é apagado", async (t) => {
    const { root, cacheDir } = await setup(t);
    await ensureIndex(root, { cacheDir });
    await rm(path.join(root.absolutePath, "src", "usuario.ts"));

    const result = await ensureIndex(root, { cacheDir });

    assert.equal(result.reused, false);
    assert.deepEqual(await searchIndex(root, "Usuario", { cacheDir }), {
      hits: [],
      staleFiles: [],
      indexedAt: (await searchIndex(root, "Usuario", { cacheDir })).indexedAt,
      queryTerms: ["usuario"],
    });
  });

  test("refaz quando as configurações de indexação mudam", async (t) => {
    const { root, cacheDir } = await setup(t);
    await ensureIndex(root, { cacheDir });

    const changed = await ensureIndex(root, { cacheDir, settings: { linesPerChunk: 10 } });
    const sameAgain = await ensureIndex(root, { cacheDir, settings: { linesPerChunk: 10 } });

    assert.equal(changed.reused, false);
    assert.equal(sameAgain.reused, true);
  });

  test("refaz quando o arquivo de cache está corrompido", async (t) => {
    const { root, cacheDir } = await setup(t);
    const { report } = await ensureIndex(root, { cacheDir });
    await writeFile(report.cacheFile, "{ isto não é JSON");

    const result = await ensureIndex(root, { cacheDir });

    assert.equal(result.reused, false);
    assert.equal((await searchIndex(root, "calcularJurosCompostos", { cacheDir })).hits.length, 1);
  });

  test("mudança em arquivo que não entra no índice não o invalida", async (t) => {
    const fixture = await setup(t);
    const { root, cacheDir } = fixture;
    await ensureIndex(root, { cacheDir });
    const firstIndexedAt = await indexedAt(fixture);
    await tick();

    await writeFile(path.join(root.absolutePath, ".env"), "SENHA_SUPERSECRETA=outra\n");
    await writeFile(path.join(root.absolutePath, "imagem.bin"), new Uint8Array([0x00, 0x01, 0x02]));
    const result = await ensureIndex(root, { cacheDir });

    assert.equal(result.reused, true);
    assert.equal(await indexedAt(fixture), firstIndexedAt);
  });

  test("não altera nada no repositório, nem ao criar nem ao validar", async (t) => {
    const { root, cacheDir } = await setup(t);
    const before = await snapshot(root.absolutePath);

    await ensureIndex(root, { cacheDir });
    await ensureIndex(root, { cacheDir });

    assert.deepEqual(await snapshot(root.absolutePath), before);
  });
});

describe("searchIndex", () => {
  test("devolve o caminho relativo e o intervalo de linhas do trecho", async (t) => {
    const { root, cacheDir } = await setup(t);
    await buildIndex(root, { cacheDir });

    const { hits, staleFiles } = await searchIndex(root, "calcularJurosCompostos", { cacheDir });
    const [first] = hits;

    assert.deepEqual(staleFiles, []);
    assert.equal(first?.path, "src/pagamento.ts");
    // Trechos de 40 linhas: a linha 45 fica no segundo trecho, de 41 a 60.
    assert.equal(first?.startLine, 41);
    assert.equal(first?.endLine, 60);
    assert.deepEqual(first?.lines, PAGAMENTO.split("\n").slice(40, 60));
    assert.match(first?.lines[45 - 41] ?? "", /calcularJurosCompostos/);
  });

  test("encontra por parte do identificador e sem acento", async (t) => {
    const { root, cacheDir } = await setup(t);
    await buildIndex(root, { cacheDir });

    const byPart = await searchIndex(root, "juros", { cacheDir });
    const withoutAccent = await searchIndex(root, "usuário", { cacheDir });

    assert.equal(byPart.hits[0]?.path, "src/pagamento.ts");
    assert.equal(withoutAccent.hits[0]?.path, "src/usuario.ts");
  });

  test("não devolve nada quando não há evidência", async (t) => {
    const { root, cacheDir } = await setup(t);
    await buildIndex(root, { cacheDir });

    const outcome = await searchIndex(root, "kubernetes terraform", { cacheDir });

    assert.deepEqual(outcome.hits, []);
    assert.deepEqual(outcome.staleFiles, []);
  });

  test("o conteúdo de arquivos de segredo não é pesquisável", async (t) => {
    const { root, cacheDir } = await setup(t);
    await buildIndex(root, { cacheDir });

    const outcome = await searchIndex(root, "SENHA_SUPERSECRETA abc123", { cacheDir });
    assert.deepEqual(outcome.hits, []);
  });

  test("respeita o limite de resultados", async (t) => {
    const { root, cacheDir } = await setup(t);
    await buildIndex(root, { cacheDir });

    const all = await searchIndex(root, "linha", { cacheDir });
    const one = await searchIndex(root, "linha", { cacheDir, limit: 1 });

    assert.ok(all.hits.length > 1);
    assert.equal(one.hits.length, 1);
    assert.deepEqual(one.hits[0], all.hits[0]);
  });

  test("omite e avisa sobre arquivo alterado depois da indexação", async (t) => {
    const { root, cacheDir } = await setup(t);
    await buildIndex(root, { cacheDir });
    await appendFile(path.join(root.absolutePath, "src", "pagamento.ts"), "// alteração\n");

    const outcome = await searchIndex(root, "calcularJurosCompostos", { cacheDir });

    assert.deepEqual(outcome.hits, []);
    assert.deepEqual(outcome.staleFiles, ["src/pagamento.ts"]);
  });

  test("omite e avisa sobre arquivo apagado depois da indexação", async (t) => {
    const { root, cacheDir } = await setup(t);
    await buildIndex(root, { cacheDir });
    await rm(path.join(root.absolutePath, "src", "usuario.ts"));

    const outcome = await searchIndex(root, "Usuario", { cacheDir });

    assert.deepEqual(outcome.hits, []);
    assert.deepEqual(outcome.staleFiles, ["src/usuario.ts"]);
  });

  test("cache adulterado não faz a busca ler fora do repositório", async (t) => {
    const { base, root, cacheDir } = await setup(t);
    const report = await buildIndex(root, { cacheDir });
    const outside = "calcularJurosCompostos em arquivo externo\n";
    await writeFile(path.join(base, "fora.txt"), outside);

    // Aponta um arquivo indexado para fora da raiz, já com o hash correto do arquivo externo.
    const cache = JSON.parse(await readFile(report.cacheFile, "utf8")) as {
      files: { path: string; hash: string }[];
    };
    const entry = cache.files.find((file) => file.path === "src/pagamento.ts");
    assert.ok(entry);
    entry.path = "../fora.txt";
    entry.hash = hashContent(new TextEncoder().encode(outside));
    await writeFile(report.cacheFile, JSON.stringify(cache));

    const outcome = await searchIndex(root, "calcularJurosCompostos", { cacheDir });

    assert.deepEqual(outcome.hits, []);
    assert.deepEqual(outcome.staleFiles, ["../fora.txt"]);
  });

  test("sem índice, orienta a executar index", async (t) => {
    const { root, cacheDir } = await setup(t);
    await assert.rejects(searchIndex(root, "qualquer", { cacheDir }), IndexUnavailableError);
  });

  test("recusa limite inválido", async (t) => {
    const { root, cacheDir } = await setup(t);
    await buildIndex(root, { cacheDir });
    await assert.rejects(searchIndex(root, "linha", { cacheDir, limit: 0 }), RangeError);
  });
});

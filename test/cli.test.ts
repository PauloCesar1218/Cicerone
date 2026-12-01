import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";

import { run } from "../src/cli/run.ts";
import { makeTempDir, numberedLines, writeTree } from "./helpers.ts";

interface Captured {
  readonly code: number;
  readonly out: string;
  readonly err: string;
}

async function runCaptured(...argv: string[]): Promise<Captured> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await run(argv, { out: (line) => out.push(line), err: (line) => err.push(line) });
  return { code, out: out.join("\n"), err: err.join("\n") };
}

async function setup(t: TestContext): Promise<{ repo: string; cacheDir: string }> {
  const base = await makeTempDir(t);
  const repo = path.join(base, "repo");
  await mkdir(repo);
  await writeTree(repo, {
    "src/pagamento.ts": numberedLines(60, { 45: "export function calcularJurosCompostos() {}" }),
    "README.md": "# Projeto de exemplo\n",
  });
  return { repo, cacheDir: path.join(base, "cache") };
}

describe("comando index", () => {
  test("cria o índice e mostra o resumo", async (t) => {
    const { repo, cacheDir } = await setup(t);
    const result = await runCaptured("index", repo, "--cache-dir", cacheDir);

    assert.equal(result.code, 0);
    assert.match(result.out, /Arquivos indexados: 2 /);
    assert.match(result.out, /Trechos: 3/);
    assert.ok(result.out.includes(`Cache: ${cacheDir}`));
    assert.equal(result.err, "");
  });

  test("avisa quando um limite deixa o índice incompleto", async (t) => {
    const { repo, cacheDir } = await setup(t);
    const result = await runCaptured("index", repo, "--cache-dir", cacheDir, "--max-files", "1");

    assert.equal(result.code, 0);
    assert.match(result.out, /1 arquivo não foi examinado\. O índice está incompleto\./);
  });

  test("falha com código 1 quando o cache ficaria dentro do repositório", async (t) => {
    const { repo } = await setup(t);
    const result = await runCaptured("index", repo, "--cache-dir", path.join(repo, "cache"));

    assert.equal(result.code, 1);
    assert.match(result.err, /Erro: O cache não pode ficar dentro do repositório analisado/);
  });

  test("falha com código 1 quando o repositório não existe", async (t) => {
    const { repo, cacheDir } = await setup(t);
    const result = await runCaptured("index", `${repo}-inexistente`, "--cache-dir", cacheDir);

    assert.equal(result.code, 1);
    assert.match(result.err, /Erro: Não foi possível abrir a raiz do repositório/);
  });
});

describe("comando search", () => {
  test("mostra caminho relativo, intervalo de linhas e a linha encontrada", async (t) => {
    const { repo, cacheDir } = await setup(t);
    await runCaptured("index", repo, "--cache-dir", cacheDir);
    const result = await runCaptured("search", repo, "calcularJurosCompostos", "--cache-dir", cacheDir);

    assert.equal(result.code, 0);
    assert.match(result.out, /^1 trecho encontrado para "calcularJurosCompostos"/);
    assert.match(result.out, /1\. src\/pagamento\.ts:41-60 {2}\(pontuação \d+\.\d{2}\)/);
    assert.match(result.out, / 45 \| export function calcularJurosCompostos\(\) \{\}/);
  });

  test("junta várias palavras em uma consulta", async (t) => {
    const { repo, cacheDir } = await setup(t);
    await runCaptured("index", repo, "--cache-dir", cacheDir);
    const result = await runCaptured("search", repo, "projeto", "exemplo", "--cache-dir", cacheDir);

    assert.equal(result.code, 0);
    assert.match(result.out, /para "projeto exemplo"/);
    assert.match(result.out, /1\. README\.md:1-1 /);
  });

  test("diz quando não há evidência", async (t) => {
    const { repo, cacheDir } = await setup(t);
    await runCaptured("index", repo, "--cache-dir", cacheDir);
    const result = await runCaptured("search", repo, "kubernetes", "--cache-dir", cacheDir);

    assert.equal(result.code, 0);
    assert.equal(result.out, 'Nenhuma evidência encontrada para "kubernetes".');
  });

  test("diz quando a consulta não tem termos pesquisáveis", async (t) => {
    const { repo, cacheDir } = await setup(t);
    await runCaptured("index", repo, "--cache-dir", cacheDir);
    const result = await runCaptured("search", repo, "?!", "--cache-dir", cacheDir);

    assert.equal(result.code, 0);
    assert.equal(result.out, 'A consulta "?!" não contém termos pesquisáveis.');
  });

  test("falha com código 1 quando o índice ainda não existe", async (t) => {
    const { repo, cacheDir } = await setup(t);
    const result = await runCaptured("search", repo, "juros", "--cache-dir", cacheDir);

    assert.equal(result.code, 1);
    assert.match(result.err, /Erro: Índice não encontrado\. Execute `index` antes de `search`\./);
  });
});

describe("uso incorreto", () => {
  // "<repo>" e "<cache>" são trocados por pastas temporárias. O comando deve parar antes
  // de usá-las, mas, se a validação falhar um dia, o teste não escreve fora delas.
  const cases: Readonly<Record<string, readonly string[]>> = {
    "sem argumentos": [],
    "comando desconhecido": ["apagar", "<repo>", "--cache-dir", "<cache>"],
    "index sem repositório": ["index", "--cache-dir", "<cache>"],
    "search sem consulta": ["search", "<repo>", "--cache-dir", "<cache>"],
    "opção desconhecida": ["index", "<repo>", "--cache-dir", "<cache>", "--forcar"],
    "limite que não é inteiro positivo": ["search", "<repo>", "juros", "--cache-dir", "<cache>", "--limit", "0"],
    "máximo de arquivos que não é número": ["index", "<repo>", "--cache-dir", "<cache>", "--max-files", "muitos"],
  };

  for (const [name, template] of Object.entries(cases)) {
    test(`${name}: código 2 e ajuda`, async (t) => {
      const { repo, cacheDir } = await setup(t);
      const argv = template.map((part) => (part === "<repo>" ? repo : part === "<cache>" ? cacheDir : part));
      const result = await runCaptured(...argv);
      assert.equal(result.code, 2);
      assert.match(result.err, /Uso:/);
      assert.equal(result.out, "");
    });
  }

  test("--help mostra a ajuda com código 0", async () => {
    const result = await runCaptured("--help");
    assert.equal(result.code, 0);
    assert.match(result.out, /Uso:/);
  });
});

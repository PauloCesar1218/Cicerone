import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  MAX_IGNORE_PATTERN_CHARS,
  MAX_IGNORE_RULES,
  MAX_IGNORE_WILDCARDS,
  parseIgnoreFile,
} from "../src/workspace/ignore.ts";

/** Para cada caminho, diz se as regras o escondem. */
function hidden(rules: string, ...paths: string[]): boolean[] {
  const parsed = parseIgnoreFile(rules);
  return paths.map((candidate) => parsed.ignores(candidate));
}

describe(".ciceroneignore: padrões", () => {
  test("linhas em branco e comentários não escondem nada", () => {
    const parsed = parseIgnoreFile("\n# comentário\n   \n#outro\n");
    assert.equal(parsed.ignores("src/a.ts"), false);
    assert.deepEqual(parsed.warnings, []);
  });

  test("nome sem barra vale em qualquer nível", () => {
    assert.deepEqual(hidden("segredo.txt", "segredo.txt", "a/segredo.txt", "a/b/segredo.txt", "a/segredo.txt.bak"), [
      true,
      true,
      true,
      false,
    ]);
  });

  test("um nome que casa com uma pasta esconde tudo o que há nela", () => {
    assert.deepEqual(hidden("privado", "privado/a.ts", "x/privado/y/z.ts", "privado.ts"), [true, true, false]);
  });

  test('padrão terminado em "/" só casa com pastas', () => {
    assert.deepEqual(hidden("build/", "build/app.js", "pkg/build/app.js", "build", "docs/build"), [
      true,
      true,
      false,
      false,
    ]);
  });

  test("padrão com barra vale só a partir da raiz", () => {
    assert.deepEqual(hidden("docs/rascunhos", "docs/rascunhos/a.md", "docs/rascunhos", "x/docs/rascunhos/a.md"), [
      true,
      true,
      false,
    ]);
  });

  test("barra no início ancora um nome na raiz", () => {
    assert.deepEqual(hidden("/config.local.json", "config.local.json", "app/config.local.json"), [true, false]);
  });

  test("* casa com um trecho de nome, sem atravessar pastas", () => {
    assert.deepEqual(hidden("*.log", "erro.log", "logs/erro.log", "erro.log.txt"), [true, true, false]);
    assert.deepEqual(hidden("src/*.gen.ts", "src/a.gen.ts", "src/sub/a.gen.ts"), [true, false]);
  });

  test("? casa com exatamente um caractere", () => {
    assert.deepEqual(hidden("nota?.md", "nota1.md", "nota.md", "nota12.md"), [true, false, false]);
  });

  test("** atravessa qualquer número de pastas", () => {
    assert.deepEqual(hidden("**/gerado.ts", "gerado.ts", "a/gerado.ts", "a/b/gerado.ts"), [true, true, true]);
    assert.deepEqual(hidden("src/**/teste.ts", "src/teste.ts", "src/a/b/teste.ts", "lib/teste.ts"), [true, true, false]);
    assert.deepEqual(hidden("dados/**", "dados/a.csv", "dados/x/b.csv", "dados"), [true, true, false]);
  });

  test("os demais caracteres são texto literal, inclusive os especiais de expressão regular", () => {
    assert.deepEqual(hidden("a.b", "a.b", "aXb"), [true, false]);
    assert.deepEqual(hidden("arquivo(1).txt", "arquivo(1).txt", "arquivo1.txt"), [true, false]);
    assert.deepEqual(hidden("[abc].md", "[abc].md", "a.md"), [true, false]);
    assert.deepEqual(hidden("preco$+.txt", "preco$+.txt", "preco.txt"), [true, false]);
  });

  test("espaços no começo e no fim da linha são desconsiderados", () => {
    assert.deepEqual(hidden("   *.tmp   ", "a.tmp"), [true]);
  });
});

describe(".ciceroneignore: o que não é aceito", () => {
  test("negação não é aplicada e gera aviso", () => {
    const parsed = parseIgnoreFile("*.md\n!LEIAME.md\n");
    assert.equal(parsed.ignores("LEIAME.md"), true);
    assert.deepEqual(parsed.warnings, ['linha 2: negação ("!") não é aceita']);
  });

  test("padrão com curingas demais é recusado com aviso", () => {
    const pattern = "*a".repeat(MAX_IGNORE_WILDCARDS + 1);
    const parsed = parseIgnoreFile(pattern);
    assert.equal(parsed.ignores("aaaaaaaaaaaaaaaaaaaa"), false);
    assert.match(parsed.warnings[0] ?? "", /^linha 1: padrão com mais de \d+ curingas$/);
  });

  test("padrão longo demais é recusado com aviso", () => {
    const parsed = parseIgnoreFile("a".repeat(MAX_IGNORE_PATTERN_CHARS + 1));
    assert.match(parsed.warnings[0] ?? "", /^linha 1: padrão com mais de \d+ caracteres$/);
  });

  test("regras além do limite são desconsideradas com aviso", () => {
    const lines = Array.from({ length: MAX_IGNORE_RULES + 2 }, (_, index) => `arquivo-${index}.txt`);
    const parsed = parseIgnoreFile(lines.join("\n"));

    assert.equal(parsed.ignores(`arquivo-${MAX_IGNORE_RULES - 1}.txt`), true);
    assert.equal(parsed.ignores(`arquivo-${MAX_IGNORE_RULES}.txt`), false);
    assert.equal(parsed.warnings.length, 2);
  });

  test('linha só com "/" é recusada com aviso', () => {
    assert.deepEqual(parseIgnoreFile("/").warnings, ["linha 1: padrão vazio"]);
  });
});

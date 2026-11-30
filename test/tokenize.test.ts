import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { tokenize } from "../src/index/tokenize.ts";

describe("tokenize", () => {
  test("converte para minúsculas e separa na pontuação", () => {
    assert.deepEqual(tokenize("Foo.bar(baz)"), ["foo", "bar", "baz"]);
  });

  test("camelCase gera as partes e o identificador inteiro", () => {
    assert.deepEqual(tokenize("getUserName"), ["get", "user", "name", "getusername"]);
  });

  test("snake_case gera as partes e o identificador inteiro", () => {
    assert.deepEqual(tokenize("max_file_bytes"), ["max", "file", "bytes", "max_file_bytes"]);
  });

  test("sigla seguida de palavra é separada", () => {
    assert.deepEqual(tokenize("HTTPServer"), ["http", "server", "httpserver"]);
  });

  test("acentos são removidos", () => {
    assert.deepEqual(tokenize("função Índice"), ["funcao", "indice"]);
  });

  test("termos de um caractere são descartados", () => {
    assert.deepEqual(tokenize("a b xy i2"), ["xy", "i2"]);
  });

  test("palavras muito longas são descartadas", () => {
    assert.deepEqual(tokenize(`antes ${"x".repeat(65)} depois`), ["antes", "depois"]);
  });

  test("escrita sem maiúsculas e minúsculas vira um termo por palavra", () => {
    assert.deepEqual(tokenize("日本語"), ["日本語"]);
  });

  test("texto sem palavras não gera termos", () => {
    assert.deepEqual(tokenize("  ()  {} ;; "), []);
  });
});

import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { chunkByLines } from "../src/index/text.ts";
import { decodeText, splitLines } from "../src/workspace/text-file.ts";

describe("chunkByLines", () => {
  test("numera as linhas a partir de 1 e fecha o último trecho parcial", () => {
    assert.deepEqual(chunkByLines("a\nb\nc\nd\ne", 2), [
      { startLine: 1, endLine: 2, text: "a\nb" },
      { startLine: 3, endLine: 4, text: "c\nd" },
      { startLine: 5, endLine: 5, text: "e" },
    ]);
  });

  test("linhas em branco contam na numeração", () => {
    assert.deepEqual(chunkByLines("a\n\n\nb", 10), [{ startLine: 1, endLine: 4, text: "a\n\n\nb" }]);
  });

  test("texto vazio não gera trechos", () => {
    assert.deepEqual(chunkByLines("", 10), []);
  });
});

describe("splitLines", () => {
  test("a quebra de linha final não cria uma linha extra", () => {
    assert.deepEqual(splitLines("a\nb\n"), ["a", "b"]);
  });

  test("aceita quebras de linha do Windows", () => {
    assert.deepEqual(splitLines("a\r\nb\r\n"), ["a", "b"]);
  });
});

describe("decodeText", () => {
  test("decodifica UTF-8 e remove a marca de ordem de bytes", () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode("ação")]);
    assert.equal(decodeText(bytes), "ação");
  });

  test("recusa conteúdo com byte nulo", () => {
    assert.equal(decodeText(new Uint8Array([0x61, 0x00, 0x62])), undefined);
  });

  test("recusa bytes que não são UTF-8 válido", () => {
    assert.equal(decodeText(new Uint8Array([0x61, 0xff, 0xfe])), undefined);
  });
});

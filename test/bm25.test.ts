import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { Bm25Builder, rank } from "../src/index/bm25.ts";
import type { Bm25Index } from "../src/index/bm25.ts";

/** Monta um índice em que cada lista de termos é um trecho de uma linha. */
function indexOf(...documents: readonly (readonly string[])[]): Bm25Index {
  const builder = new Bm25Builder();
  documents.forEach((tokens, position) => {
    builder.add({ file: 0, startLine: position + 1, endLine: position + 1 }, tokens);
  });
  return builder.build();
}

describe("rank", () => {
  test("calcula a pontuação BM25 conferida à mão", () => {
    // 2 trechos, tamanhos 2 e 4, média 3. "beta" aparece 1 vez, só no primeiro.
    //   idf        = ln(1 + (2 - 1 + 0,5) / (1 + 0,5)) = ln 2
    //   normTamanho = 1 - 0,75 + 0,75 * (2 / 3)        = 0,75
    //   pontuação  = ln 2 * (1 * 2,2) / (1 + 1,2 * 0,75) = ln 2 * 2,2 / 1,9
    const index = indexOf(["alfa", "beta"], ["alfa", "alfa", "gama", "gama"]);
    const ranked = rank(index, ["beta"]);

    assert.equal(ranked.length, 1);
    assert.equal(ranked[0]?.chunk, 0);
    assert.ok(Math.abs((ranked[0]?.score ?? 0) - 0.8025914722273051) < 1e-12);
  });

  test("termo raro pesa mais que termo comum", () => {
    // Cada trecho contém um único termo da consulta, uma vez, e todos têm o mesmo tamanho.
    const index = indexOf(["comum", "x1"], ["comum", "x2"], ["comum", "x3"], ["raro", "x4"]);
    const [first] = rank(index, ["comum", "raro"]);
    assert.equal(first?.chunk, 3);
  });

  test("com a mesma frequência, o trecho mais curto vem primeiro", () => {
    const index = indexOf(["alvo", "x1", "x2", "x3", "x4", "x5"], ["alvo", "x1"]);
    assert.deepEqual(
      rank(index, ["alvo"]).map((item) => item.chunk),
      [1, 0],
    );
  });

  test("mais ocorrências do termo aumentam a pontuação", () => {
    const index = indexOf(["alvo", "alvo", "x1", "x2"], ["alvo", "x1", "x2", "x3"]);
    assert.deepEqual(
      rank(index, ["alvo"]).map((item) => item.chunk),
      [0, 1],
    );
  });

  test("termo repetido na consulta não conta duas vezes", () => {
    const index = indexOf(["alfa", "beta"], ["gama", "delta"]);
    assert.deepEqual(rank(index, ["beta", "beta"]), rank(index, ["beta"]));
  });

  test("empate é resolvido pela ordem de indexação", () => {
    const index = indexOf(["alvo", "x1"], ["alvo", "x2"], ["alvo", "x3"]);
    assert.deepEqual(
      rank(index, ["alvo"]).map((item) => item.chunk),
      [0, 1, 2],
    );
  });

  test("só devolve trechos que contêm algum termo da consulta", () => {
    const index = indexOf(["alfa"], ["beta"]);
    assert.deepEqual(rank(index, ["inexistente"]), []);
    assert.deepEqual(rank(index, []), []);
  });

  test("índice vazio não devolve nada", () => {
    assert.deepEqual(rank(indexOf(), ["alfa"]), []);
  });

  test("termos com nome de propriedade interna do JavaScript funcionam", () => {
    const index = indexOf(["constructor", "alfa"], ["__proto__", "beta"], ["tostring", "gama"]);
    assert.equal(rank(index, ["constructor"])[0]?.chunk, 0);
    assert.equal(rank(index, ["__proto__"])[0]?.chunk, 1);
    assert.equal(rank(index, ["tostring"])[0]?.chunk, 2);
    assert.deepEqual(rank(index, ["hasownproperty"]), []);
  });

  test("trecho sem termos não entra no índice", () => {
    const index = indexOf([], ["alfa"]);
    assert.equal(index.chunks.length, 1);
    assert.equal(index.chunks[0]?.startLine, 2);
  });
});

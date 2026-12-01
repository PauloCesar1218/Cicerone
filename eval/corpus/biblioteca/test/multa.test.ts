import assert from "node:assert/strict";
import { test } from "node:test";

import { calcularMulta, TETO_MULTA } from "../src/multa.ts";

const adulto = { id: 1, nome: "Ana", idade: 30, livrosEmMaos: 0, multaPendente: 0 };
const crianca = { id: 2, nome: "Bia", idade: 9, livrosEmMaos: 0, multaPendente: 0 };

test("cobra cinquenta centavos por dia de atraso", () => {
  assert.equal(calcularMulta(adulto, 4), 2);
});

test("a multa nunca passa do teto", () => {
  assert.equal(calcularMulta(adulto, 365), TETO_MULTA);
});

test("criança não paga multa", () => {
  assert.equal(calcularMulta(crianca, 10), 0);
});

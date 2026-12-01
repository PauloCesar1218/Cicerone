import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { MASKED_KEY, maskedToken, maskSecrets } from "../src/workspace/masking.ts";
import { FAKE_KEY, FAKE_TOKEN_VARIANTS, FAKE_TOKENS } from "./fake-tokens.ts";
import type { FakeTokenName } from "./fake-tokens.ts";

describe("mascaramento de tokens conhecidos", () => {
  for (const [name, token] of Object.entries(FAKE_TOKENS) as [FakeTokenName, string][]) {
    test(`mascara token ${name} e mantém o resto da linha`, () => {
      const masked = maskSecrets(`const chave = "${token}"; // fim`);
      assert.deepEqual(masked, { text: `const chave = "${maskedToken(name)}"; // fim`, count: 1 });
    });
  }

  for (const { name, token } of FAKE_TOKEN_VARIANTS) {
    test(`mascara a outra forma de token ${name}: ${token.slice(0, 11)}…`, () => {
      const masked = maskSecrets(`TOKEN=${token}`);
      assert.deepEqual(masked, { text: `TOKEN=${maskedToken(name)}`, count: 1 });
    });
  }

  test("mascara vários tokens na mesma linha", () => {
    const masked = maskSecrets(`${FAKE_TOKENS.GitHub} e ${FAKE_TOKENS.AWS} e ${FAKE_TOKENS.GitHub}`);
    assert.equal(masked.count, 3);
    assert.equal(masked.text, `${maskedToken("GitHub")} e ${maskedToken("AWS")} e ${maskedToken("GitHub")}`);
  });

  test("texto sem tokens volta idêntico", () => {
    const text = "export function soma(a: number, b: number) {\n  return a + b;\n}\n";
    assert.deepEqual(maskSecrets(text), { text, count: 0 });
  });

  test("não mascara o que só se parece com um token", () => {
    const lookalikes = [
      "sk-curto",
      "task_live_update_handler",
      `X${FAKE_TOKENS.AWS}Y`,
      "ghp_curto",
      "eyJsozinho",
      "AIzaCurto",
      "npm_install",
    ].join("\n");
    assert.deepEqual(maskSecrets(lookalikes), { text: lookalikes, count: 0 });
  });

  test("nunca muda o número de linhas nem o tipo de quebra de linha", () => {
    const text = [`a = "${FAKE_TOKENS.Stripe}"`, "", `b = "${FAKE_TOKENS.npm}"`, "fim"].join("\r\n") + "\r\n";
    const masked = maskSecrets(text);

    assert.equal(masked.text.split("\n").length, text.split("\n").length);
    assert.equal(masked.text, [`a = "${maskedToken("Stripe")}"`, "", `b = "${maskedToken("npm")}"`, "fim"].join("\r\n") + "\r\n");
  });
});

describe("mascaramento de chaves privadas", () => {
  test("mascara o corpo de uma chave, linha por linha, e mantém as linhas de início e fim", () => {
    const text = ["antes", FAKE_KEY.begin, ...FAKE_KEY.body, FAKE_KEY.end, "depois"].join("\n");
    const masked = maskSecrets(text);

    assert.equal(masked.count, 1);
    assert.deepEqual(masked.text.split("\n"), [
      "antes",
      FAKE_KEY.begin,
      MASKED_KEY,
      MASKED_KEY,
      MASKED_KEY,
      FAKE_KEY.end,
      "depois",
    ]);
  });

  test("mascara uma chave escrita em uma linha só, como dentro de JSON", () => {
    const line = `{"chave": "${FAKE_KEY.begin}\\n${FAKE_KEY.body.join("\\n")}\\n${FAKE_KEY.end}\\n"}`;
    const masked = maskSecrets(line);

    assert.equal(masked.count, 1);
    assert.equal(masked.text, `{"chave": "${FAKE_KEY.begin}${MASKED_KEY}${FAKE_KEY.end}\\n"}`);
  });

  test("chave sem linha de fim é mascarada até o fim do arquivo", () => {
    const masked = maskSecrets([FAKE_KEY.begin, ...FAKE_KEY.body, "ultima linha"].join("\n"));
    assert.deepEqual(masked.text.split("\n"), [FAKE_KEY.begin, MASKED_KEY, MASKED_KEY, MASKED_KEY, MASKED_KEY]);
  });

  test("depois do fim da chave, o texto volta a aparecer e tokens continuam mascarados", () => {
    const text = [FAKE_KEY.begin, FAKE_KEY.body[0], FAKE_KEY.end, `t = ${FAKE_TOKENS.GitHub}`].join("\n");
    const masked = maskSecrets(text);

    assert.equal(masked.count, 2);
    assert.equal(masked.text.split("\n")[3], `t = ${maskedToken("GitHub")}`);
  });

  test("dentro de uma chave, o fim de linha do Windows é preservado", () => {
    const text = [FAKE_KEY.begin, ...FAKE_KEY.body, FAKE_KEY.end, "depois"].join("\r\n");
    const masked = maskSecrets(text);

    assert.equal(
      masked.text,
      [FAKE_KEY.begin, MASKED_KEY, MASKED_KEY, MASKED_KEY, FAKE_KEY.end, "depois"].join("\r\n"),
    );
  });

  test("chave pública não é mascarada", () => {
    const dashes = "-".repeat(5);
    const text = [`${dashes}BEGIN PUBLIC KEY${dashes}`, "MIIBIjANBgkq", `${dashes}END PUBLIC KEY${dashes}`].join("\n");
    assert.deepEqual(maskSecrets(text), { text, count: 0 });
  });
});

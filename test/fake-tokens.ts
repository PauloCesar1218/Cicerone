// Tokens falsos para os testes de mascaramento.
//
// Cada um é montado por partes, para que o texto completo de um token nunca
// apareça escrito neste repositório: verificadores de segredos de serviços
// como o GitHub bloqueariam o envio de um arquivo que contivesse um.

export const FAKE_TOKENS = {
  Anthropic: ["sk", "ant", "a1B2".repeat(8)].join("-"),
  OpenAI: ["sk", "Zx9".repeat(16)].join("-"),
  GitHub: ["ghp", "A1b2C3".repeat(6)].join("_"),
  AWS: "AKIA" + "ABCDEFGH" + "12345678",
  Slack: ["xoxb", "123456789012", "abcdefABCDEF"].join("-"),
  Stripe: ["sk", "live", "a1B2c3D4".repeat(3)].join("_"),
  Google: "AIza" + "Sy".repeat(17) + "A",
  npm: ["npm", "a1B2c3".repeat(6)].join("_"),
  JWT: ["eyJ" + "hbGciOiJIUzI1NiJ9", "eyJ" + "zdWIiOiIxMjM0NTY3ODkwIn0", "dozjgNryP4J3jVmNHl0w5N"].join("."),
} as const;

export type FakeTokenName = keyof typeof FAKE_TOKENS;

/** Outros formatos reconhecidos, mascarados com o mesmo nome de um dos acima. */
export const FAKE_TOKEN_VARIANTS: readonly { readonly name: FakeTokenName; readonly token: string }[] = [
  { name: "OpenAI", token: ["sk", "proj", "Zx9".repeat(16)].join("-") },
  { name: "GitHub", token: ["github", "pat", "A1b2C3".repeat(8)].join("_") },
  { name: "AWS", token: "ASIA" + "ZYXWVUTS" + "87654321" },
  { name: "Stripe", token: ["rk", "test", "a1B2c3D4".repeat(3)].join("_") },
];

const DASHES = "-".repeat(5);

/** Linhas de início e fim de uma chave privada, e um corpo falso. */
export const FAKE_KEY = {
  begin: `${DASHES}BEGIN RSA PRIVATE KEY${DASHES}`,
  end: `${DASHES}END RSA PRIVATE KEY${DASHES}`,
  body: ["MIIEpAIBAAKCAQEA" + "x".repeat(40), "y".repeat(56), "z".repeat(24) + "=="],
} as const;

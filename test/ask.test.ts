import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import type { ModelTurn } from "../src/agent/model.ts";
import { run, TOOL_ROOT } from "../src/cli/run.ts";
import type { Dependencies } from "../src/cli/run.ts";
import { answer, ScriptedModel, toolUse, turn } from "./agent-helpers.ts";
import { makeTempDir, numberedLines, snapshot, writeTree } from "./helpers.ts";

const execFileAsync = promisify(execFile);

// Ponta a ponta: o comando ask inicia o servidor MCP real como outro processo
// e roda o laço real. Só o modelo é falso, seguindo um roteiro.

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

/** Variáveis observadas nos testes do arquivo .env: as três da API e uma qualquer. */
const OBSERVED = ["ANTHROPIC_API_KEY", "CICERONE_MODEL", "CICERONE_EFFORT", "OUTRA_VARIAVEL"] as const;
type Observed = Partial<Record<(typeof OBSERVED)[number], string>>;

function observeEnvironment(): Observed {
  const observed: Observed = {};
  for (const name of OBSERVED) {
    const value = process.env[name];
    if (value !== undefined) observed[name] = value;
  }
  return observed;
}

interface AskResult {
  readonly code: number;
  readonly out: string;
  readonly err: string;
  readonly model: ScriptedModel;
  /** Variáveis observadas no momento em que o modelo foi criado. */
  readonly environment: Observed;
}

/** Roda o comando com o modelo falso dado. `toolRoot` é a pasta que o comando trata como a do Cicerone. */
async function runAsk(
  model: ScriptedModel,
  toolRoot: string | undefined,
  argv: readonly string[],
): Promise<AskResult> {
  let environment: Observed = {};
  const dependencies: Dependencies = {
    createModel: async () => {
      environment = observeEnvironment();
      return model;
    },
    serverStderr: "ignore",
    toolRoot,
    loadClientScript: async () => "",
    serveUntilStopped: async () => {},
  };
  const out: string[] = [];
  const err: string[] = [];
  const code = await run(argv, { out: (line) => out.push(line), err: (line) => err.push(line) }, dependencies);
  return { code, out: out.join("\n"), err: err.join("\n"), model, environment };
}

function askWith(toolRoot: string | undefined, script: readonly ModelTurn[], ...argv: string[]): Promise<AskResult> {
  return runAsk(new ScriptedModel(script), toolRoot, argv);
}

function ask(script: readonly ModelTurn[], ...argv: string[]): Promise<AskResult> {
  return askWith(undefined, script, ...argv);
}

describe("comando ask", () => {
  test("mostra a resposta com as citações separadas em verificada, não lida e inválida", async (t) => {
    const { repo, cacheDir } = await setup(t);
    const before = await snapshot(repo);

    const result = await ask(
      [
        turn([toolUse("c1", "search", { query: "calcularJurosCompostos" })]),
        turn([toolUse("c2", "read", { path: "src/pagamento.ts", start_line: 44, end_line: 46 })]),
        turn([
          answer("c3", {
            abstain: false,
            claims: [
              {
                text: "Os juros compostos são calculados em calcularJurosCompostos.",
                citations: [
                  { path: "nao-existe.ts", start_line: 1, end_line: 3 },
                  { path: "README.md", start_line: 1, end_line: 1 },
                  { path: "src/pagamento.ts", start_line: 45, end_line: 45 },
                  { path: "src/pagamento.ts", start_line: 58, end_line: 70 },
                ],
              },
              {
                text: "O projeto é só um exemplo.",
                citations: [{ path: "README.md", start_line: 1, end_line: 1 }],
              },
            ],
          }),
        ]),
      ],
      "ask",
      repo,
      "Onde",
      "os juros são calculados?",
      "--cache-dir",
      cacheDir,
    );

    assert.equal(result.err, "");
    assert.equal(result.code, 0);
    // O README existe, mas nunca foi lido; o arquivo de pagamento tem 60 linhas.
    const lines = result.out.split("\n");
    // As etapas vêm antes da resposta, na ordem em que aconteceram.
    assert.deepEqual(lines.slice(0, 5), [
      "Pergunta: Onde os juros são calculados?",
      "",
      "Etapas:",
      `  Rodada 1: search {"query":"calcularJurosCompostos"} [executada]`,
      `  Rodada 2: read {"path":"src/pagamento.ts","start_line":44,"end_line":46} [executada]`,
    ]);
    assert.match(lines[5] ?? "", /^ {2}Rodada 3: responder \{"abstain":false,.*… \[resposta final\]$/);
    assert.deepEqual(lines.slice(6), [
      "",
      "Resposta:",
      "1. Os juros compostos são calculados em calcularJurosCompostos.",
      "   verificada: src/pagamento.ts:45-45 (1 de 1 linha(s) entregue(s) ao modelo)",
      "   não lida: README.md:1-1 (0 de 1 linha(s) entregue(s) ao modelo)",
      "   inválida: nao-existe.ts:1-3 (caminho não verificável pelas ferramentas)",
      "   inválida: src/pagamento.ts:58-70 (o arquivo tem 60 linha(s))",
      "",
      "Afirmações descartadas por não terem citação verificada: 1",
      "- O projeto é só um exemplo.",
      "   não lida: README.md:1-1 (0 de 1 linha(s) entregue(s) ao modelo)",
      "",
      "Citações: 1 verificada, 2 não lidas, 2 inválidas. Verificada: arquivo e linhas existem no disco e pelo menos 80% das linhas citadas foram entregues ao modelo. É um filtro: não prova que as linhas sustentam a afirmação.",
      "",
      "Livro de evidências: 3 linha(s) entregue(s) ao modelo, em 1 arquivo(s).",
      "Rodadas: 3 de 8 | Tokens: 300 de entrada, 60 de saída",
    ]);
    assert.deepEqual(await snapshot(repo), before);
  });

  test("com o servidor real, 80% das linhas lidas verifica a citação e menos que isso não", async (t) => {
    const { repo, cacheDir } = await setup(t);
    const result = await ask(
      [
        // Oito linhas entregues: 41 a 48.
        turn([toolUse("c1", "read", { path: "src/pagamento.ts", start_line: 41, end_line: 48 })]),
        turn([
          answer("c2", {
            abstain: false,
            claims: [
              { text: "Dez linhas citadas.", citations: [{ path: "src/pagamento.ts", start_line: 41, end_line: 50 }] },
              { text: "Onze linhas citadas.", citations: [{ path: "src/pagamento.ts", start_line: 41, end_line: 51 }] },
            ],
          }),
        ]),
      ],
      "ask",
      repo,
      "pergunta",
      "--cache-dir",
      cacheDir,
    );

    assert.match(result.out, / {3}verificada: src\/pagamento\.ts:41-50 \(8 de 10 linha\(s\) entregue\(s\) ao modelo\)/);
    assert.match(result.out, / {3}não lida: src\/pagamento\.ts:41-51 \(8 de 11 linha\(s\) entregue\(s\) ao modelo\)/);
  });

  test("a validação olha o disco depois da resposta: linhas lidas que deixaram de existir são inválidas", async (t) => {
    const { repo, cacheDir } = await setup(t);
    const model = new ScriptedModel([
      turn([toolUse("c1", "read", { path: "src/pagamento.ts", start_line: 40, end_line: 50 })]),
      turn([
        answer("c2", {
          abstain: false,
          claims: [{ text: "Afirmação.", citations: [{ path: "src/pagamento.ts", start_line: 45, end_line: 45 }] }],
        }),
      ]),
    ]);
    // Entre a leitura e a resposta, o arquivo é encurtado para 10 linhas.
    model.beforeTurn = async (turnNumber) => {
      if (turnNumber === 2) await writeFile(path.join(repo, "src", "pagamento.ts"), numberedLines(10));
    };

    const result = await runAsk(model, undefined, ["ask", repo, "pergunta", "--cache-dir", cacheDir]);

    assert.match(result.out, /^Abstenção: Nenhuma afirmação da resposta tinha citação verificada\./m);
    assert.match(result.out, / {3}inválida: src\/pagamento\.ts:45-45 \(o arquivo tem 10 linha\(s\)\)/);
    // A linha consta no livro de evidências, mas isso não basta.
    assert.match(result.out, /Livro de evidências: 11 linha\(s\) entregue\(s\) ao modelo/);
  });

  test("o modelo recebe os resultados reais das ferramentas do servidor", async (t) => {
    const { repo, cacheDir } = await setup(t);
    const result = await ask(
      [
        turn([toolUse("c1", "read", { path: "src/pagamento.ts", start_line: 45, end_line: 45 })]),
        turn([answer("c2", { abstain: true, claims: [] })]),
      ],
      "ask",
      repo,
      "pergunta",
      "--cache-dir",
      cacheDir,
    );

    const content = result.model.requests[1]?.messages.at(-1)?.content;
    assert.deepEqual(content, [
      {
        type: "tool_result",
        tool_use_id: "c1",
        content: "src/pagamento.ts, linhas 45-45 de 60\n45 | export function calcularJurosCompostos() {}",
      },
    ]);
  });

  test("mostra a abstenção e o motivo", async (t) => {
    const { repo, cacheDir } = await setup(t);
    const result = await ask(
      [turn([answer("c1", { abstain: true, reason: "O repositório não trata de impostos.", claims: [] })])],
      "ask",
      repo,
      "Como os impostos são calculados?",
      "--cache-dir",
      cacheDir,
    );

    assert.equal(result.code, 0);
    assert.match(result.out, /Abstenção: O repositório não trata de impostos\./);
    assert.doesNotMatch(result.out, /Resposta:/);
  });

  test("aplica os limites passados na linha de comando", async (t) => {
    const { repo, cacheDir } = await setup(t);
    const result = await ask(
      [
        turn([toolUse("c1", "list", {}), toolUse("c2", "read", { path: "README.md" })]),
        turn([toolUse("c3", "list", {})]),
      ],
      "ask",
      repo,
      "pergunta",
      "--cache-dir",
      cacheDir,
      "--max-steps",
      "2",
      "--max-parallel",
      "1",
      "--max-round-chars",
      "5000",
    );

    assert.match(result.out, /Abstenção: O limite de 2 rodadas foi atingido/);
    assert.match(result.out, /Rodada 1: read \{"path":"README\.md"\} \[não executada: limite de chamadas por rodada\]/);
    assert.match(result.out, /Rodadas: 2 de 2 /);
    assert.match(result.model.requests[0]?.system ?? "", /5000 caracteres/);
  });

  test("falha com código 1 quando o repositório não existe, sem chamar o modelo", async (t) => {
    const { repo, cacheDir } = await setup(t);
    const result = await ask([], "ask", `${repo}-inexistente`, "pergunta", "--cache-dir", cacheDir);

    assert.equal(result.code, 1);
    assert.match(result.err, /Erro: Não foi possível abrir a raiz do repositório/);
    assert.equal(result.model.requests.length, 0);
  });

  test("uso incorreto devolve código 2 e a ajuda", async (t) => {
    // Repositório e cache temporários mesmo aqui, onde o comando deve parar antes de
    // usá-los: se a validação falhar um dia, o teste não escreve fora da pasta temporária.
    const { repo, cacheDir } = await setup(t);
    for (const argv of [
      ["ask", repo, "--cache-dir", cacheDir],
      ["ask", repo, "pergunta", "--cache-dir", cacheDir, "--max-steps", "0"],
      ["ask", repo, "pergunta", "--cache-dir", cacheDir, "--max-parallel", "muitas"],
    ]) {
      const result = await ask([], ...argv);
      assert.equal(result.code, 2, argv.join(" "));
      assert.match(result.err, /Uso:/);
    }
  });
});

describe("comando ask: arquivo .env", () => {
  const ABSTAIN = [turn([answer("c1", { abstain: true, claims: [] })])];
  const SECRET = "chave-de-teste";

  /**
   * Cria a pasta do Cicerone ao lado do repositório analisado e limpa as
   * variáveis observadas, que voltam ao valor original no fim do teste.
   */
  async function setupEnv(t: TestContext): Promise<{ repo: string; cacheDir: string; toolDir: string }> {
    const fixture = await setup(t);
    const toolDir = path.join(path.dirname(fixture.repo), "cicerone");
    await mkdir(toolDir);
    for (const name of OBSERVED) {
      const previous = process.env[name];
      delete process.env[name];
      t.after(() => {
        if (previous === undefined) delete process.env[name];
        else process.env[name] = previous;
      });
    }
    return { ...fixture, toolDir };
  }

  function askAbout(toolRoot: string, repo: string, cacheDir: string): Promise<AskResult> {
    return askWith(toolRoot, ABSTAIN, "ask", repo, "pergunta", "--cache-dir", cacheDir);
  }

  test("a pasta do Cicerone vem do local do código, qualquer que seja a pasta atual", async (t) => {
    const projectRoot = path.resolve(fileURLToPath(new URL("../", import.meta.url)));
    assert.equal(TOOL_ROOT, projectRoot);

    // Os testes rodam a partir da pasta do Cicerone, onde "pasta do código" e
    // "pasta atual" coincidem. Por isso o valor é conferido também em um processo iniciado em outra pasta.
    const elsewhere = await makeTempDir(t);
    const moduleUrl = new URL("../src/cli/run.ts", import.meta.url).href;
    const { stdout } = await execFileAsync(
      process.execPath,
      ["--input-type=module", "--eval", `import { TOOL_ROOT } from ${JSON.stringify(moduleUrl)}; console.log(TOOL_ROOT);`],
      { cwd: elsewhere },
    );
    assert.equal(stdout.trim(), projectRoot);
  });

  test("lê do .env do Cicerone só a configuração da API", async (t) => {
    const { repo, cacheDir, toolDir } = await setupEnv(t);
    await writeFile(
      path.join(toolDir, ".env"),
      `ANTHROPIC_API_KEY=${SECRET}\nCICERONE_MODEL=modelo-de-teste\nCICERONE_EFFORT=low\nOUTRA_VARIAVEL=nao-deve-entrar\n`,
    );

    const result = await askAbout(toolDir, repo, cacheDir);

    assert.equal(result.code, 0);
    assert.equal(result.err, "");
    assert.deepEqual(result.environment, {
      ANTHROPIC_API_KEY: SECRET,
      CICERONE_MODEL: "modelo-de-teste",
      CICERONE_EFFORT: "low",
    });
    assert.doesNotMatch(result.out, new RegExp(SECRET));
  });

  test("uma variável já definida no ambiente prevalece sobre a do arquivo", async (t) => {
    const { repo, cacheDir, toolDir } = await setupEnv(t);
    await writeFile(path.join(toolDir, ".env"), `ANTHROPIC_API_KEY=${SECRET}\nCICERONE_MODEL=do-arquivo\n`);
    process.env["CICERONE_MODEL"] = "do-ambiente";

    const result = await askAbout(toolDir, repo, cacheDir);

    assert.deepEqual(result.environment, { ANTHROPIC_API_KEY: SECRET, CICERONE_MODEL: "do-ambiente" });
  });

  test("chave deixada em branco no arquivo não define a variável", async (t) => {
    const { repo, cacheDir, toolDir } = await setupEnv(t);
    await writeFile(path.join(toolDir, ".env"), "ANTHROPIC_API_KEY=\n");

    const result = await askAbout(toolDir, repo, cacheDir);

    assert.deepEqual(result.environment, {});
  });

  test("nunca lê o .env de outro repositório, nem quando ele é a pasta atual", async (t) => {
    const { repo, cacheDir, toolDir } = await setupEnv(t);
    // Os dois arquivos existem. Só o do Cicerone pode ser lido.
    await writeFile(path.join(toolDir, ".env"), "CICERONE_MODEL=modelo-do-cicerone\n");
    await writeFile(path.join(repo, ".env"), "ANTHROPIC_API_KEY=do-repositorio\nCICERONE_EFFORT=max\n");
    const previous = process.cwd();
    process.chdir(repo);
    t.after(() => process.chdir(previous));

    const result = await askWith(toolDir, ABSTAIN, "ask", ".", "pergunta", "--cache-dir", cacheDir);

    assert.equal(result.code, 0);
    assert.equal(result.err, "");
    assert.deepEqual(result.environment, { CICERONE_MODEL: "modelo-do-cicerone" });
  });

  test("quando o repositório analisado é exatamente a pasta do Cicerone, lê a configuração e não expõe o arquivo", async (t) => {
    const { repo, cacheDir } = await setupEnv(t);
    await writeFile(path.join(repo, ".env"), `ANTHROPIC_API_KEY=${SECRET}\n`);

    // O modelo tenta alcançar o arquivo por todas as ferramentas.
    const result = await askWith(
      repo,
      [
        turn([
          toolUse("c1", "list", {}),
          toolUse("c2", "read", { path: ".env" }),
          toolUse("c3", "grep", { pattern: "chave-de-\\w+" }),
          toolUse("c4", "search", { query: "ANTHROPIC_API_KEY" }),
        ]),
        turn([answer("c5", { abstain: true, claims: [] })]),
      ],
      "ask",
      repo,
      "pergunta",
      "--cache-dir",
      cacheDir,
    );

    assert.equal(result.code, 0);
    assert.equal(result.err, "");
    assert.deepEqual(result.environment, { ANTHROPIC_API_KEY: SECRET });

    const received = result.model.requests[1]?.messages.at(-1)?.content;
    assert.ok(Array.isArray(received));
    const texts = received.map((block) => String((block as { content?: unknown }).content));
    assert.equal(texts.length, 4);
    assert.doesNotMatch(texts[0] ?? "", /\.env/);
    assert.match(texts[1] ?? "", /^Caminho indisponível/);
    assert.match(texts[2] ?? "", /^Nenhuma linha encontrada/);
    assert.match(texts[3] ?? "", /^Nenhum trecho encontrado/);
    // O valor da chave não aparece em nada do que o modelo recebeu nem na saída do comando.
    assert.doesNotMatch(JSON.stringify(result.model.requests), new RegExp(SECRET));
    assert.doesNotMatch(result.out, new RegExp(SECRET));
  });

  test("não lê o .env do Cicerone quando ele fica dentro de outro repositório analisado, e avisa", async (t) => {
    const { repo, cacheDir } = await setupEnv(t);
    // O Cicerone instalado em uma subpasta do repositório analisado.
    const nested = path.join(repo, "ferramentas", "cicerone");
    await mkdir(nested, { recursive: true });
    await writeFile(path.join(nested, ".env"), `ANTHROPIC_API_KEY=${SECRET}\n`);

    const result = await askAbout(nested, repo, cacheDir);

    assert.equal(result.code, 0);
    assert.deepEqual(result.environment, {});
    assert.match(result.err, /^Aviso: o arquivo \.env do Cicerone fica dentro do repositório analisado e não foi lido\./);
    assert.doesNotMatch(result.err, new RegExp(SECRET));
  });

  test("a recusa vale quando o .env do Cicerone é um link para o .env de outro repositório", async (t) => {
    const { repo, cacheDir, toolDir } = await setupEnv(t);
    await writeFile(path.join(repo, ".env"), `ANTHROPIC_API_KEY=${SECRET}\n`);
    await symlink(path.join(repo, ".env"), path.join(toolDir, ".env"));

    const result = await askAbout(toolDir, repo, cacheDir);

    assert.deepEqual(result.environment, {});
    assert.match(result.err, /^Aviso: /);
  });

  test("sem arquivo .env, segue com o ambiente que já existe, sem aviso", async (t) => {
    const { repo, cacheDir, toolDir } = await setupEnv(t);
    process.env["ANTHROPIC_API_KEY"] = "do-ambiente";

    const result = await askAbout(toolDir, repo, cacheDir);

    assert.equal(result.err, "");
    assert.deepEqual(result.environment, { ANTHROPIC_API_KEY: "do-ambiente" });
  });
});

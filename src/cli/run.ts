import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, parseEnv } from "node:util";

import type { CheckedClaim } from "../agent/answer.ts";
import type { AgentLimits } from "../agent/limits.ts";
import type { AgentRun, StepRecord } from "../agent/loop.ts";
import { createOfflineModel, OFFLINE_NOTICE } from "../agent/offline-model.ts";
import { answerQuestion, isStrategy, STRATEGIES, STRATEGY_LABELS } from "../agent/strategy.ts";
import type { Strategy } from "../agent/strategy.ts";
import { evaluateAnswers } from "../eval/answers.ts";
import type { AnswerScore, AnswersReport } from "../eval/answers.ts";
import { loadGabarito } from "../eval/gabarito.ts";
import { evaluateLexical } from "../eval/lexical.ts";
import type { LexicalReport } from "../eval/lexical.ts";
import { connectToolHost, serverProcessTransport } from "../agent/mcp-host.ts";
import type { McpToolHost } from "../agent/mcp-host.ts";
import type { ModelClient } from "../agent/model.ts";
import {
  CALL_STATUS_LABELS,
  CITATION_STATES,
  citationCounts,
  citationDetail,
  COVERAGE_RULE,
  formatCitation,
  inputPreview,
  ledgerSize,
  stepTitle,
  usageLine,
} from "../presentation.ts";
import { buildIndex } from "../index/indexer.ts";
import type { IndexReport } from "../index/indexer.ts";
import { matchingLines, searchIndex } from "../index/search.ts";
import type { SearchHit, SearchOutcome } from "../index/search.ts";
import type { IndexSettings } from "../index/settings.ts";
import { toResultEvent, toStepEvent } from "../web/events.ts";
import { closeServer, createWebServer, DEFAULT_PORT, listenLocally } from "../web/server.ts";
import { resolveLinks } from "../workspace/confinement.ts";
import { Workspace } from "../workspace/workspace.ts";

export interface Output {
  out(line: string): void;
  err(line: string): void;
}

/**
 * Pasta onde o Cicerone está instalado. Vem do local deste arquivo de código,
 * e não da pasta atual.
 */
export const TOOL_ROOT = path.resolve(fileURLToPath(new URL("../../", import.meta.url)));

/**
 * Únicas variáveis aproveitadas do arquivo .env do Cicerone: a configuração da
 * API do modelo. Qualquer outra linha do arquivo é ignorada.
 */
export const API_CONFIGURATION_VARIABLES = ["ANTHROPIC_API_KEY", "CICERONE_MODEL", "CICERONE_EFFORT"] as const;

/** O que a linha de comando recebe de fora. Os testes trocam o modelo real por um falso. */
export interface Dependencies {
  createModel(): Promise<ModelClient>;
  /** Para onde vai a saída de erro do servidor MCP iniciado pelo comando ask. */
  readonly serverStderr: "inherit" | "ignore";
  /** Pasta do Cicerone, de onde o arquivo .env é lido. `undefined` para não ler nenhum. */
  readonly toolRoot: string | undefined;
  /** Script da página web, já compilado para JavaScript. */
  loadClientScript(): Promise<string>;
  /** Mantém o comando web no ar. O servidor é encerrado quando ela termina. */
  serveUntilStopped(url: string): Promise<void>;
}

const defaultDependencies: Dependencies = {
  async createModel() {
    // Importado só aqui: index e search nunca carregam o SDK do modelo.
    const { createAnthropicModel } = await import("../agent/anthropic.ts");
    return createAnthropicModel();
  },
  serverStderr: "inherit",
  toolRoot: TOOL_ROOT,
  async loadClientScript() {
    try {
      return await readFile(path.join(TOOL_ROOT, "dist", "web", "client.js"), "utf8");
    } catch {
      throw new Error("A página web ainda não foi compilada. Execute: npm run build:web");
    }
  },
  serveUntilStopped() {
    return new Promise((resolve) => {
      process.once("SIGINT", () => resolve());
      process.once("SIGTERM", () => resolve());
    });
  },
};

const USAGE = [
  "Uso:",
  "  node src/cli.ts index <repositório> [opções]",
  "  node src/cli.ts search <repositório> <consulta> [opções]",
  "  node src/cli.ts ask <repositório> <pergunta> [opções]",
  "  node src/cli.ts web <repositório> [opções]",
  "  node src/cli.ts eval lexical [opções]",
  "  node src/cli.ts eval answers [opções]",
  "",
  "Opções de ask, web e eval answers:",
  "  --strategy <nome>       agent (padrão): o modelo decide as consultas;",
  "                          rag: linha de base, com uma busca fixa e uma só chamada ao modelo",
  "  --offline               sem modelo de linguagem: respostas escolhidas por regras fixas,",
  "                          para demonstração e avaliação sem chave de API",
  "",
  "Opções de eval (avaliação com o gabarito e o repositório de exemplo do projeto):",
  "  --gabarito <arquivo>    outro arquivo de gabarito",
  "  --limit <n>             em eval lexical: trechos considerados por pergunta; padrão 5",
  "",
  "Opções de web (página local, servida apenas em 127.0.0.1; aceita também as opções de ask):",
  "  --port <n>              porta da página; padrão 4747",
  "",
  "Opções de ask (usa a API do modelo; index e search não usam):",
  "  --max-steps <n>         rodadas do modelo por pergunta",
  "  --max-parallel <n>      chamadas de ferramenta executadas por rodada",
  "  --max-round-chars <n>   caracteres de resultados de ferramenta por rodada",
  "",
  "Opções de index:",
  "  --max-files <n>         quantidade máxima de arquivos indexados",
  "  --max-file-bytes <n>    tamanho máximo de cada arquivo, em bytes",
  "  --max-total-bytes <n>   soma máxima do conteúdo indexado, em bytes",
  "",
  "Opções de search:",
  "  --limit <n>             quantidade máxima de trechos devolvidos",
  "",
  "Opções comuns:",
  "  --cache-dir <pasta>     pasta do cache; precisa ficar fora do repositório analisado",
  "  -h, --help              mostra esta ajuda",
].join("\n");

const PREVIEW_LINES = 3;
const PREVIEW_WIDTH = 160;

/** Erro de uso da linha de comando: a saída inclui a ajuda e o código de saída é 2. */
class UsageError extends Error {}

type Flags = ReturnType<typeof parse>["values"];

/** Executa um comando e devolve o código de saída: 0 sucesso, 1 erro, 2 uso incorreto. */
export async function run(
  argv: readonly string[],
  output: Output,
  dependencies: Dependencies = defaultDependencies,
): Promise<number> {
  try {
    return await dispatch(argv, output, dependencies);
  } catch (error) {
    if (error instanceof UsageError) {
      output.err(error.message);
      output.err("");
      output.err(USAGE);
      return 2;
    }
    output.err(`Erro: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

async function dispatch(
  argv: readonly string[],
  output: Output,
  dependencies: Dependencies,
): Promise<number> {
  const { values, positionals } = parse(argv);
  if (values.help === true) {
    output.out(USAGE);
    return 0;
  }

  const [command, repository, ...rest] = positionals;

  if (command === "index" && repository !== undefined && rest.length === 0) {
    const settings = settingsFrom(values);
    const workspace = await Workspace.open(repository);
    const report = await buildIndex(workspace, { settings, cacheDir: values["cache-dir"] });
    printIndexReport(workspace.root, report, output);
    return 0;
  }

  if (command === "search" && repository !== undefined && rest.length > 0) {
    const limit = positiveInteger(values.limit, "--limit");
    const query = rest.join(" ");
    const workspace = await Workspace.open(repository);
    const outcome = await searchIndex(workspace, query, { limit, cacheDir: values["cache-dir"] });
    printSearchOutcome(query, outcome, output);
    return 0;
  }

  if (command === "ask" && repository !== undefined && rest.length > 0) {
    const limits = limitsFrom(values);
    const question = rest.join(" ");
    // Conferida aqui para o erro aparecer antes de iniciar o servidor e o modelo.
    const strategy = strategyFrom(values.strategy);
    const workspace = await Workspace.open(repository);
    const model = await modelFor(values, dependencies, workspace, output);
    const tools = await connectTools(workspace, values, dependencies);
    try {
      // As etapas aparecem à medida que acontecem; a resposta vem depois delas.
      output.out(`Pergunta: ${question}`);
      if (strategy !== "agent") output.out(`Estratégia: ${STRATEGY_LABELS[strategy]}`);
      output.out("");
      output.out("Etapas:");
      const result = await answerQuestion(strategy, {
        question,
        model,
        tools,
        limits,
        onStep: (step) => printStep(step, output),
      });
      output.out("");
      printAgentResult(result, output);
    } finally {
      await tools.close();
    }
    return 0;
  }

  if (command === "web" && repository !== undefined && rest.length === 0) {
    const limits = limitsFrom(values);
    const port = portFrom(values.port);
    const defaultStrategy = strategyFrom(values.strategy);
    const offline = values.offline === true;
    const workspace = await Workspace.open(repository);
    if (!offline) await loadApiConfiguration(dependencies.toolRoot, workspace, output);
    const clientScript = await dependencies.loadClientScript();

    // Cada pergunta usa um servidor MCP novo, que valida o índice ao iniciar.
    const connect = (): Promise<McpToolHost> => connectTools(workspace, values, dependencies);
    // Falha já na inicialização se o servidor de ferramentas não puder subir.
    await (await connect()).close();

    let model: ModelClient | undefined = offline ? createOfflineModel() : undefined;
    const server = createWebServer({
      repository: workspace.root,
      clientScript,
      defaultStrategy,
      notice: offline ? OFFLINE_NOTICE : "",
      async ask(question, strategy, emit) {
        // O modelo só é criado na primeira pergunta: a página abre mesmo sem chave de API.
        model ??= await dependencies.createModel();
        const tools = await connect();
        try {
          const result = await answerQuestion(strategy, {
            question,
            model,
            tools,
            limits,
            onStep: (step) => emit(toStepEvent(step)),
          });
          emit(toResultEvent(result));
        } finally {
          await tools.close();
        }
      },
    });

    const url = await listenLocally(server, port);
    try {
      output.out(`Cicerone no ar em ${url}`);
      if (offline) output.out(OFFLINE_NOTICE);
      output.out(`Repositório analisado: ${workspace.root}`);
      output.out("A página só atende nesta máquina. Pressione Ctrl+C para encerrar.");
      await dependencies.serveUntilStopped(url);
    } finally {
      await closeServer(server);
    }
    return 0;
  }

  if (command === "eval" && (repository === "lexical" || repository === "answers") && rest.length === 0) {
    const gabarito = await loadGabarito(values.gabarito);
    output.out(`Gabarito: ${gabarito.questions.length} perguntas sobre ${gabarito.corpusRoot}`);

    if (repository === "lexical") {
      const k = positiveInteger(values.limit, "--limit");
      printLexicalReport(await evaluateLexical(gabarito, { cacheDir: values["cache-dir"], k }), output);
      return 0;
    }

    const limits = limitsFrom(values);
    const strategy = strategyFrom(values.strategy);
    const workspace = await Workspace.open(gabarito.corpusRoot);
    const model = await modelFor(values, dependencies, workspace, output);
    const tools = await connectTools(workspace, values, dependencies);
    try {
      output.out(`Estratégia: ${STRATEGY_LABELS[strategy]}`);
      output.out("");
      const report = await evaluateAnswers({
        gabarito,
        strategy,
        model,
        tools,
        limits,
        onScore: (score) => output.out(formatScore(score)),
      });
      output.out("");
      printAnswersReport(report, output);
    } finally {
      await tools.close();
    }
    return 0;
  }

  throw new UsageError("Comando inválido ou argumentos ausentes.");
}

function parse(argv: readonly string[]) {
  try {
    return parseArgs({
      args: [...argv],
      allowPositionals: true,
      strict: true,
      options: {
        "cache-dir": { type: "string" },
        "max-files": { type: "string" },
        "max-file-bytes": { type: "string" },
        "max-total-bytes": { type: "string" },
        "max-steps": { type: "string" },
        "max-parallel": { type: "string" },
        "max-round-chars": { type: "string" },
        port: { type: "string" },
        strategy: { type: "string" },
        offline: { type: "boolean" },
        gabarito: { type: "string" },
        limit: { type: "string" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (error) {
    throw new UsageError(error instanceof Error ? error.message : String(error));
  }
}

function settingsFrom(values: Flags): Partial<IndexSettings> {
  const maxFiles = positiveInteger(values["max-files"], "--max-files");
  const maxFileBytes = positiveInteger(values["max-file-bytes"], "--max-file-bytes");
  const maxTotalBytes = positiveInteger(values["max-total-bytes"], "--max-total-bytes");
  return {
    ...(maxFiles !== undefined && { maxFiles }),
    ...(maxFileBytes !== undefined && { maxFileBytes }),
    ...(maxTotalBytes !== undefined && { maxTotalBytes }),
  };
}

/**
 * Lê a configuração da API do modelo do arquivo .env do próprio Cicerone.
 *
 * - O arquivo é sempre o da pasta onde o Cicerone está instalado. O .env da
 *   pasta atual e o de um repositório analisado nunca são lidos: um repositório
 *   desconhecido poderia trazer um .env que trocasse a chave de API.
 * - Só as variáveis de configuração da API são aproveitadas.
 * - Uma variável já definida no ambiente prevalece sobre a do arquivo.
 * - Quando o arquivo fica dentro do repositório analisado, ele só é lido se o
 *   repositório analisado for exatamente a pasta do Cicerone. Mesmo nesse caso
 *   as ferramentas continuam sem listar, ler ou indexar o arquivo.
 */
async function loadApiConfiguration(
  toolRoot: string | undefined,
  workspace: Workspace,
  output: Output,
): Promise<void> {
  if (toolRoot === undefined) return;

  const ownFolder = (await resolveLinks(path.resolve(toolRoot))).path;
  const envFile = await resolveLinks(path.join(ownFolder, ".env"));
  // Sem arquivo .env: vale o que já estiver no ambiente.
  if (!envFile.complete) return;

  if ((await workspace.contains(envFile.path)) && workspace.root !== ownFolder) {
    output.err(
      "Aviso: o arquivo .env do Cicerone fica dentro do repositório analisado e não foi lido. " +
        "Para esta execução, defina ANTHROPIC_API_KEY no ambiente.",
    );
    return;
  }

  // O arquivo é interpretado aqui, e não carregado inteiro no ambiente.
  const values = parseEnv(await readFile(envFile.path, "utf8"));
  for (const name of API_CONFIGURATION_VARIABLES) {
    const value = values[name];
    if (value !== undefined && value !== "" && process.env[name] === undefined) {
      process.env[name] = value;
    }
  }
}

function limitsFrom(values: Flags): Partial<AgentLimits> {
  const maxSteps = positiveInteger(values["max-steps"], "--max-steps");
  const maxParallelCalls = positiveInteger(values["max-parallel"], "--max-parallel");
  const maxCharsPerRound = positiveInteger(values["max-round-chars"], "--max-round-chars");
  return {
    ...(maxSteps !== undefined && { maxSteps }),
    ...(maxParallelCalls !== undefined && { maxParallelCalls }),
    ...(maxCharsPerRound !== undefined && { maxCharsPerRound }),
  };
}

function portFrom(raw: string | undefined): number {
  if (raw === undefined) return DEFAULT_PORT;
  // A porta 0 pede ao sistema uma porta livre qualquer.
  if (!/^\d{1,5}$/.test(raw) || Number(raw) > 65535) {
    throw new UsageError("--port deve ser um número de 0 a 65535.");
  }
  return Number(raw);
}

function positiveInteger(raw: string | undefined, flag: string): number | undefined {
  if (raw === undefined) return undefined;
  if (!/^[1-9]\d*$/.test(raw)) throw new UsageError(`${flag} deve ser um inteiro positivo.`);
  return Number(raw);
}

function printIndexReport(repository: string, report: IndexReport, output: Output): void {
  const { skipped } = report;
  output.out(`Índice criado para ${repository}`);
  output.out(
    report.listedBy === "git"
      ? "  Listagem de arquivos: Git (respeita o .gitignore)"
      : "  Listagem de arquivos: varredura própria (o .gitignore não é interpretado)",
  );
  output.out(`  Arquivos indexados: ${report.indexedFiles} (${report.indexedBytes} bytes)`);
  output.out(`  Trechos: ${report.chunks}`);
  output.out(`  Termos distintos: ${report.terms}`);
  output.out(
    `  Ignorados: ${skipped.sensitive} com nome de credencial, ${skipped.ignored} pelo .ciceroneignore, ${skipped.tooLarge} acima de ` +
      `${report.settings.maxFileBytes} bytes, ${skipped.notText} binários ou fora de UTF-8, ` +
      `${skipped.unreadable} ilegíveis ou não comuns`,
  );
  output.out(`  Cache: ${report.cacheFile}`);

  if (report.notExamined > 0) {
    output.out("");
    output.out(
      `Aviso: um limite foi atingido e ${report.notExamined} ` +
        `${plural(report.notExamined, "arquivo não foi examinado", "arquivos não foram examinados")}. ` +
        "O índice está incompleto.",
    );
  }
}

function printSearchOutcome(query: string, outcome: SearchOutcome, output: Output): void {
  if (outcome.queryTerms.length === 0) {
    output.out(`A consulta "${query}" não contém termos pesquisáveis.`);
  } else if (outcome.hits.length === 0) {
    output.out(`Nenhuma evidência encontrada para "${query}".`);
  } else {
    const count = outcome.hits.length;
    output.out(
      `${count} ${plural(count, "trecho encontrado", "trechos encontrados")} para "${query}" ` +
        `(índice de ${outcome.indexedAt})`,
    );
    const terms = new Set(outcome.queryTerms);
    outcome.hits.forEach((hit, position) => {
      output.out("");
      output.out(
        `${position + 1}. ${hit.path}:${hit.startLine}-${hit.endLine}  (pontuação ${hit.score.toFixed(2)})`,
      );
      for (const line of previewLines(hit, terms)) output.out(line);
    });
  }

  if (outcome.staleFiles.length > 0) {
    const count = outcome.staleFiles.length;
    output.out("");
    output.out(
      `Aviso: ${count} ${plural(count, "arquivo mudou", "arquivos mudaram")} desde a indexação e ` +
        `${plural(count, "foi omitido", "foram omitidos")}: ${outcome.staleFiles.join(", ")}. ` +
        "Execute `index` novamente.",
    );
  }
}

/** Cria o modelo: o offline, feito de regras, ou o real, com a configuração da API carregada antes. */
async function modelFor(
  values: Flags,
  dependencies: Dependencies,
  workspace: Workspace,
  output: Output,
): Promise<ModelClient> {
  if (values.offline === true) {
    output.out(OFFLINE_NOTICE);
    return createOfflineModel();
  }
  await loadApiConfiguration(dependencies.toolRoot, workspace, output);
  return dependencies.createModel();
}

/** Inicia o servidor MCP como outro processo. O agente só alcança o repositório por ele. */
function connectTools(workspace: Workspace, values: Flags, dependencies: Dependencies): Promise<McpToolHost> {
  return connectToolHost(
    serverProcessTransport({
      repository: workspace.root,
      cacheDir: values["cache-dir"],
      stderr: dependencies.serverStderr,
    }),
  );
}

function strategyFrom(raw: string | undefined): Strategy {
  if (raw === undefined) return "agent";
  if (!isStrategy(raw)) throw new UsageError(`--strategy deve ser um de: ${STRATEGIES.join(", ")}.`);
  return raw;
}

function printLexicalReport(report: LexicalReport, output: Output): void {
  output.out(`Avaliação lexical: só a busca BM25, sem modelo. Trechos considerados por pergunta: ${report.k}.`);
  output.out("");
  for (const result of report.questions) {
    const found =
      result.kind === "trap"
        ? `armadilha: a busca devolveu ${result.hits} trecho(s)`
        : result.rank === undefined
          ? `evidência fora dos ${report.k} primeiros trechos`
          : `evidência no trecho ${result.rank}`;
    output.out(`  ${result.id}: ${found}`);
  }

  const { answerable, traps } = report;
  output.out("");
  output.out(`Perguntas respondíveis: ${answerable.total}`);
  output.out(`  evidência no 1º trecho: ${answerable.hitAt1} de ${answerable.total}`);
  output.out(`  evidência nos 3 primeiros: ${answerable.hitAt3} de ${answerable.total}`);
  output.out(`  evidência nos ${report.k} primeiros: ${answerable.hitAtK} de ${answerable.total}`);
  output.out(`  média do inverso da posição (MRR): ${answerable.meanReciprocalRank.toFixed(3)}`);
  output.out(`Armadilhas: ${traps.total}`);
  output.out(`  com algum trecho devolvido pela busca: ${traps.withHits} de ${traps.total}`);
  output.out("  A busca sozinha não sabe se abster: ela devolve os trechos mais parecidos, haja ou não resposta.");
}

function formatScore(score: AnswerScore): string {
  const verdict = score.correct ? "certo " : "errado";
  if (score.kind === "trap") {
    return `  ${verdict}  ${score.id}: ${score.abstained ? "absteve-se" : "respondeu a uma armadilha"}`;
  }
  const detail = score.abstained
    ? "absteve-se de uma pergunta respondível"
    : `citou a evidência: ${yesNo(score.citesEvidence)}; contém o esperado: ${yesNo(score.containsExpected)}`;
  return `  ${verdict}  ${score.id}: ${detail}`;
}

function yesNo(value: boolean): string {
  return value ? "sim" : "não";
}

function printAnswersReport(report: AnswersReport, output: Output): void {
  const { answerable, traps, citations } = report;
  output.out(`Perguntas respondíveis: ${answerable.correct} certas de ${answerable.total}`);
  output.out(`  responderam em vez de se abster: ${answerable.answered}`);
  output.out(`  citaram a evidência do gabarito em citação verificada: ${answerable.citesEvidence}`);
  output.out(`  contêm um dos textos esperados: ${answerable.containsExpected}`);
  output.out(`Armadilhas: ${traps.abstained} abstenções corretas de ${traps.total}`);
  output.out(`  com poucas palavras em comum com o repositório: ${traps.lowOverlap.abstained} de ${traps.lowOverlap.total}`);
  output.out(`  com muitas palavras em comum: ${traps.highOverlap.abstained} de ${traps.highOverlap.total}`);
  output.out(
    `Citações: ${citations.verified} verificadas, ${citations.notRead} não lidas, ${citations.invalid} inválidas`,
  );
  output.out(
    `Chamadas ao modelo: ${report.modelCalls} | Tokens: ${report.inputTokens} de entrada, ${report.outputTokens} de saída`,
  );
}

/** Mostra as chamadas de uma rodada assim que ela termina, para as etapas ficarem visíveis. */
function printStep(step: StepRecord, output: Output): void {
  const title = stepTitle(step.step);
  if (step.calls.length === 0) output.out(`  ${title}: nenhuma chamada de ferramenta`);
  for (const call of step.calls) {
    output.out(`  ${title}: ${call.name} ${inputPreview(call.input)} [${CALL_STATUS_LABELS[call.status]}]`);
  }
}

function printAgentResult(run: AgentRun, output: Output): void {
  const { outcome } = run;

  if (outcome.kind === "answer") {
    output.out("Resposta:");
    outcome.claims.forEach((claim, position) => {
      output.out(`${position + 1}. ${claim.text}`);
      printCitations(claim, output);
    });
  } else {
    output.out(`Abstenção: ${outcome.reason}`);
  }

  if (outcome.discarded.length > 0) {
    output.out("");
    output.out(`Afirmações descartadas por não terem citação verificada: ${outcome.discarded.length}`);
    for (const claim of outcome.discarded) {
      output.out(`- ${claim.text}`);
      printCitations(claim, output);
    }
  }

  const citations = [...(outcome.kind === "answer" ? outcome.claims : []), ...outcome.discarded].flatMap(
    (claim) => claim.citations,
  );
  if (citations.length > 0) {
    output.out("");
    output.out(`Citações: ${citationCounts(citations)}. ${COVERAGE_RULE}`);
  }

  const ledger = ledgerSize(run.delivered);
  output.out("");
  output.out(`Livro de evidências: ${ledger.lines} linha(s) entregue(s) ao modelo, em ${ledger.files} arquivo(s).`);
  output.out(usageLine(run));
}

/** Mostra as citações de uma afirmação separadas por estado: verificadas, não lidas e inválidas. */
function printCitations(claim: CheckedClaim, output: Output): void {
  if (claim.citations.length === 0) output.out("   sem citações");
  for (const { state, label } of CITATION_STATES) {
    for (const citation of claim.citations.filter((candidate) => candidate.state === state)) {
      output.out(`   ${label}: ${formatCitation(citation)} (${citationDetail(citation)})`);
    }
  }
}

/** Primeiras linhas do trecho que contêm algum termo da consulta, com o número da linha. */
function previewLines(hit: SearchHit, terms: ReadonlySet<string>): string[] {
  return matchingLines(hit, terms, PREVIEW_LINES).map(
    (match) => `     ${match.line} | ${match.text.trim().slice(0, PREVIEW_WIDTH)}`,
  );
}

function plural(count: number, singular: string, pluralForm: string): string {
  return count === 1 ? singular : pluralForm;
}

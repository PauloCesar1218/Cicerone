import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, parseEnv } from "node:util";

import { MIN_VERIFIED_COVERAGE_PERCENT } from "../agent/answer.ts";
import type { CheckedCitation, CheckedClaim, CitationState } from "../agent/answer.ts";
import type { AgentLimits } from "../agent/limits.ts";
import { runAgent } from "../agent/loop.ts";
import type { AgentRun, CallStatus } from "../agent/loop.ts";
import { connectToolHost, serverProcessTransport } from "../agent/mcp-host.ts";
import type { ModelClient } from "../agent/model.ts";
import type { EvidenceRange } from "../protocol/evidence.ts";
import { buildIndex } from "../index/indexer.ts";
import type { IndexReport } from "../index/indexer.ts";
import { matchingLines, searchIndex } from "../index/search.ts";
import type { SearchHit, SearchOutcome } from "../index/search.ts";
import type { IndexSettings } from "../index/settings.ts";
import { isPathInside, openRepoRoot, resolveLinks } from "../repo/confinement.ts";
import type { RepoRoot } from "../repo/confinement.ts";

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
}

const defaultDependencies: Dependencies = {
  async createModel() {
    // Importado só aqui: index e search nunca carregam o SDK do modelo.
    const { createAnthropicModel } = await import("../agent/anthropic.ts");
    return createAnthropicModel();
  },
  serverStderr: "inherit",
  toolRoot: TOOL_ROOT,
};

const USAGE = [
  "Uso:",
  "  node src/cli.ts index <repositório> [opções]",
  "  node src/cli.ts search <repositório> <consulta> [opções]",
  "  node src/cli.ts ask <repositório> <pergunta> [opções]",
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
    const root = await openRepoRoot(repository);
    const report = await buildIndex(root, { settings, cacheDir: values["cache-dir"] });
    printIndexReport(root.absolutePath, report, output);
    return 0;
  }

  if (command === "search" && repository !== undefined && rest.length > 0) {
    const limit = positiveInteger(values.limit, "--limit");
    const query = rest.join(" ");
    const root = await openRepoRoot(repository);
    const outcome = await searchIndex(root, query, { limit, cacheDir: values["cache-dir"] });
    printSearchOutcome(query, outcome, output);
    return 0;
  }

  if (command === "ask" && repository !== undefined && rest.length > 0) {
    const limits = limitsFrom(values);
    const question = rest.join(" ");
    // Conferida aqui para o erro aparecer antes de iniciar o servidor e o modelo.
    const root = await openRepoRoot(repository);
    await loadApiConfiguration(dependencies.toolRoot, root, output);
    const model = await dependencies.createModel();

    // O agente só alcança o repositório pelo servidor MCP, iniciado como outro processo.
    const tools = await connectToolHost(
      serverProcessTransport({
        repository: root.absolutePath,
        cacheDir: values["cache-dir"],
        stderr: dependencies.serverStderr,
      }),
    );
    try {
      printAgentRun(question, await runAgent({ question, model, tools, limits }), output);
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
  root: RepoRoot,
  output: Output,
): Promise<void> {
  if (toolRoot === undefined) return;

  const ownFolder = (await resolveLinks(path.resolve(toolRoot))).path;
  const envFile = await resolveLinks(path.join(ownFolder, ".env"));
  // Sem arquivo .env: vale o que já estiver no ambiente.
  if (!envFile.complete) return;

  if (isPathInside(root.absolutePath, envFile.path) && root.absolutePath !== ownFolder) {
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
    `  Ignorados: ${skipped.sensitive} com nome de segredo, ${skipped.tooLarge} acima de ` +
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

const CALL_STATUS_LABELS: Readonly<Record<CallStatus, string>> = {
  executed: "executada",
  failed: "executada, a ferramenta devolveu erro",
  skipped_parallel_limit: "não executada: limite de chamadas por rodada",
  omitted_round_chars: "resultado omitido: limite de caracteres por rodada",
  answer: "resposta final",
  invalid_answer: "resposta final com formato inválido, devolvida ao modelo",
  skipped_with_answer: "não executada: veio junto com a resposta final",
};

const MAX_INPUT_PREVIEW = 120;

/** Ordem em que os estados aparecem na saída. Cada citação vem sob o rótulo do seu estado. */
const CITATION_STATES: readonly { readonly state: CitationState; readonly label: string }[] = [
  { state: "verified", label: "verificada" },
  { state: "not_read", label: "não lida" },
  { state: "invalid", label: "inválida" },
];

function printAgentRun(question: string, run: AgentRun, output: Output): void {
  const { outcome } = run;
  output.out(`Pergunta: ${question}`);
  output.out("");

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
    const counts = CITATION_STATES.map(({ state, label }) => {
      const count = citations.filter((citation) => citation.state === state).length;
      return `${count} ${label}${count === 1 ? "" : "s"}`;
    });
    output.out("");
    output.out(
      `Citações: ${counts.join(", ")}. ` +
        `Verificada: arquivo e linhas existem no disco e pelo menos ${MIN_VERIFIED_COVERAGE_PERCENT}% das linhas citadas foram entregues ao modelo.`,
    );
  }

  const deliveredLines = run.delivered.reduce((sum, range) => sum + range.endLine - range.startLine + 1, 0);
  const deliveredFiles = new Set(run.delivered.map((range) => range.path)).size;
  output.out("");
  output.out(`Livro de evidências: ${deliveredLines} linha(s) entregue(s) ao modelo, em ${deliveredFiles} arquivo(s).`);

  output.out("");
  output.out("Consultas feitas pelo modelo:");
  for (const step of run.steps) {
    if (step.calls.length === 0) output.out(`  Rodada ${step.step}: nenhuma chamada de ferramenta`);
    for (const call of step.calls) {
      const input = JSON.stringify(call.input) ?? "";
      const preview = input.length > MAX_INPUT_PREVIEW ? `${input.slice(0, MAX_INPUT_PREVIEW)}…` : input;
      output.out(`  Rodada ${step.step}: ${call.name} ${preview} [${CALL_STATUS_LABELS[call.status]}]`);
    }
  }

  output.out("");
  output.out(
    `Rodadas: ${run.steps.length} de ${run.limits.maxSteps} | ` +
      `Tokens: ${run.usage.inputTokens} de entrada, ${run.usage.outputTokens} de saída`,
  );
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

function citationDetail(citation: CheckedCitation): string {
  switch (citation.invalidReason) {
    case "inverted_range":
      return "intervalo de linhas invertido";
    case "file_unavailable":
      return "arquivo inexistente ou indisponível";
    case "lines_out_of_range":
      return `o arquivo tem ${citation.fileLineCount ?? 0} linha(s)`;
    case "check_failed":
      return "não foi possível conferir o arquivo no disco";
    case undefined:
      return `${citation.deliveredLines} de ${citation.citedLines} linha(s) entregue(s) ao modelo`;
  }
}

function formatCitation(citation: EvidenceRange): string {
  return `${citation.path}:${citation.startLine}-${citation.endLine}`;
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

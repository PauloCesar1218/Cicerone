import { parseArgs } from "node:util";

import { buildIndex } from "../index/indexer.ts";
import type { IndexReport } from "../index/indexer.ts";
import { searchIndex } from "../index/search.ts";
import type { SearchHit, SearchOutcome } from "../index/search.ts";
import type { IndexSettings } from "../index/settings.ts";
import { tokenize } from "../index/tokenize.ts";
import { openRepoRoot } from "../repo/confinement.ts";

export interface Output {
  out(line: string): void;
  err(line: string): void;
}

const USAGE = [
  "Uso:",
  "  node src/cli.ts index <repositório> [opções]",
  "  node src/cli.ts search <repositório> <consulta> [opções]",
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
export async function run(argv: readonly string[], output: Output): Promise<number> {
  try {
    return await dispatch(argv, output);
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

async function dispatch(argv: readonly string[], output: Output): Promise<number> {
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

/** Primeiras linhas do trecho que contêm algum termo da consulta, com o número da linha. */
function previewLines(hit: SearchHit, terms: ReadonlySet<string>): string[] {
  const preview: string[] = [];
  for (const [offset, line] of hit.lines.entries()) {
    if (preview.length >= PREVIEW_LINES) break;
    if (tokenize(line).some((token) => terms.has(token))) {
      preview.push(`     ${hit.startLine + offset} | ${line.trim().slice(0, PREVIEW_WIDTH)}`);
    }
  }
  return preview;
}

function plural(count: number, singular: string, pluralForm: string): string {
  return count === 1 ? singular : pluralForm;
}

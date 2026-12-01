import { tokenize } from "../index/tokenize.ts";
import { ANSWER_TOOL_NAME } from "./answer.ts";
import type { AnswerInput } from "./answer.ts";
import type { ModelClient, ModelMessage, ModelTurn, TurnRequest } from "./model.ts";

// Modelo offline, para demonstração e testes sem chave de API e sem rede.
//
// NÃO é um modelo de linguagem. É um conjunto de regras fixas que ocupa o lugar
// do modelo: faz uma busca com a pergunta, lê os trechos encontrados e devolve
// como "resposta" as linhas que mais se parecem com a pergunta, ou se abstém.
// Não entende a pergunta nem o código. Serve para exercitar de verdade todo o
// resto: servidor MCP, limites, livro de evidências e conferência de citações.

export const OFFLINE_NOTICE =
  "Modo offline: nenhum modelo de linguagem foi usado. A resposta é um trecho do repositório " +
  "escolhido por regras fixas, sem interpretação da pergunta.";

/** Parte mínima dos termos da pergunta que precisa aparecer junta para haver resposta. */
export const OFFLINE_MIN_COVERAGE = 0.6;
/** Quantos trechos da busca são lidos. */
const CHUNKS_TO_READ = 2;
/** Linhas vizinhas incluídas de cada lado da linha mais parecida com a pergunta. */
const NEIGHBOR_LINES = 2;
const MAX_QUERY_CHARS = 300;

/** Palavras que não dizem do que a pergunta trata. */
const STOPWORDS = new Set(
  tokenize(
    "a o as os um uma uns umas de da do das dos em no na nos nas ao aos à às por para com sem sob sobre " +
      "e ou mas se que qual quais quem como quando onde quanto quanta quantos quantas porque " +
      "é são foi ser está estão tem têm ter há existe existem pode podem fica ficam faz fazem " +
      "ele ela eles elas seu sua seus suas este esta esse essa isto isso mesmo já não sim",
  ),
);

interface NumberedLine {
  readonly path: string;
  readonly line: number;
  readonly text: string;
}

export function createOfflineModel(): ModelClient {
  return {
    async createTurn(request: TurnRequest): Promise<ModelTurn> {
      return decide(request);
    },
  };
}

function decide(request: TurnRequest): ModelTurn {
  const question = firstText(request.messages[0]);
  const texts = receivedTexts(request.messages);
  const lines = texts.flatMap(parseNumberedLines);
  const offered = new Set(request.tools.map((tool) => tool.name));
  const round = request.messages.filter((message) => message.role === "assistant").length + 1;

  // Já há linhas de arquivo na conversa: é hora de responder.
  if (lines.length > 0) return call(round, [{ name: ANSWER_TOOL_NAME, input: chooseAnswer(question, lines) }]);

  // Primeira rodada do agente: buscar com a própria pergunta.
  if (round === 1 && offered.has("search")) {
    return call(round, [{ name: "search", input: { query: question.slice(0, MAX_QUERY_CHARS) } }]);
  }

  // Segunda rodada: ler os primeiros trechos que a busca devolveu.
  const hits = texts.flatMap(parseSearchHits).slice(0, CHUNKS_TO_READ);
  if (round === 2 && hits.length > 0 && offered.has("read")) {
    return call(
      round,
      hits.map((hit) => ({ name: "read", input: { path: hit.path, start_line: hit.startLine, end_line: hit.endLine } })),
    );
  }

  return call(round, [
    { name: ANSWER_TOOL_NAME, input: abstain("A busca não encontrou trechos que tratem da pergunta.") },
  ]);
}

/**
 * Escolhe a linha que tem mais termos da pergunta e a devolve com as vizinhas.
 * Abstém-se quando esse grupo de linhas cobre menos que o mínimo dos termos.
 */
function chooseAnswer(question: string, lines: readonly NumberedLine[]): AnswerInput {
  const terms = [...new Set(tokenize(question))].filter((term) => term.length >= 3 && !STOPWORDS.has(term));
  if (terms.length === 0) return abstain("A pergunta não tem termos que possam ser procurados.");

  let best: NumberedLine | undefined;
  let bestScore = 0;
  for (const candidate of lines) {
    const present = new Set(tokenize(candidate.text));
    const score = terms.filter((term) => present.has(term)).length;
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  if (best === undefined) return abstain("Nenhuma linha lida contém os termos da pergunta.");

  const chosen = best;
  const group = lines
    .filter((candidate) => candidate.path === chosen.path && Math.abs(candidate.line - chosen.line) <= NEIGHBOR_LINES)
    .sort((a, b) => a.line - b.line);
  const present = new Set(group.flatMap((candidate) => tokenize(candidate.text)));
  const covered = terms.filter((term) => present.has(term)).length;

  if (covered / terms.length < OFFLINE_MIN_COVERAGE) {
    return abstain(
      `Os trechos encontrados não cobrem a pergunta: só ${covered} de ${terms.length} termos aparecem juntos.`,
    );
  }

  const startLine = group[0]?.line ?? chosen.line;
  const endLine = group.at(-1)?.line ?? chosen.line;
  const excerpt = group
    .map((candidate) => candidate.text.trim())
    .filter((text) => text !== "")
    .join(" ");
  return {
    abstain: false,
    claims: [
      {
        text: `Trecho mais parecido com a pergunta, em ${chosen.path}, linhas ${startLine}-${endLine}: ${excerpt}`,
        citations: [{ path: chosen.path, start_line: startLine, end_line: endLine }],
      },
    ],
  };
}

function abstain(reason: string): AnswerInput {
  return { abstain: true, reason, claims: [] };
}

function call(round: number, calls: readonly { name: string; input: unknown }[]): ModelTurn {
  return {
    content: calls.map((item, position) => ({
      type: "tool_use",
      id: `offline-${round}-${position + 1}`,
      name: item.name,
      input: item.input,
      caller: { type: "direct" },
    })),
    stop_reason: "tool_use",
    usage: { input_tokens: 0, output_tokens: 0 },
  };
}

/** A pergunta é sempre o primeiro texto da primeira mensagem. */
function firstText(message: ModelMessage | undefined): string {
  if (message === undefined) return "";
  if (typeof message.content === "string") return message.content;
  for (const block of message.content) {
    if (block.type === "text") return block.text;
  }
  return "";
}

/** Tudo o que chegou ao "modelo" como texto: resultados de ferramentas e blocos de contexto. */
function receivedTexts(messages: readonly ModelMessage[]): string[] {
  const texts: string[] = [];
  for (const message of messages) {
    if (message.role !== "user" || typeof message.content === "string") continue;
    for (const [position, block] of message.content.entries()) {
      if (block.type === "tool_result" && typeof block.content === "string" && block.is_error !== true) {
        texts.push(block.content);
      } else if (block.type === "text" && !(message === messages[0] && position === 0)) {
        texts.push(block.text);
      }
    }
  }
  return texts;
}

/** Lê o formato da ferramenta de leitura: um cabeçalho com o caminho e linhas "número | texto". */
function parseNumberedLines(text: string): NumberedLine[] {
  const lines: NumberedLine[] = [];
  let path: string | undefined;
  for (const raw of text.split("\n")) {
    // A linha numerada é conferida primeiro: o conteúdo de um arquivo pode imitar
    // um cabeçalho, mas chega sempre depois do número da linha e não troca o caminho.
    const numbered = /^(\d+) \| (.*)$/.exec(raw);
    if (numbered?.[1] !== undefined) {
      if (path !== undefined) lines.push({ path, line: Number(numbered[1]), text: numbered[2] ?? "" });
      continue;
    }
    const header = /^(.+), linhas \d+-\d+ de \d+$/.exec(raw);
    if (header?.[1] !== undefined) path = header[1];
  }
  return lines;
}

/** Lê o formato da ferramenta de busca: "caminho:início-fim  (pontuação x)". */
function parseSearchHits(text: string): { path: string; startLine: number; endLine: number }[] {
  const hits: { path: string; startLine: number; endLine: number }[] = [];
  for (const raw of text.split("\n")) {
    const hit = /^(\S.*):(\d+)-(\d+) {2}\(pontuação /.exec(raw);
    if (hit?.[1] !== undefined) {
      hits.push({ path: hit[1], startLine: Number(hit[2]), endLine: Number(hit[3]) });
    }
  }
  return hits;
}

import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";

import { PAGE_CSS, renderPage } from "./page.ts";
import type { AskEvent, StrategyDto } from "./protocol.ts";

/** Único endereço em que o servidor escuta. Nunca fica acessível pela rede. */
export const LOCAL_ADDRESS = "127.0.0.1";
export const DEFAULT_PORT = 4747;
export const MAX_QUESTION_CHARS = 2000;
const MAX_BODY_BYTES = 16 * 1024;

export interface WebServerOptions {
  /** Caminho do repositório analisado, mostrado na página. */
  readonly repository: string;
  /** Script da página, já compilado para JavaScript. */
  readonly clientScript: string;
  /** Estratégia marcada ao abrir a página e usada quando o pedido não diz qual. Padrão: agente. */
  readonly defaultStrategy?: StrategyDto | undefined;
  /** Aviso fixo no alto da página, como o do modo offline. Vazio para não mostrar. */
  readonly notice?: string | undefined;
  /** Responde a uma pergunta, enviando as etapas e o resultado à medida que acontecem. */
  ask(question: string, strategy: StrategyDto, emit: (event: AskEvent) => void): Promise<void>;
}

/**
 * Servidor web local do Cicerone, feito só com o módulo HTTP do Node.
 *
 * Além de escutar apenas em 127.0.0.1, ele recusa pedidos que não vieram da
 * própria página: confere o cabeçalho Host, contra sites que apontam um nome
 * de domínio para esta máquina, e a origem dos pedidos de pergunta, contra
 * outros sites abertos no mesmo navegador. Uma pergunta custa dinheiro na API
 * do modelo; nenhum outro site deve poder disparar uma.
 */
export function createWebServer(options: WebServerOptions): Server {
  const defaultStrategy = options.defaultStrategy ?? "agent";
  const page = renderPage({
    repository: options.repository,
    defaultStrategy,
    notice: options.notice ?? "",
  });
  let busy = false;

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'",
    );

    const port = request.socket.localPort;
    const hosts = new Set([`${LOCAL_ADDRESS}:${port}`, `localhost:${port}`]);
    if (!hosts.has(request.headers.host ?? "")) {
      sendText(response, 403, "Pedido recusado: o Cicerone só atende em 127.0.0.1.");
      return;
    }

    const route = `${request.method ?? ""} ${(request.url ?? "").split("?")[0]}`;
    switch (route) {
      case "GET /":
        send(response, 200, "text/html; charset=utf-8", page);
        return;
      case "GET /app.js":
        send(response, 200, "text/javascript; charset=utf-8", options.clientScript);
        return;
      case "GET /app.css":
        send(response, 200, "text/css; charset=utf-8", PAGE_CSS);
        return;
      case "POST /api/ask":
        await handleAsk(request, response, hosts);
        return;
      default:
        sendText(response, 404, "Não encontrado.");
    }
  }

  async function handleAsk(
    request: IncomingMessage,
    response: ServerResponse,
    hosts: ReadonlySet<string>,
  ): Promise<void> {
    // O navegador sempre informa a origem de um pedido deste tipo; a da nossa página é a nossa.
    const origin = request.headers.origin ?? "";
    if (![...hosts].some((host) => origin === `http://${host}`)) {
      sendText(response, 403, "Pedido recusado: ele não veio da página do Cicerone.");
      return;
    }
    if (!(request.headers["content-type"] ?? "").startsWith("application/json")) {
      sendText(response, 415, "O pedido precisa ser JSON.");
      return;
    }

    const asked = parseRequest(await readBody(request));
    if (asked === undefined) {
      sendText(
        response,
        400,
        `Envie uma pergunta de 1 a ${MAX_QUESTION_CHARS} caracteres e, se quiser, a estratégia "agent" ou "rag".`,
      );
      return;
    }
    // Uma pergunta por vez: cada uma inicia um agente e gasta tokens.
    if (busy) {
      sendText(response, 409, "Já existe uma pergunta em andamento. Espere ela terminar.");
      return;
    }

    busy = true;
    response.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8" });
    const emit = (event: AskEvent): void => {
      response.write(`data: ${JSON.stringify(event)}\n\n`);
    };
    try {
      await options.ask(asked.question, asked.strategy ?? defaultStrategy, emit);
    } catch (error) {
      emit({ type: "error", message: error instanceof Error ? error.message : String(error) });
    } finally {
      busy = false;
      response.end();
    }
  }

  return createServer((request, response) => {
    handle(request, response).catch(() => {
      if (response.headersSent) response.end();
      else sendText(response, 500, "Erro interno do Cicerone.");
    });
  });
}

/** Põe o servidor para escutar, só em 127.0.0.1, e devolve o endereço para abrir no navegador. */
export function listenLocally(server: Server, port: number): Promise<string> {
  return new Promise((resolve, reject) => {
    server.once("error", (error: NodeJS.ErrnoException) => {
      reject(
        error.code === "EADDRINUSE"
          ? new Error(`A porta ${port} já está em uso. Escolha outra com --port.`)
          : error,
      );
    });
    server.listen(port, LOCAL_ADDRESS, () => {
      const address = server.address();
      const listening = typeof address === "object" && address !== null ? address.port : port;
      resolve(`http://${LOCAL_ADDRESS}:${listening}/`);
    });
  });
}

export function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
}

interface ParsedRequest {
  readonly question: string;
  readonly strategy: StrategyDto | undefined;
}

/** Confere o corpo do pedido. `undefined` para qualquer coisa fora do formato esperado. */
function parseRequest(body: string | undefined): ParsedRequest | undefined {
  if (body === undefined) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null || !("question" in parsed)) return undefined;
  if (typeof parsed.question !== "string") return undefined;

  // A estratégia é opcional, mas um valor desconhecido é recusado em vez de ignorado.
  let strategy: StrategyDto | undefined;
  if ("strategy" in parsed && parsed.strategy !== undefined) {
    if (parsed.strategy !== "agent" && parsed.strategy !== "rag") return undefined;
    strategy = parsed.strategy;
  }

  const question = parsed.question.trim();
  if (question.length < 1 || question.length > MAX_QUESTION_CHARS) return undefined;
  return { question, strategy };
}

/** Lê o corpo do pedido, ou `undefined` se ele passar do tamanho máximo. */
async function readBody(request: IncomingMessage): Promise<string | undefined> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    size += buffer.length;
    if (size > MAX_BODY_BYTES) return undefined;
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function send(response: ServerResponse, status: number, contentType: string, body: string): void {
  response.writeHead(status, { "Content-Type": contentType });
  response.end(body);
}

function sendText(response: ServerResponse, status: number, message: string): void {
  send(response, status, "text/plain; charset=utf-8", message);
}

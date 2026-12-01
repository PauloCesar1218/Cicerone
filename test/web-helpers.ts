import { request as httpRequest } from "node:http";

import type { AskEvent } from "../src/web/protocol.ts";

export interface HttpReply {
  readonly status: number;
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
  readonly body: string;
}

export interface HttpCall {
  readonly method?: string;
  readonly path?: string;
  /** Cabeçalhos do pedido. Ao contrário de um navegador, aqui dá para forjar Host e Origin. */
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string;
}

/** Faz um pedido HTTP cru ao servidor local, com controle total dos cabeçalhos. */
export function call(url: string, options: HttpCall = {}): Promise<HttpReply> {
  const target = new URL(options.path ?? "/", url);
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      {
        host: target.hostname,
        port: target.port,
        path: target.pathname,
        method: options.method ?? "GET",
        headers: options.headers ?? {},
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => {
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    request.on("error", reject);
    request.end(options.body);
  });
}

/** Faz uma pergunta como a página faria: mesma origem e corpo em JSON. */
export function askPage(url: string, question: unknown, headers: Readonly<Record<string, string>> = {}): Promise<HttpReply> {
  return askPageWith(url, { question }, headers);
}

/** Como `askPage`, mas com o corpo inteiro do pedido, para escolher a estratégia. */
export function askPageWith(
  url: string,
  body: unknown,
  headers: Readonly<Record<string, string>> = {},
): Promise<HttpReply> {
  return call(url, {
    method: "POST",
    path: "/api/ask",
    headers: { Origin: new URL(url).origin, "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

/** Eventos enviados pelo servidor em resposta a uma pergunta, na ordem de chegada. */
export function eventsOf(reply: HttpReply): AskEvent[] {
  return reply.body
    .split("\n\n")
    .filter((block) => block.startsWith("data: "))
    .map((block) => JSON.parse(block.slice("data: ".length)) as AskEvent);
}

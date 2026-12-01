import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { TestContext } from "node:test";

import type { AskEvent } from "../src/web/protocol.ts";
import { closeServer, createWebServer, listenLocally, MAX_QUESTION_CHARS } from "../src/web/server.ts";
import type { WebServerOptions } from "../src/web/server.ts";
import { askPage, askPageWith, call, eventsOf } from "./web-helpers.ts";

// O servidor web é testado aqui com uma função de resposta falsa. O caminho
// completo, com o agente e o servidor MCP reais, está em web-command.test.ts.

const STEP: AskEvent = {
  type: "step",
  step: 1,
  title: "Rodada 1",
  calls: [{ name: "read", input: "{}", status: "executada" }],
};

async function start(t: TestContext, options: Partial<WebServerOptions> = {}): Promise<string> {
  const server = createWebServer({
    repository: "/tmp/repo",
    clientScript: "// script de teste",
    ask: async (_question, _strategy, emit) => emit(STEP),
    ...options,
  });
  const url = await listenLocally(server, 0);
  t.after(() => closeServer(server));
  return url;
}

describe("servidor web: página", () => {
  test("escuta apenas em 127.0.0.1", async (t) => {
    const server = createWebServer({ repository: "/tmp/repo", clientScript: "", ask: async () => {} });
    const url = await listenLocally(server, 0);
    t.after(() => closeServer(server));

    const address = server.address();
    assert.ok(typeof address === "object" && address !== null);
    assert.equal(address.address, "127.0.0.1");
    assert.equal(address.family, "IPv4");
    assert.equal(url, `http://127.0.0.1:${address.port}/`);
  });

  test("entrega a página, o script e o estilo", async (t) => {
    const url = await start(t);
    const page = await call(url);
    const script = await call(url, { path: "/app.js" });
    const style = await call(url, { path: "/app.css" });

    assert.equal(page.status, 200);
    assert.match(String(page.headers["content-type"]), /^text\/html; charset=utf-8/);
    assert.match(page.body, /<h1>Cicerone<\/h1>/);
    assert.match(page.body, /<script type="module" src="\/app\.js"><\/script>/);
    assert.equal(script.body, "// script de teste");
    assert.match(String(script.headers["content-type"]), /^text\/javascript/);
    assert.match(String(style.headers["content-type"]), /^text\/css/);
    assert.match(style.body, /\.citation\.verified/);
  });

  test("a página não tem script nem estilo embutidos, e a política de conteúdo só aceita os da própria origem", async (t) => {
    const url = await start(t);
    const page = await call(url);

    assert.equal(
      page.headers["content-security-policy"],
      "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'",
    );
    assert.equal(page.headers["x-content-type-options"], "nosniff");
    assert.equal(page.headers["cache-control"], "no-store");
    assert.equal((page.body.match(/<script/g) ?? []).length, 1);
    assert.doesNotMatch(page.body, /<style|style=|onclick=/);
  });

  test("o caminho do repositório entra na página como texto, e não como HTML", async (t) => {
    const url = await start(t, { repository: `/tmp/<img src=x onerror=alert(1)>&"'` });
    const page = await call(url);

    assert.match(page.body, /<code>\/tmp\/&lt;img src=x onerror=alert\(1\)&gt;&amp;&quot;&#39;<\/code>/);
    assert.doesNotMatch(page.body, /<img/);
  });

  test("caminho desconhecido e método errado não são atendidos", async (t) => {
    const url = await start(t);
    assert.equal((await call(url, { path: "/outra" })).status, 404);
    assert.equal((await call(url, { path: "/api/ask" })).status, 404);
    assert.equal((await call(url, { method: "DELETE" })).status, 404);
  });
});

describe("servidor web: quem pode fazer pedidos", () => {
  test("recusa pedido cujo Host não é o endereço local", async (t) => {
    const url = await start(t);
    const port = new URL(url).port;

    for (const host of ["cicerone.exemplo.test", `cicerone.exemplo.test:${port}`, `127.0.0.1:${Number(port) + 1}`]) {
      const reply = await call(url, { headers: { Host: host } });
      assert.equal(reply.status, 403, host);
      assert.doesNotMatch(reply.body, /<h1>/);
    }
    assert.equal((await call(url, { headers: { Host: `localhost:${port}` } })).status, 200);
  });

  test("recusa pergunta que não veio da página do Cicerone", async (t) => {
    let asked = 0;
    const url = await start(t, {
      ask: async () => {
        asked += 1;
      },
    });
    const post = (headers: Record<string, string>) =>
      call(url, { method: "POST", path: "/api/ask", headers, body: JSON.stringify({ question: "oi" }) });

    // Sem origem, com a origem de outro site e com a origem certa em outra porta.
    assert.equal((await post({ "Content-Type": "application/json" })).status, 403);
    assert.equal((await post({ "Content-Type": "application/json", Origin: "https://outro.exemplo.test" })).status, 403);
    assert.equal((await post({ "Content-Type": "application/json", Origin: "http://127.0.0.1:1" })).status, 403);
    assert.equal((await post({ "Content-Type": "application/json", Origin: "null" })).status, 403);
    assert.equal(asked, 0);

    assert.equal((await askPage(url, "oi")).status, 200);
    assert.equal(asked, 1);
  });

  test("recusa pergunta que não é JSON, o que impede o envio por um formulário de outro site", async (t) => {
    let asked = 0;
    const url = await start(t, {
      ask: async () => {
        asked += 1;
      },
    });
    const reply = await askPage(url, "oi", { "Content-Type": "text/plain" });

    assert.equal(reply.status, 415);
    assert.equal(asked, 0);
  });
});

describe("servidor web: perguntas", () => {
  test("envia os eventos na ordem em que acontecem", async (t) => {
    const result: AskEvent = {
      type: "result",
      kind: "abstention",
      abstentionReason: "sem evidência",
      claims: [],
      discarded: [],
      citationSummary: "",
      coverageRule: "",
      ledger: "",
      usage: "",
    };
    const received: string[] = [];
    const url = await start(t, {
      ask: async (question, strategy, emit) => {
        received.push(`${strategy}: ${question}`);
        emit(STEP);
        emit(result);
      },
    });

    const reply = await askPage(url, "  Onde ficam os testes?  ");

    assert.equal(reply.status, 200);
    assert.match(String(reply.headers["content-type"]), /^text\/event-stream/);
    assert.deepEqual(eventsOf(reply), [STEP, result]);
    // Sem estratégia no pedido, vale a padrão do servidor: o agente.
    assert.deepEqual(received, ["agent: Onde ficam os testes?"]);
  });

  test("uma falha ao responder vira um evento de erro, e o servidor continua no ar", async (t) => {
    const url = await start(t, {
      ask: async (_question, _strategy, emit) => {
        emit(STEP);
        throw new Error("A API recusou a credencial.");
      },
    });

    assert.deepEqual(eventsOf(await askPage(url, "pergunta")), [
      STEP,
      { type: "error", message: "A API recusou a credencial." },
    ]);
    assert.equal((await askPage(url, "outra")).status, 200);
  });

  test("recusa pergunta vazia, longa demais ou que não é texto", async (t) => {
    let asked = 0;
    const url = await start(t, {
      ask: async () => {
        asked += 1;
      },
    });

    for (const question of ["", "   ", "x".repeat(MAX_QUESTION_CHARS + 1), 42, null, { texto: "oi" }]) {
      assert.equal((await askPage(url, question)).status, 400, JSON.stringify(question).slice(0, 30));
    }
    assert.equal((await askPage(url, "x".repeat(MAX_QUESTION_CHARS))).status, 200);
    assert.equal(asked, 1);
  });

  test("recusa corpo que não é JSON válido ou que é grande demais", async (t) => {
    const url = await start(t);
    const post = (body: string) =>
      call(url, {
        method: "POST",
        path: "/api/ask",
        headers: { Origin: new URL(url).origin, "Content-Type": "application/json" },
        body,
      });

    assert.equal((await post("{ isto não é JSON")).status, 400);
    assert.equal((await post("[]")).status, 400);
    assert.equal((await post(JSON.stringify({ question: "oi", lixo: "x".repeat(20_000) }))).status, 400);
  });

  test("atende uma pergunta por vez", async (t) => {
    let release: () => void = () => {};
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    let started: () => void = () => {};
    const hasStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    const url = await start(t, {
      ask: async (_question, _strategy, emit) => {
        started();
        await waiting;
        emit(STEP);
      },
    });

    const first = askPage(url, "primeira");
    await hasStarted;
    const second = await askPage(url, "segunda");
    release();

    assert.equal(second.status, 409);
    assert.match(second.body, /Já existe uma pergunta em andamento/);
    assert.deepEqual(eventsOf(await first), [STEP]);
    // Terminada a primeira, o servidor volta a aceitar perguntas.
    assert.equal((await askPage(url, "terceira")).status, 200);
  });
});

describe("servidor web: estratégia de resposta", () => {
  test("a página oferece as duas estratégias, com a padrão marcada", async (t) => {
    const agentPage = (await call(await start(t))).body;
    const ragPage = (await call(await start(t, { defaultStrategy: "rag" }))).body;

    assert.match(agentPage, /<input type="radio" name="strategy" value="agent" checked>/);
    assert.match(agentPage, /<input type="radio" name="strategy" value="rag">/);
    assert.match(ragPage, /<input type="radio" name="strategy" value="agent">/);
    assert.match(ragPage, /<input type="radio" name="strategy" value="rag" checked>/);
  });

  test("a estratégia do pedido é repassada; sem ela, vale a padrão do servidor", async (t) => {
    const received: string[] = [];
    const url = await start(t, {
      defaultStrategy: "rag",
      ask: async (question, strategy) => {
        received.push(`${strategy}: ${question}`);
      },
    });

    assert.equal((await askPage(url, "sem estratégia")).status, 200);
    assert.equal((await askPageWith(url, { question: "com agente", strategy: "agent" })).status, 200);
    assert.equal((await askPageWith(url, { question: "com rag", strategy: "rag" })).status, 200);

    assert.deepEqual(received, ["rag: sem estratégia", "agent: com agente", "rag: com rag"]);
  });

  test("estratégia desconhecida é recusada, e nenhuma pergunta é iniciada", async (t) => {
    let asked = 0;
    const url = await start(t, {
      ask: async () => {
        asked += 1;
      },
    });

    for (const strategy of ["outra", "AGENT", "", 1, null, ["rag"]]) {
      const reply = await askPageWith(url, { question: "pergunta", strategy });
      assert.equal(reply.status, 400, JSON.stringify(strategy));
      assert.match(reply.body, /a estratégia "agent" ou "rag"/);
    }
    assert.equal(asked, 0);
  });
});

describe("servidor web: aviso de modo", () => {
  test("sem aviso, a página não tem o parágrafo de aviso", async (t) => {
    const page = (await call(await start(t))).body;
    assert.doesNotMatch(page, /mode-notice/);
  });

  test("o aviso entra na página como texto, e não como HTML", async (t) => {
    const page = (await call(await start(t, { notice: "Modo <b>offline</b> & sem modelo." }))).body;

    assert.match(page, /<p class="mode-notice">Modo &lt;b&gt;offline&lt;\/b&gt; &amp; sem modelo\.<\/p>/);
    assert.doesNotMatch(page, /<b>/);
  });
});

describe("servidor web: porta", () => {
  test("avisa quando a porta já está em uso", async (t) => {
    const url = await start(t);
    const port = Number(new URL(url).port);
    const other = createWebServer({ repository: "/tmp/repo", clientScript: "", ask: async () => {} });

    await assert.rejects(listenLocally(other, port), new RegExp(`A porta ${port} já está em uso`));
  });
});

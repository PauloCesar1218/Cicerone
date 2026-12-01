import type {
  AskEvent,
  AskRequest,
  CitationDto,
  ClaimDto,
  ResultEvent,
  SnippetLineDto,
  StepEvent,
  StrategyDto,
} from "./protocol.ts";

// Script da página do Cicerone. Roda no navegador, sem framework.
//
// Todo texto vindo do servidor entra na página como texto (textContent), nunca
// como HTML: trechos de arquivos e respostas do modelo não são confiáveis.

const OVERVIEW_QUESTION =
  "Dê uma visão geral deste repositório: para que ele serve, quais são as partes principais " +
  "e por onde começar a ler o código.";

const STATE_LABELS: Readonly<Record<CitationDto["state"], string>> = {
  verified: "verificada",
  not_read: "não lida",
  invalid: "inválida",
};

function byId<T extends HTMLElement>(id: string, kind: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof kind)) throw new Error(`Elemento ausente na página: ${id}`);
  return found;
}

function create<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text = "",
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== "") node.className = className;
  if (text !== "") node.textContent = text;
  return node;
}

const form = byId("ask-form", HTMLFormElement);
const questionBox = byId("question", HTMLTextAreaElement);
const askButton = byId("ask", HTMLButtonElement);
const overviewButton = byId("overview", HTMLButtonElement);
const statusLine = byId("status", HTMLSpanElement);
const stepList = byId("steps", HTMLUListElement);
const answerBox = byId("answer", HTMLDivElement);

form.addEventListener("submit", (event) => {
  event.preventDefault();
  void ask(questionBox.value);
});

overviewButton.addEventListener("click", () => {
  questionBox.value = OVERVIEW_QUESTION;
  void ask(OVERVIEW_QUESTION);
});

function setBusy(busy: boolean): void {
  askButton.disabled = busy;
  overviewButton.disabled = busy;
  statusLine.textContent = busy ? "Consultando o repositório…" : "";
}

async function ask(text: string): Promise<void> {
  const question = text.trim();
  if (question === "") return;

  setBusy(true);
  stepList.replaceChildren();
  answerBox.replaceChildren();

  try {
    const request: AskRequest = { question, strategy: selectedStrategy() };
    const response = await fetch("/api/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(request),
    });
    if (!response.ok || response.body === null) {
      showNotice(await response.text(), true);
      return;
    }
    for await (const event of readEvents(response.body)) show(event);
    if (answerBox.childElementCount === 0) {
      showNotice("A resposta foi interrompida antes do fim.", true);
    }
  } catch {
    showNotice("Não foi possível falar com o servidor local do Cicerone.", true);
  } finally {
    setBusy(false);
  }
}

/** Estratégia marcada na página: o agente ou a linha de base de chamada única. */
function selectedStrategy(): StrategyDto {
  const marked = form.querySelector('input[name="strategy"]:checked');
  return marked instanceof HTMLInputElement && marked.value === "rag" ? "rag" : "agent";
}

/** Lê os eventos enviados pelo servidor enquanto a pergunta está em andamento. */
async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<AskEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = "";

  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    pending += decoder.decode(value, { stream: true });

    for (let end = pending.indexOf("\n\n"); end !== -1; end = pending.indexOf("\n\n")) {
      const block = pending.slice(0, end);
      pending = pending.slice(end + 2);
      if (block.startsWith("data: ")) yield JSON.parse(block.slice("data: ".length)) as AskEvent;
    }
  }
}

function show(event: AskEvent): void {
  if (event.type === "step") showStep(event);
  else if (event.type === "result") showResult(event);
  else showNotice(event.message, true);
}

function showStep(event: StepEvent): void {
  const item = create("li");
  item.append(create("span", "step-title", event.title));
  if (event.calls.length === 0) {
    item.append(" ", create("span", "empty", "Nenhuma chamada de ferramenta."));
  }
  for (const call of event.calls) {
    const line = create("span", "call");
    line.append(create("code", "", `${call.name} ${call.input}`), " ", create("span", "status", call.status));
    item.append(line);
  }
  stepList.append(item);
}

function showResult(event: ResultEvent): void {
  if (event.kind === "abstention") {
    showNotice(`Abstenção: ${event.abstentionReason}`, false);
  }
  for (const claim of event.claims) answerBox.append(claimCard(claim));

  if (event.discarded.length > 0) {
    answerBox.append(
      create("h3", "", `Afirmações descartadas por não terem citação verificada: ${event.discarded.length}`),
    );
    for (const claim of event.discarded) answerBox.append(claimCard(claim));
  }

  const summary = create("div", "summary");
  if (event.citationSummary !== "") {
    summary.append(create("p", "", `Citações: ${event.citationSummary}. ${event.coverageRule}`));
  }
  summary.append(create("p", "", `Livro de evidências: ${event.ledger}.`), create("p", "", event.usage));
  answerBox.append(summary);
}

function claimCard(claim: ClaimDto): HTMLElement {
  const card = create("article", "claim");
  card.append(create("p", "", claim.text));

  const list = create("ul", "citations");
  if (claim.citations.length === 0) list.append(create("li", "empty", "Sem citações."));
  // Os estados aparecem separados e sempre na mesma ordem.
  for (const state of ["verified", "not_read", "invalid"] as const) {
    for (const citation of claim.citations.filter((candidate) => candidate.state === state)) {
      list.append(citationItem(citation));
    }
  }
  card.append(list);
  return card;
}

function citationItem(citation: CitationDto): HTMLElement {
  const item = create("li", `citation ${citation.state}`);
  item.append(
    create("span", "state", STATE_LABELS[citation.state]),
    " ",
    create("code", "", citation.reference),
    " ",
    create("span", "detail", citation.detail),
  );

  if (citation.snippet.length > 0) {
    const details = create("details");
    details.append(create("summary", "", "Ver as linhas como o modelo as recebeu"), snippetBlock(citation.snippet));
    item.append(details);
  }
  return item;
}

/**
 * As linhas citadas, com o texto que o modelo recebeu. Uma linha citada que não
 * foi entregue ao modelo aparece marcada, sem texto: a página não relê o arquivo.
 */
function snippetBlock(snippet: readonly SnippetLineDto[]): HTMLElement {
  const block = create("pre");
  snippet.forEach((entry, position) => {
    if (position > 0) block.append("\n");
    block.append(`${entry.line} | `);
    if (entry.text === null) {
      block.append(create("span", "not-delivered", "[linha não entregue ao modelo]"));
    } else {
      block.append(entry.text);
      if (entry.varied) block.append(" ", create("span", "varied", "[o modelo recebeu versões diferentes; esta é a última]"));
    }
  });
  return block;
}

function showNotice(message: string, isError: boolean): void {
  const notice = create("div", isError ? "notice error" : "notice");
  notice.append(create("p", "", message));
  answerBox.append(notice);
}

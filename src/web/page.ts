// A página do Cicerone: HTML e CSS fixos, sem framework. O comportamento fica
// em client.ts, servido como /app.js. Não há script nem estilo embutidos no
// HTML, o que permite uma política de segurança de conteúdo estrita.

import type { StrategyDto } from "./protocol.ts";

export interface PageOptions {
  /** Caminho do repositório analisado. */
  readonly repository: string;
  /** Estratégia que já vem marcada. */
  readonly defaultStrategy: StrategyDto;
  /** Aviso fixo no alto da página. Vazio para não mostrar. */
  readonly notice: string;
}

export function renderPage(options: PageOptions): string {
  const { repository } = options;
  const checked = (strategy: StrategyDto): string => (options.defaultStrategy === strategy ? " checked" : "");
  const notice = options.notice === "" ? "" : `\n  <p class="mode-notice">${escapeHtml(options.notice)}</p>`;
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Cicerone</title>
<link rel="stylesheet" href="/app.css">
</head>
<body>
<header>
  <h1>Cicerone</h1>
  <p class="repository">Repositório analisado: <code>${escapeHtml(repository)}</code></p>${notice}
</header>
<main>
  <form id="ask-form">
    <label for="question">Pergunta sobre o repositório</label>
    <textarea id="question" rows="3" maxlength="2000" required
      placeholder="Por exemplo: onde as citações são conferidas?"></textarea>
    <fieldset>
      <legend>Como responder</legend>
      <label class="choice"><input type="radio" name="strategy" value="agent"${checked("agent")}>
        Agente: o modelo decide o que consultar</label>
      <label class="choice"><input type="radio" name="strategy" value="rag"${checked("rag")}>
        RAG de chamada única: uma busca fixa e uma só resposta (linha de base)</label>
    </fieldset>
    <div class="actions">
      <button type="submit" id="ask">Perguntar</button>
      <button type="button" id="overview" class="secondary">Visão geral</button>
      <span id="status" role="status" aria-live="polite"></span>
    </div>
  </form>
  <section aria-labelledby="steps-title">
    <h2 id="steps-title">Etapas</h2>
    <p class="hint">O que foi consultado, etapa por etapa.</p>
    <ul id="steps"></ul>
  </section>
  <section aria-labelledby="answer-title">
    <h2 id="answer-title">Resposta</h2>
    <div id="answer" aria-live="polite"></div>
  </section>
</main>
<footer>Somente leitura. Esta página é servida apenas em 127.0.0.1, nesta máquina.</footer>
<script type="module" src="/app.js"></script>
</body>
</html>
`;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export const PAGE_CSS = `:root {
  color-scheme: light dark;
  --bg: #fbfaf7;
  --surface: #ffffff;
  --text: #1f2328;
  --muted: #5c6470;
  --border: #d9dce1;
  --accent: #1f5fbf;
  --accent-text: #ffffff;
  --verified: #1a7f4b;
  --not-read: #9a6200;
  --invalid: #b3261e;
  --code-bg: #f1f2f4;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #15171a;
    --surface: #1d2024;
    --text: #e6e8eb;
    --muted: #9aa3ad;
    --border: #343a41;
    --accent: #7fb0ff;
    --accent-text: #10151c;
    --verified: #5fd098;
    --not-read: #f0b756;
    --invalid: #ff8a80;
    --code-bg: #262a30;
  }
}
* { box-sizing: border-box; }
body {
  margin: 0;
  padding: 0 16px 32px;
  background: var(--bg);
  color: var(--text);
  font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif;
}
header, main, footer { max-width: 860px; margin: 0 auto; }
header { padding: 28px 0 8px; }
h1 { margin: 0; font-size: 1.6rem; letter-spacing: -0.01em; }
h2 { margin: 28px 0 4px; font-size: 1.1rem; }
.repository, .hint, footer { color: var(--muted); font-size: 0.9rem; }
.repository { margin: 4px 0 0; overflow-wrap: anywhere; }
.hint { margin: 0 0 8px; }
code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.85rem; }
code { background: var(--code-bg); padding: 1px 5px; border-radius: 4px; }
form { margin-top: 20px; }
label { display: block; font-weight: 600; margin-bottom: 6px; }
fieldset { margin: 12px 0 0; padding: 8px 12px 10px; border: 1px solid var(--border); border-radius: 8px; }
legend { padding: 0 6px; color: var(--muted); font-size: 0.9rem; }
label.choice { font-weight: 400; margin: 4px 0 0; }
.mode-notice {
  margin: 10px 0 0;
  padding: 8px 12px;
  border: 1px solid var(--not-read);
  border-radius: 8px;
  font-size: 0.9rem;
}
textarea {
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
  color: var(--text);
  font: inherit;
  resize: vertical;
}
textarea:focus-visible, button:focus-visible, summary:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-top: 10px; }
button {
  padding: 8px 16px;
  border: 1px solid var(--accent);
  border-radius: 8px;
  background: var(--accent);
  color: var(--accent-text);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
button.secondary { background: transparent; color: var(--accent); }
button:disabled { opacity: 0.55; cursor: progress; }
#status { color: var(--muted); font-size: 0.9rem; }
ol, ul { margin: 0; padding-left: 22px; }
#steps { list-style: none; padding-left: 0; }
#steps li { margin: 6px 0; overflow-wrap: anywhere; }
#steps .step-title { font-weight: 600; font-size: 0.9rem; }
#steps .call { display: block; }
#steps .status { color: var(--muted); font-size: 0.85rem; }
.empty { color: var(--muted); }
.claim, .notice {
  margin: 12px 0;
  padding: 12px 14px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface);
}
.claim p, .notice p { margin: 0 0 8px; }
.notice.error { border-color: var(--invalid); }
.citations { list-style: none; padding: 0; }
.citation { margin: 6px 0; padding-left: 10px; border-left: 3px solid var(--border); overflow-wrap: anywhere; }
.citation.verified { border-left-color: var(--verified); }
.citation.not_read { border-left-color: var(--not-read); }
.citation.invalid { border-left-color: var(--invalid); }
.state { font-weight: 700; font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.03em; }
.verified .state { color: var(--verified); }
.not_read .state { color: var(--not-read); }
.invalid .state { color: var(--invalid); }
.detail { color: var(--muted); font-size: 0.85rem; }
details { margin-top: 4px; }
summary { cursor: pointer; color: var(--accent); font-size: 0.85rem; }
pre .not-delivered, pre .varied { color: var(--not-read); font-style: italic; }
pre {
  margin: 6px 0 0;
  padding: 10px 12px;
  background: var(--code-bg);
  border-radius: 8px;
  overflow-x: auto;
}
.summary { color: var(--muted); font-size: 0.9rem; }
.summary p { margin: 4px 0; }
footer { margin-top: 36px; padding-top: 12px; border-top: 1px solid var(--border); }
`;

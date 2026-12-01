import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { AnswerInputSchema, answerTool, MIN_VERIFIED_COVERAGE_PERCENT, verifyAnswer } from "../src/agent/answer.ts";
import type { AgentOutcome, CheckedCitation, FileChecker } from "../src/agent/answer.ts";
import { EvidenceLedger } from "../src/agent/ledger.ts";

function ledgerWith(...ranges: readonly [path: string, start: number, end: number][]): EvidenceLedger {
  const ledger = new EvidenceLedger();
  for (const [path, startLine, endLine] of ranges) ledger.add({ path, startLine, endLine });
  return ledger;
}

function delivered(ledger: EvidenceLedger, path: string, startLine: number, endLine: number): number {
  return ledger.deliveredLines({ path, startLine, endLine });
}

describe("livro de evidências", () => {
  test("conta as linhas de um intervalo que foram entregues", () => {
    const ledger = ledgerWith(["a.ts", 10, 20]);
    assert.equal(delivered(ledger, "a.ts", 10, 20), 11);
    assert.equal(delivered(ledger, "a.ts", 12, 12), 1);
    assert.equal(delivered(ledger, "a.ts", 1, 100), 11);
  });

  test("conta só a parte do intervalo que foi entregue", () => {
    const ledger = ledgerWith(["a.ts", 10, 20]);
    assert.equal(delivered(ledger, "a.ts", 5, 12), 3);
    assert.equal(delivered(ledger, "a.ts", 18, 30), 3);
    assert.equal(delivered(ledger, "a.ts", 30, 40), 0);
  });

  test("soma trechos separados dentro do mesmo intervalo", () => {
    const ledger = ledgerWith(["a.ts", 1, 5], ["a.ts", 11, 15]);
    assert.equal(delivered(ledger, "a.ts", 1, 20), 10);
    assert.equal(delivered(ledger, "a.ts", 4, 12), 4);
  });

  test("linha entregue mais de uma vez conta uma vez só", () => {
    const ledger = ledgerWith(["a.ts", 1, 10], ["a.ts", 5, 12], ["a.ts", 5, 5]);
    assert.equal(delivered(ledger, "a.ts", 1, 12), 12);
    assert.deepEqual(ledger.ranges(), [{ path: "a.ts", startLine: 1, endLine: 12 }]);
  });

  test("junta intervalos que se encostam e mantém separados os que têm lacuna", () => {
    const ledger = ledgerWith(["a.ts", 6, 9], ["a.ts", 1, 5], ["a.ts", 20, 30]);
    assert.deepEqual(ledger.ranges(), [
      { path: "a.ts", startLine: 1, endLine: 9 },
      { path: "a.ts", startLine: 20, endLine: 30 },
    ]);
  });

  test("cada arquivo tem o seu registro, listado em ordem de caminho", () => {
    const ledger = ledgerWith(["b.ts", 1, 5], ["a.ts", 3, 4]);
    assert.equal(delivered(ledger, "c.ts", 1, 5), 0);
    assert.equal(delivered(ledger, "a.ts", 1, 5), 2);
    assert.deepEqual(
      ledger.ranges().map((range) => range.path),
      ["a.ts", "b.ts"],
    );
  });

  test("guarda o texto de cada linha entregue, por arquivo e em ordem de linha", () => {
    const ledger = new EvidenceLedger();
    ledger.addText({ path: "b.ts", line: 2, text: "dois" });
    ledger.addText({ path: "a.ts", line: 9, text: "nove" });
    ledger.addText({ path: "a.ts", line: 3, text: "três" });

    assert.deepEqual(ledger.texts(), [
      { path: "a.ts", line: 3, text: "três", varied: false },
      { path: "a.ts", line: 9, text: "nove", varied: false },
      { path: "b.ts", line: 2, text: "dois", varied: false },
    ]);
  });

  test("linha entregue de novo: mesmo texto não marca; texto diferente marca e fica o último", () => {
    const ledger = new EvidenceLedger();
    ledger.addText({ path: "a.ts", line: 1, text: "igual" });
    ledger.addText({ path: "a.ts", line: 1, text: "igual" });
    ledger.addText({ path: "a.ts", line: 2, text: "antes" });
    ledger.addText({ path: "a.ts", line: 2, text: "depois" });
    // Voltar ao texto anterior não apaga a marca: o modelo recebeu as duas versões.
    ledger.addText({ path: "a.ts", line: 2, text: "antes" });

    assert.deepEqual(ledger.texts(), [
      { path: "a.ts", line: 1, text: "igual", varied: false },
      { path: "a.ts", line: 2, text: "antes", varied: true },
    ]);
  });

  test("intervalo invertido não é registrado nem contado", () => {
    const ledger = ledgerWith(["a.ts", 5, 1]);
    assert.deepEqual(ledger.ranges(), []);
    assert.equal(delivered(ledgerWith(["a.ts", 1, 5]), "a.ts", 5, 1), 0);
  });
});

/** "Disco" falso: arquivos que existem e quantas linhas cada um tem. */
function disk(files: Readonly<Record<string, number>>): FileChecker & { readonly checked: string[] } {
  const checked: string[] = [];
  const check: FileChecker = async (path) => {
    checked.push(path);
    const lineCount = files[path];
    return lineCount === undefined ? { available: false, path, lineCount: 0 } : { available: true, path, lineCount };
  };
  return Object.assign(check, { checked });
}

/** Confere uma única citação e devolve o resultado dela. */
async function check(
  ledger: EvidenceLedger,
  files: Readonly<Record<string, number>>,
  path: string,
  startLine: number,
  endLine: number,
): Promise<CheckedCitation> {
  const outcome = await verifyAnswer(
    { abstain: false, claims: [{ text: "Afirmação.", citations: [{ path, start_line: startLine, end_line: endLine }] }] },
    ledger,
    disk(files),
  );
  const claim = outcome.kind === "answer" ? outcome.claims[0] : outcome.discarded[0];
  const citation = claim?.citations[0];
  assert.ok(citation !== undefined);
  return citation;
}

describe("estado de uma citação", () => {
  const FILES = { "src/a.ts": 100 };
  // Linhas 1 a 16 entregues ao modelo.
  const ledger = ledgerWith(["src/a.ts", 1, 16]);

  test("o limite é de 80% das linhas citadas", () => {
    assert.equal(MIN_VERIFIED_COVERAGE_PERCENT, 80);
  });

  test("verificada: todas as linhas citadas foram entregues", async () => {
    assert.deepEqual(await check(ledger, FILES, "src/a.ts", 1, 16), {
      path: "src/a.ts",
      startLine: 1,
      endLine: 16,
      state: "verified",
      citedLines: 16,
      deliveredLines: 16,
      invalidReason: undefined,
      fileLineCount: 100,
    });
  });

  test("verificada: exatamente 80% das linhas citadas foram entregues", async () => {
    // Cita 20 linhas, 16 entregues.
    const citation = await check(ledger, FILES, "src/a.ts", 1, 20);
    assert.deepEqual([citation.state, citation.deliveredLines, citation.citedLines], ["verified", 16, 20]);
  });

  test("não lida: uma linha abaixo de 80%", async () => {
    // Cita 21 linhas, 16 entregues: 76%.
    const citation = await check(ledger, FILES, "src/a.ts", 1, 21);
    assert.deepEqual([citation.state, citation.deliveredLines, citation.citedLines], ["not_read", 16, 21]);
    assert.equal(citation.invalidReason, undefined);
  });

  test("não lida: 79,8% não é arredondado para cima", async () => {
    // 99 linhas citadas, 79 entregues.
    const wide = ledgerWith(["src/a.ts", 1, 79]);
    const citation = await check(wide, FILES, "src/a.ts", 1, 99);
    assert.deepEqual([citation.state, citation.deliveredLines, citation.citedLines], ["not_read", 79, 99]);
  });

  test("não lida: o arquivo existe, mas nenhuma linha citada foi entregue", async () => {
    const citation = await check(ledger, FILES, "src/a.ts", 50, 60);
    assert.deepEqual([citation.state, citation.deliveredLines], ["not_read", 0]);
  });

  test("uma linha só: verificada se foi entregue, não lida se não foi", async () => {
    assert.equal((await check(ledger, FILES, "src/a.ts", 16, 16)).state, "verified");
    assert.equal((await check(ledger, FILES, "src/a.ts", 17, 17)).state, "not_read");
  });

  test("a cobertura junta linhas entregues em chamadas diferentes", async () => {
    const pieces = ledgerWith(["src/a.ts", 1, 4], ["src/a.ts", 7, 10]);
    // 10 linhas citadas, 8 entregues em dois pedaços.
    assert.equal((await check(pieces, FILES, "src/a.ts", 1, 10)).state, "verified");
  });

  test("inválida: o caminho não pôde ser verificado no disco, mesmo que conste no livro de evidências", async () => {
    const stale = ledgerWith(["src/apagado.ts", 1, 10]);
    const citation = await check(stale, FILES, "src/apagado.ts", 1, 10);
    assert.deepEqual([citation.state, citation.invalidReason], ["invalid", "file_unavailable"]);
  });

  test("inválida: as linhas passam do fim do arquivo, mesmo que constem no livro de evidências", async () => {
    // O arquivo tinha mais linhas quando foi lido e agora tem só 10.
    const stale = ledgerWith(["src/curto.ts", 1, 40]);
    const citation = await check(stale, { "src/curto.ts": 10 }, "src/curto.ts", 5, 12);
    assert.deepEqual(
      [citation.state, citation.invalidReason, citation.fileLineCount],
      ["invalid", "lines_out_of_range", 10],
    );
  });

  test("válida até a última linha do arquivo", async () => {
    const whole = ledgerWith(["src/curto.ts", 1, 10]);
    assert.equal((await check(whole, { "src/curto.ts": 10 }, "src/curto.ts", 10, 10)).state, "verified");
    assert.equal((await check(whole, { "src/curto.ts": 10 }, "src/curto.ts", 10, 11)).state, "invalid");
  });

  test("inválida: intervalo invertido, sem nem consultar o disco", async () => {
    const files = disk(FILES);
    const outcome = await verifyAnswer(
      { abstain: false, claims: [{ text: "Afirmação.", citations: [{ path: "src/a.ts", start_line: 9, end_line: 3 }] }] },
      ledger,
      files,
    );
    assert.deepEqual(
      outcome.discarded[0]?.citations.map((citation) => [citation.state, citation.invalidReason]),
      [["invalid", "inverted_range"]],
    );
    assert.deepEqual(files.checked, []);
  });

  test("inválida: a conferência no disco falhou", async () => {
    const failing: FileChecker = async () => {
      throw new Error("servidor fora do ar");
    };
    const outcome = await verifyAnswer(
      { abstain: false, claims: [{ text: "Afirmação.", citations: [{ path: "src/a.ts", start_line: 1, end_line: 5 }] }] },
      ledger,
      failing,
    );
    assert.deepEqual(
      outcome.discarded[0]?.citations.map((citation) => [citation.state, citation.invalidReason]),
      [["invalid", "check_failed"]],
    );
  });

  test('aceita caminho escrito com "./" no início', async () => {
    assert.equal((await check(ledger, FILES, "./src/a.ts", 1, 16)).state, "verified");
  });

  test("usa o caminho devolvido pela conferência para consultar o livro de evidências", async () => {
    // O modelo cita por um atalho; o servidor responde com o caminho real, que é o do livro.
    const viaAlias: FileChecker = async () => ({ available: true, path: "src/a.ts", lineCount: 100 });
    const outcome = await verifyAnswer(
      { abstain: false, claims: [{ text: "Afirmação.", citations: [{ path: "atalho.ts", start_line: 1, end_line: 16 }] }] },
      ledger,
      viaAlias,
    );
    assert.equal(outcome.kind, "answer");
    assert.deepEqual(
      outcome.kind === "answer" && outcome.claims[0]?.citations.map((citation) => [citation.path, citation.state]),
      [["src/a.ts", "verified"]],
    );
  });
});

// O campo deliveredLines diz o que foi entregue ao modelo. Ele não depende de a
// citação ser válida: um arquivo apagado ou encurtado depois da leitura
// continua tendo sido entregue. Quando a contagem não pode ser conhecida, o
// campo fica sem valor, em vez de afirmar zero.
describe("linhas entregues em citações inválidas", () => {
  const FILES = { "src/a.ts": 100 };

  test("arquivo apagado depois da leitura: mantém a contagem do que o modelo recebeu", async () => {
    const stale = ledgerWith(["src/apagado.ts", 1, 10]);

    const whole = await check(stale, FILES, "src/apagado.ts", 1, 10);
    const part = await check(stale, FILES, "src/apagado.ts", 8, 14);

    assert.deepEqual(
      [whole.state, whole.invalidReason, whole.citedLines, whole.deliveredLines],
      ["invalid", "file_unavailable", 10, 10],
    );
    // Das linhas 8 a 14, só as três primeiras tinham sido entregues.
    assert.deepEqual([part.state, part.citedLines, part.deliveredLines], ["invalid", 7, 3]);
  });

  test("arquivo encurtado depois da leitura: mantém a contagem real, com o caminho confirmado pelo servidor", async () => {
    // O arquivo tinha 40 linhas quando foi lido e agora tem só 10.
    const stale = ledgerWith(["src/curto.ts", 1, 40]);
    const citation = await check(stale, { "src/curto.ts": 10 }, "src/curto.ts", 5, 12);

    assert.deepEqual(
      [citation.state, citation.invalidReason, citation.fileLineCount, citation.citedLines, citation.deliveredLines],
      ["invalid", "lines_out_of_range", 10, 8, 8],
    );
  });

  test("arquivo encurtado citado por outra grafia: conta pelo caminho confirmado pelo servidor", async () => {
    // O modelo cita por um atalho; o servidor confirma o caminho real, que é o do livro.
    const viaAlias: FileChecker = async () => ({ available: true, path: "src/curto.ts", lineCount: 10 });
    const outcome = await verifyAnswer(
      { abstain: false, claims: [{ text: "Afirmação.", citations: [{ path: "atalho.ts", start_line: 5, end_line: 12 }] }] },
      ledgerWith(["src/curto.ts", 1, 40]),
      viaAlias,
    );

    assert.deepEqual(
      outcome.discarded[0]?.citations.map((citation) => [citation.path, citation.invalidReason, citation.deliveredLines]),
      [["atalho.ts", "lines_out_of_range", 8]],
    );
  });

  test("arquivo encurtado: conta só a parte que tinha sido entregue, e zero é zero de verdade", async () => {
    const files = { "src/curto.ts": 10 };
    const partial = await check(ledgerWith(["src/curto.ts", 1, 6]), files, "src/curto.ts", 5, 12);
    const none = await check(ledgerWith(["src/outro.ts", 1, 40]), files, "src/curto.ts", 5, 12);

    assert.deepEqual([partial.invalidReason, partial.deliveredLines], ["lines_out_of_range", 2]);
    // O servidor confirmou o caminho: aqui o livro de evidências não tem mesmo nenhuma linha.
    assert.deepEqual([none.invalidReason, none.deliveredLines], ["lines_out_of_range", 0]);
  });

  test("caminho não verificável e nunca lido: a contagem fica sem valor, e não zero", async () => {
    const citation = await check(ledgerWith(["src/a.ts", 1, 16]), FILES, "src/fantasma.ts", 1, 5);

    assert.deepEqual([citation.state, citation.invalidReason], ["invalid", "file_unavailable"]);
    // Sem o caminho confirmado, o arquivo pode ter sido lido sob outra grafia:
    // zero seria uma afirmação que o harness não tem como sustentar.
    assert.equal(citation.deliveredLines, undefined);
  });

  test("intervalo invertido: a contagem não se aplica", async () => {
    const citation = await check(ledgerWith(["src/a.ts", 1, 16]), FILES, "src/a.ts", 9, 3);

    assert.deepEqual([citation.invalidReason, citation.citedLines], ["inverted_range", 0]);
    assert.equal(citation.deliveredLines, undefined);
  });

  test("falha da conferência: mantém a contagem quando há linhas sob o caminho citado", async () => {
    const failing: FileChecker = async () => {
      throw new Error("servidor fora do ar");
    };
    const outcome = await verifyAnswer(
      {
        abstain: false,
        claims: [
          {
            text: "Afirmação.",
            citations: [
              { path: "src/a.ts", start_line: 1, end_line: 5 },
              { path: "src/nunca-lido.ts", start_line: 1, end_line: 5 },
            ],
          },
        ],
      },
      ledgerWith(["src/a.ts", 1, 16]),
      failing,
    );

    assert.deepEqual(
      outcome.discarded[0]?.citations.map((citation) => [citation.state, citation.invalidReason, citation.deliveredLines]),
      [
        ["invalid", "check_failed", 5],
        ["invalid", "check_failed", undefined],
      ],
    );
  });

  test("a contagem nunca muda o estado: linhas entregues não tornam válida uma citação inválida", async () => {
    const stale = ledgerWith(["src/apagado.ts", 1, 10]);
    const outcome = await verifyAnswer(
      {
        abstain: false,
        claims: [{ text: "Afirmação.", citations: [{ path: "src/apagado.ts", start_line: 1, end_line: 10 }] }],
      },
      stale,
      disk(FILES),
    );

    // Todas as linhas foram entregues, e mesmo assim não há resposta.
    assert.equal(outcome.kind, "abstention");
    assert.equal(outcome.kind === "abstention" && outcome.cause, "no_verified_citations");
  });
});

describe("verifyAnswer", () => {
  const FILES = { "src/a.ts": 100, "src/b.ts": 100 };
  const ledger = ledgerWith(["src/a.ts", 10, 20]);

  function texts(outcome: AgentOutcome): { claims: string[]; discarded: string[] } {
    return {
      claims: outcome.kind === "answer" ? outcome.claims.map((claim) => claim.text) : [],
      discarded: outcome.discarded.map((claim) => claim.text),
    };
  }

  test("uma afirmação entra na resposta com pelo menos uma citação verificada, e mostra todas", async () => {
    const outcome = await verifyAnswer(
      {
        abstain: false,
        claims: [
          {
            text: "Afirmação.",
            citations: [
              { path: "src/a.ts", start_line: 10, end_line: 12 },
              { path: "src/b.ts", start_line: 1, end_line: 5 },
              { path: "src/sumiu.ts", start_line: 1, end_line: 5 },
            ],
          },
        ],
      },
      ledger,
      disk(FILES),
    );

    assert.equal(outcome.kind, "answer");
    assert.deepEqual(
      outcome.kind === "answer" && outcome.claims[0]?.citations.map((citation) => citation.state),
      ["verified", "not_read", "invalid"],
    );
    assert.deepEqual(outcome.discarded, []);
  });

  test("afirmações sem citação verificada são separadas das demais", async () => {
    const outcome = await verifyAnswer(
      {
        abstain: false,
        claims: [
          { text: "Comprovada.", citations: [{ path: "src/a.ts", start_line: 10, end_line: 20 }] },
          { text: "Não lida.", citations: [{ path: "src/b.ts", start_line: 1, end_line: 5 }] },
          { text: "Inválida.", citations: [{ path: "src/sumiu.ts", start_line: 1, end_line: 5 }] },
          { text: "Sem fonte.", citations: [] },
        ],
      },
      ledger,
      disk(FILES),
    );

    assert.deepEqual(texts(outcome), {
      claims: ["Comprovada."],
      discarded: ["Não lida.", "Inválida.", "Sem fonte."],
    });
  });

  test("sem nenhuma afirmação com citação verificada, o resultado é abstenção", async () => {
    const outcome = await verifyAnswer(
      { abstain: false, claims: [{ text: "Não lida.", citations: [{ path: "src/b.ts", start_line: 1, end_line: 5 }] }] },
      ledger,
      disk(FILES),
    );

    assert.equal(outcome.kind === "abstention" && outcome.cause, "no_verified_citations");
    assert.deepEqual(texts(outcome).discarded, ["Não lida."]);
  });

  test("resposta sem afirmações vira abstenção", async () => {
    const outcome = await verifyAnswer({ abstain: false, claims: [] }, ledger, disk(FILES));
    assert.equal(outcome.kind === "abstention" && outcome.cause, "no_verified_citations");
  });

  test("abstenção do modelo não consulta o disco e recebe um motivo padrão", async () => {
    const files = disk(FILES);
    const outcome = await verifyAnswer({ abstain: true, claims: [] }, ledger, files);

    assert.deepEqual(outcome, {
      kind: "abstention",
      cause: "model",
      reason: "O modelo não encontrou evidência suficiente.",
      discarded: [],
    });
    assert.deepEqual(files.checked, []);
  });

  test("cada arquivo é conferido no disco uma única vez", async () => {
    const files = disk(FILES);
    await verifyAnswer(
      {
        abstain: false,
        claims: [
          { text: "Um.", citations: [{ path: "src/a.ts", start_line: 10, end_line: 11 }] },
          {
            text: "Dois.",
            citations: [
              { path: "src/a.ts", start_line: 12, end_line: 13 },
              { path: "src/b.ts", start_line: 1, end_line: 2 },
            ],
          },
        ],
      },
      ledger,
      files,
    );
    assert.deepEqual(files.checked, ["src/a.ts", "src/b.ts"]);
  });
});

describe("ferramenta de resposta", () => {
  test("o esquema entregue ao modelo descreve os mesmos campos que o harness valida", () => {
    const schema = answerTool.input_schema as { type: string; properties: Record<string, unknown>; required: string[] };
    assert.equal(schema.type, "object");
    assert.deepEqual(Object.keys(schema.properties).sort(), ["abstain", "claims", "reason"]);
    assert.deepEqual([...schema.required].sort(), ["abstain", "claims"]);
  });

  test("a validação recusa linha zero, linha fracionária e afirmação vazia", () => {
    const withCitation = (citation: unknown, claimText = "Afirmação."): unknown => ({
      abstain: false,
      claims: [{ text: claimText, citations: [citation] }],
    });
    const valid = { path: "a.ts", start_line: 1, end_line: 2 };

    assert.equal(AnswerInputSchema.safeParse(withCitation(valid)).success, true);
    assert.equal(AnswerInputSchema.safeParse(withCitation({ ...valid, start_line: 0 })).success, false);
    assert.equal(AnswerInputSchema.safeParse(withCitation({ ...valid, end_line: 1.5 })).success, false);
    assert.equal(AnswerInputSchema.safeParse(withCitation(valid, "")).success, false);
  });
});

// O que o servidor web local envia à página. Só tipos, sem importações: este
// arquivo é usado pelo servidor e também compilado para o navegador.
//
// Os textos já vêm prontos do servidor, em português, para a página e a linha
// de comando mostrarem as etapas e as citações com as mesmas palavras.

export type CitationStateDto = "verified" | "not_read" | "invalid";

/** Uma linha citada, como o modelo a recebeu. */
export interface SnippetLineDto {
  readonly line: number;
  /** O texto que o modelo recebeu. `null` quando esta linha citada não foi entregue ao modelo. */
  readonly text: string | null;
  /** O modelo recebeu textos diferentes para esta linha; `text` é o último. */
  readonly varied: boolean;
}

export interface CitationDto {
  /** Caminho e linhas, na forma `caminho:início-fim`. */
  readonly reference: string;
  readonly state: CitationStateDto;
  /** Por que a citação está nesse estado. */
  readonly detail: string;
  /**
   * Linhas citadas, tiradas do livro de evidências: o texto que o modelo
   * recebeu, e não o conteúdo atual do arquivo. Só vem preenchido para
   * citações verificadas.
   */
  readonly snippet: readonly SnippetLineDto[];
}

export interface ClaimDto {
  readonly text: string;
  readonly citations: readonly CitationDto[];
}

export interface StepCallDto {
  readonly name: string;
  /** Entrada da chamada, em uma linha curta. */
  readonly input: string;
  /** O que o harness fez com a chamada. */
  readonly status: string;
}

/** Uma rodada do agente terminou. Enviado enquanto a pergunta ainda está em andamento. */
export interface StepEvent {
  readonly type: "step";
  readonly step: number;
  /** "Rodada N", ou "Recuperação" para a busca fixa da linha de base. */
  readonly title: string;
  readonly calls: readonly StepCallDto[];
}

/** A pergunta terminou, com resposta ou com abstenção. */
export interface ResultEvent {
  readonly type: "result";
  readonly kind: "answer" | "abstention";
  /** Motivo da abstenção. Vazio quando há resposta. */
  readonly abstentionReason: string;
  /** Afirmações com pelo menos uma citação verificada. */
  readonly claims: readonly ClaimDto[];
  /** Afirmações sem nenhuma citação verificada, fora da resposta. */
  readonly discarded: readonly ClaimDto[];
  /** Quantas citações há em cada estado. Vazio quando não há citações. */
  readonly citationSummary: string;
  /** A regra que decide o estado "verificada". */
  readonly coverageRule: string;
  /** Tamanho do livro de evidências. */
  readonly ledger: string;
  /** Rodadas usadas e tokens gastos. */
  readonly usage: string;
}

export interface ErrorEvent {
  readonly type: "error";
  readonly message: string;
}

export type AskEvent = StepEvent | ResultEvent | ErrorEvent;

export type StrategyDto = "agent" | "rag";

export interface AskRequest {
  readonly question: string;
  /** Sem este campo, vale a estratégia padrão com que o servidor foi iniciado. */
  readonly strategy?: StrategyDto;
}

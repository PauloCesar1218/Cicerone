import type { EvidenceRange, SearchHit, ShownLine } from "../protocol/evidence.ts";

/** Tamanho máximo, em caracteres, do texto devolvido por uma chamada de ferramenta. */
export const MAX_RESULT_CHARS = 8000;
/** Linhas de arquivo maiores que isto são mostradas cortadas. */
export const MAX_LINE_CHARS = 400;
/** Espaço guardado para o aviso de que o resultado foi cortado. */
const NOTE_RESERVE = 300;

export interface ToolOutput {
  readonly text: string;
  /** Linhas de arquivos que aparecem em `text`. */
  readonly evidence: readonly EvidenceRange[];
  /** O texto de cada uma dessas linhas, exatamente como aparece em `text`. */
  readonly lines: readonly ShownLine[];
  readonly isError: boolean;
  /** Só na busca: os trechos encontrados, em ordem de relevância. */
  readonly hits?: readonly SearchHit[] | undefined;
}

export function toolError(message: string): ToolOutput {
  return { text: message, evidence: [], lines: [], isError: true };
}

/**
 * Resposta única para caminho inexistente, fora do repositório, ignorado ou
 * com nome de segredo. Não diz qual dos casos ocorreu.
 */
export function unavailablePath(requested: string): ToolOutput {
  return toolError(
    `Caminho indisponível: "${requested}". Ele não existe no repositório ou não pode ser lido por esta ferramenta.`,
  );
}

export function clipLine(line: string): string {
  return line.length > MAX_LINE_CHARS ? `${line.slice(0, MAX_LINE_CHARS)}…` : line;
}

/**
 * Monta o texto de um resultado linha a linha, sem passar do tamanho máximo,
 * e registra como evidência apenas as linhas de arquivo que couberam.
 */
export class OutputBuilder {
  readonly #lines: string[] = [];
  readonly #evidence: EvidenceRange[] = [];
  readonly #shown: ShownLine[] = [];
  #chars = 0;
  #full = false;

  /** `true` depois que alguma linha deixou de caber. */
  get full(): boolean {
    return this.#full;
  }

  /**
   * Acrescenta uma linha de texto, se couber. `shown` indica a linha de arquivo
   * que ela exibe e o texto dessa linha como aparece em `line`. Depois da
   * primeira recusa, nada mais entra.
   */
  add(line: string, shown?: ShownLine): boolean {
    if (this.#full || this.#chars + line.length + 1 > MAX_RESULT_CHARS - NOTE_RESERVE) {
      this.#full = true;
      return false;
    }
    this.#lines.push(line);
    this.#chars += line.length + 1;
    if (shown !== undefined) {
      this.#record(shown.path, shown.line);
      this.#shown.push({ path: shown.path, line: shown.line, text: shown.text });
    }
    return true;
  }

  build(note?: string): ToolOutput {
    const lines = note === undefined ? this.#lines : [...this.#lines, "", note];
    return { text: lines.join("\n"), evidence: this.#evidence, lines: this.#shown, isError: false };
  }

  /** Junta linhas consecutivas do mesmo arquivo em um único intervalo. */
  #record(path: string, line: number): void {
    const last = this.#evidence.at(-1);
    if (last !== undefined && last.path === path && last.endLine + 1 === line) {
      last.endLine = line;
    } else {
      this.#evidence.push({ path, startLine: line, endLine: line });
    }
  }
}

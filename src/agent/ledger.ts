import type { EvidenceRange, ShownLine } from "../protocol/evidence.ts";

/** Uma linha entregue ao modelo, com o texto que ele recebeu. */
export interface DeliveredLine {
  readonly path: string;
  readonly line: number;
  /** O último texto entregue para esta linha. */
  readonly text: string;
  /** O modelo recebeu textos diferentes para esta linha: o arquivo mudou entre duas leituras. */
  readonly varied: boolean;
}

/**
 * Livro de evidências: as linhas que as ferramentas realmente entregaram ao
 * modelo durante uma execução. É contra ele que as citações da resposta final
 * são conferidas, e é dele que sai o texto exibido como evidência.
 *
 * Só entra aqui o que chegou ao modelo. Um resultado omitido pelo limite de
 * caracteres da rodada não é registrado.
 */
export class EvidenceLedger {
  /** Por arquivo, intervalos ordenados e sem sobreposição. */
  readonly #delivered = new Map<string, [start: number, end: number][]>();
  /** Por arquivo e linha, o texto entregue. */
  readonly #texts = new Map<string, Map<number, { text: string; varied: boolean }>>();

  /** Registra o texto de uma linha como ela foi entregue ao modelo. */
  addText(shown: ShownLine): void {
    const lines = this.#texts.get(shown.path) ?? new Map<number, { text: string; varied: boolean }>();
    const previous = lines.get(shown.line);
    lines.set(shown.line, {
      text: shown.text,
      varied: previous !== undefined && (previous.varied || previous.text !== shown.text),
    });
    this.#texts.set(shown.path, lines);
  }

  /** Todas as linhas entregues com texto, por arquivo e em ordem de linha. */
  texts(): DeliveredLine[] {
    return [...this.#texts]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .flatMap(([path, lines]) =>
        [...lines].sort(([a], [b]) => a - b).map(([line, { text, varied }]) => ({ path, line, text, varied })),
      );
  }

  add(range: EvidenceRange): void {
    if (range.endLine < range.startLine) return;

    const intervals = this.#delivered.get(range.path) ?? [];
    intervals.push([range.startLine, range.endLine]);
    intervals.sort(([a], [b]) => a - b);

    // Junta intervalos que se sobrepõem ou se encostam: 1-5 e 6-9 viram 1-9.
    // Sem sobreposição, cada linha entregue é contada uma única vez.
    const merged: [number, number][] = [];
    for (const [start, end] of intervals) {
      const last = merged.at(-1);
      if (last !== undefined && start <= last[1] + 1) {
        last[1] = Math.max(last[1], end);
      } else {
        merged.push([start, end]);
      }
    }
    this.#delivered.set(range.path, merged);
  }

  /** Quantas linhas do intervalo foram entregues ao modelo. */
  deliveredLines(range: EvidenceRange): number {
    if (range.endLine < range.startLine) return 0;

    let count = 0;
    for (const [start, end] of this.#delivered.get(range.path) ?? []) {
      const from = Math.max(start, range.startLine);
      const to = Math.min(end, range.endLine);
      if (from <= to) count += to - from + 1;
    }
    return count;
  }

  /** Tudo o que foi entregue, por arquivo e em ordem de linha. */
  ranges(): EvidenceRange[] {
    return [...this.#delivered]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .flatMap(([path, intervals]) =>
        intervals.map(([startLine, endLine]) => ({ path, startLine, endLine })),
      );
  }
}

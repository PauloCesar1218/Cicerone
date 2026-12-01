import type { EvidenceRange } from "../protocol/evidence.ts";

/**
 * Livro de evidências: as linhas que as ferramentas realmente entregaram ao
 * modelo durante uma execução. É contra ele que as citações da resposta final
 * são conferidas.
 *
 * Só entra aqui o que chegou ao modelo. Um resultado omitido pelo limite de
 * caracteres da rodada não é registrado.
 */
export class EvidenceLedger {
  /** Por arquivo, intervalos ordenados e sem sobreposição. */
  readonly #delivered = new Map<string, [start: number, end: number][]>();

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

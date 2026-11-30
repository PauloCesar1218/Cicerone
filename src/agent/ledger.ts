import type { EvidenceRange } from "../protocol/evidence.ts";

/**
 * Registro das linhas que as ferramentas mostraram ao modelo durante uma
 * execução. É contra ele que as citações da resposta final são conferidas.
 */
export class EvidenceLedger {
  /** Por arquivo, intervalos ordenados e sem sobreposição. */
  readonly #shown = new Map<string, [start: number, end: number][]>();

  add(range: EvidenceRange): void {
    if (range.endLine < range.startLine) return;

    const intervals = this.#shown.get(range.path) ?? [];
    intervals.push([range.startLine, range.endLine]);
    intervals.sort(([a], [b]) => a - b);

    // Junta intervalos que se sobrepõem ou se encostam: 1-5 e 6-9 viram 1-9.
    const merged: [number, number][] = [];
    for (const [start, end] of intervals) {
      const last = merged.at(-1);
      if (last !== undefined && start <= last[1] + 1) {
        last[1] = Math.max(last[1], end);
      } else {
        merged.push([start, end]);
      }
    }
    this.#shown.set(range.path, merged);
  }

  /** Diz se todas as linhas do intervalo foram mostradas. */
  covers(range: EvidenceRange): boolean {
    if (range.endLine < range.startLine) return false;
    const intervals = this.#shown.get(range.path) ?? [];
    return intervals.some(([start, end]) => start <= range.startLine && range.endLine <= end);
  }
}

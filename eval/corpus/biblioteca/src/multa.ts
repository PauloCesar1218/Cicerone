import type { Leitor } from "./leitor.ts";

/** Valor cobrado por dia de atraso, em reais. */
export const VALOR_POR_DIA = 0.5;

/** Valor máximo da multa de um único empréstimo, em reais. */
export const TETO_MULTA = 20;

/** Idade abaixo da qual o leitor não paga multa. */
export const IDADE_ISENCAO = 12;

/** Leitores crianças são isentos de multa. */
export function isento(leitor: Leitor): boolean {
  return leitor.idade < IDADE_ISENCAO;
}

/**
 * Calcula a multa por atraso na devolução.
 * A multa cresce com os dias de atraso e nunca passa do teto.
 */
export function calcularMulta(leitor: Leitor, diasDeAtraso: number): number {
  if (diasDeAtraso <= 0 || isento(leitor)) {
    return 0;
  }
  return Math.min(diasDeAtraso * VALOR_POR_DIA, TETO_MULTA);
}

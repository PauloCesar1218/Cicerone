/** Valor de multa pendente a partir do qual o leitor fica bloqueado, em reais. */
export const LIMITE_PENDENCIA = 10;

export interface Leitor {
  id: number;
  nome: string;
  idade: number;
  livrosEmMaos: number;
  multaPendente: number;
}

/**
 * Diz se o leitor pode fazer novos empréstimos.
 * O leitor fica bloqueado enquanto a multa pendente passar do limite.
 */
export function podeEmprestar(leitor: Leitor): boolean {
  return leitor.multaPendente <= LIMITE_PENDENCIA;
}

/** Quita a multa pendente e desbloqueia o leitor. */
export function quitarMulta(leitor: Leitor): void {
  leitor.multaPendente = 0;
}

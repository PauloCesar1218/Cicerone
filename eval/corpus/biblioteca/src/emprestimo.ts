import type { Leitor } from "./leitor.ts";
import { podeEmprestar } from "./leitor.ts";
import { temReserva } from "./reserva.ts";

/** Prazo de devolução de um livro, em dias corridos. */
export const PRAZO_DIAS = 14;

/** Quantidade máxima de livros que um leitor pode ter ao mesmo tempo. */
export const LIMITE_LIVROS = 3;

/** Quantas vezes um mesmo empréstimo pode ser renovado. */
export const MAX_RENOVACOES = 2;

export interface Emprestimo {
  leitor: Leitor;
  isbn: string;
  retirada: Date;
  devolucao: Date;
  renovacoes: number;
}

/** Registra a retirada de um livro e calcula a data de devolução. */
export function registrarEmprestimo(leitor: Leitor, isbn: string, hoje: Date): Emprestimo {
  if (!podeEmprestar(leitor)) {
    throw new Error("Leitor bloqueado para novos empréstimos.");
  }
  if (leitor.livrosEmMaos >= LIMITE_LIVROS) {
    throw new Error("O leitor já atingiu o limite de livros.");
  }
  leitor.livrosEmMaos += 1;
  return { leitor, isbn, retirada: hoje, devolucao: somarDias(hoje, PRAZO_DIAS), renovacoes: 0 };
}

/**
 * Renova um empréstimo por mais um prazo completo.
 * A renovação é recusada se o livro tiver reserva de outro leitor
 * ou se o empréstimo já tiver sido renovado o máximo de vezes.
 */
export function renovar(emprestimo: Emprestimo, hoje: Date): Emprestimo {
  if (temReserva(emprestimo.isbn)) {
    throw new Error("O livro está reservado por outro leitor.");
  }
  if (emprestimo.renovacoes >= MAX_RENOVACOES) {
    throw new Error("O empréstimo já foi renovado o máximo de vezes.");
  }
  return { ...emprestimo, devolucao: somarDias(hoje, PRAZO_DIAS), renovacoes: emprestimo.renovacoes + 1 };
}

/** Registra a devolução e libera uma vaga no limite do leitor. */
export function registrarDevolucao(emprestimo: Emprestimo): void {
  emprestimo.leitor.livrosEmMaos -= 1;
}

function somarDias(data: Date, dias: number): Date {
  const resultado = new Date(data);
  resultado.setDate(resultado.getDate() + dias);
  return resultado;
}

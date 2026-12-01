/** Horas que o leitor tem para retirar um livro reservado depois de avisado. */
export const HORAS_PARA_RETIRAR = 48;

interface Reserva {
  isbn: string;
  leitorId: number;
  pedidaEm: Date;
}

const fila: Reserva[] = [];

/** Entra na fila de reserva de um livro. */
export function reservar(isbn: string, leitorId: number, agora: Date): void {
  fila.push({ isbn, leitorId, pedidaEm: agora });
}

export function temReserva(isbn: string): boolean {
  return fila.some((reserva) => reserva.isbn === isbn);
}

/**
 * Devolve o próximo leitor da fila de um livro.
 * As reservas são atendidas por ordem de chegada: quem pediu primeiro retira primeiro.
 */
export function proximoDaFila(isbn: string): number | undefined {
  const doLivro = fila.filter((reserva) => reserva.isbn === isbn);
  doLivro.sort((a, b) => a.pedidaEm.getTime() - b.pedidaEm.getTime());
  return doLivro[0]?.leitorId;
}

/** A reserva expira se o livro não for retirado dentro do prazo. */
export function expirou(avisadoEm: Date, agora: Date): boolean {
  const horas = (agora.getTime() - avisadoEm.getTime()) / 3_600_000;
  return horas > HORAS_PARA_RETIRAR;
}

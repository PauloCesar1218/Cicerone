export interface Livro {
  isbn: string;
  titulo: string;
}

/** Remove acentos e passa para minúsculas, para comparar títulos. */
export function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/**
 * Busca livros pelo título.
 * A busca ignora acentos e diferença entre maiúsculas e minúsculas.
 */
export function buscarPorTitulo(livros: Livro[], termo: string): Livro[] {
  const procurado = normalizar(termo);
  return livros.filter((livro) => normalizar(livro.titulo).includes(procurado));
}

/** Um ISBN válido tem exatamente 13 dígitos, sem contar os hifens. */
export function isbnValido(isbn: string): boolean {
  return /^\d{13}$/.test(isbn.replaceAll("-", ""));
}

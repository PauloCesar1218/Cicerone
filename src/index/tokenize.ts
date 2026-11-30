const WORD = /[\p{L}\p{N}_]+/gu;

/** Partes de um identificador: "HTTPServer" vira "HTTP" e "Server"; "max_files" vira "max" e "files". */
const SUBWORD = /\p{Lu}+(?=\p{Lu}\p{Ll})|\p{Lu}?\p{Ll}+|\p{Lu}+|\p{N}+/gu;

const MIN_TOKEN_LENGTH = 2;
/** Palavras maiores que isto costumam ser dados embutidos, e não texto pesquisável. */
const MAX_WORD_LENGTH = 64;

/**
 * Transforma texto em termos de busca. A mesma função é usada ao indexar e ao
 * consultar, para que os dois lados produzam termos comparáveis.
 *
 * - remove acentos ("função" e "funcao" viram o mesmo termo);
 * - quebra identificadores em partes e também mantém o identificador inteiro;
 * - não aplica radicalização nem lista de palavras vazias.
 */
export function tokenize(text: string): string[] {
  const folded = text.normalize("NFKD").replace(/\p{M}+/gu, "");
  const tokens: string[] = [];

  for (const [word] of folded.matchAll(WORD)) {
    if (word.length > MAX_WORD_LENGTH) continue;
    const parts = word.match(SUBWORD) ?? [];
    for (const part of parts) addToken(tokens, part);
    // Com uma única parte, o identificador inteiro seria repetição dela.
    if (parts.length !== 1) addToken(tokens, word);
  }
  return tokens;
}

function addToken(tokens: string[], raw: string): void {
  if (raw.length >= MIN_TOKEN_LENGTH) tokens.push(raw.toLowerCase());
}

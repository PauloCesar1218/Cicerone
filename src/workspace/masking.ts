// Mascaramento de tokens conhecidos.
//
// Tudo o que o Workspace entrega como texto passa por aqui antes de chegar ao
// índice, às ferramentas e ao modelo. Só formatos reconhecíveis são mascarados:
// senhas comuns e tokens de formato desconhecido não são detectados.

interface TokenPattern {
  readonly name: string;
  readonly pattern: RegExp;
}

/**
 * Formatos de token reconhecidos. A ordem importa: o padrão da Anthropic vem
 * antes do da OpenAI, que também casaria com o mesmo começo.
 */
const TOKEN_PATTERNS: readonly TokenPattern[] = [
  { name: "Anthropic", pattern: /sk-ant-[A-Za-z0-9_-]{20,}/g },
  { name: "OpenAI", pattern: /sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{40,}/g },
  { name: "GitHub", pattern: /(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,}/g },
  { name: "AWS", pattern: /(?<![A-Z0-9])(?:AKIA|ASIA)[A-Z0-9]{16}(?![A-Z0-9])/g },
  { name: "Slack", pattern: /xox[abprs]-[A-Za-z0-9-]{10,}/g },
  { name: "Stripe", pattern: /(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/g },
  { name: "Google", pattern: /AIza[A-Za-z0-9_-]{35}/g },
  { name: "npm", pattern: /npm_[A-Za-z0-9]{36}/g },
  { name: "JWT", pattern: /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g },
];

const KEY_BEGIN = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;
const KEY_END = /-----END [A-Z0-9 ]*PRIVATE KEY-----/;
/** Chave privada inteira em uma linha só, como costuma aparecer dentro de JSON. */
const KEY_ON_ONE_LINE = /(-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----).*?(-----END [A-Z0-9 ]*PRIVATE KEY-----)/g;

export const MASKED_KEY = "[chave privada mascarada]";

export function maskedToken(name: string): string {
  return `[token mascarado: ${name}]`;
}

export interface Masked {
  readonly text: string;
  /** Quantos tokens e chaves foram mascarados. */
  readonly count: number;
}

/**
 * Troca tokens conhecidos e chaves privadas por um marcador.
 *
 * O número de linhas nunca muda, para que os números de linha das citações
 * continuem valendo: um token é trocado dentro da própria linha, e cada linha
 * do corpo de uma chave privada vira uma linha de marcador.
 */
export function maskSecrets(text: string): Masked {
  let count = 0;
  let insideKey = false;

  const lines = text.split("\n").map((line) => {
    // Preserva o fim de linha do Windows, que fica grudado ao fim da linha.
    const ending = line.endsWith("\r") ? "\r" : "";

    if (insideKey) {
      if (KEY_END.test(line)) insideKey = false;
      else return MASKED_KEY + ending;
      return line;
    }

    let masked = line.replace(KEY_ON_ONE_LINE, (_match, begin: string, end: string) => {
      count += 1;
      return `${begin}${MASKED_KEY}${end}`;
    });
    if (KEY_BEGIN.test(masked) && !KEY_END.test(masked)) {
      // Uma chave sem linha de fim é mascarada até o fim do arquivo.
      insideKey = true;
      count += 1;
    }

    for (const { name, pattern } of TOKEN_PATTERNS) {
      masked = masked.replace(pattern, () => {
        count += 1;
        return maskedToken(name);
      });
    }
    return masked;
  });

  return { text: lines.join("\n"), count };
}

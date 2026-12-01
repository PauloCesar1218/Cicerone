// Regras do arquivo .ciceroneignore.
//
// O arquivo fica na raiz do repositório analisado e só serve para esconder
// arquivos do Cicerone. A sintaxe é um subconjunto da do .gitignore:
//
//   # comentário          linhas em branco e comentários são ignorados
//   build/                uma pasta com esse nome, em qualquer nível, e tudo abaixo dela
//   *.log                 um arquivo ou pasta com esse nome, em qualquer nível
//   docs/rascunhos        padrão com "/" vale a partir da raiz do repositório
//   /config.local.json    "/" no início também ancora na raiz
//   *  ?  **              qualquer trecho de nome, um caractere, qualquer profundidade
//
// Não há negação ("!padrão") nem classes de caracteres ("[abc]"). O arquivo só
// pode esconder: nenhuma regra dele libera o que já estava bloqueado.

export const MAX_IGNORE_RULES = 500;
export const MAX_IGNORE_PATTERN_CHARS = 200;
/** Limite de curingas por padrão, para o padrão virar uma expressão regular barata. */
export const MAX_IGNORE_WILDCARDS = 8;

interface IgnoreRule {
  readonly matcher: RegExp;
  /** Padrão terminado em "/": só casa com pastas. */
  readonly directoryOnly: boolean;
}

export interface IgnoreRules {
  /** Diz se um caminho relativo, com "/", deve ser escondido. */
  ignores(relativePath: string): boolean;
  /** Linhas do arquivo que não foram aplicadas, com o motivo. */
  readonly warnings: readonly string[];
}

export const NO_IGNORE_RULES: IgnoreRules = { ignores: () => false, warnings: [] };

export function parseIgnoreFile(content: string): IgnoreRules {
  const rules: IgnoreRule[] = [];
  const warnings: string[] = [];

  for (const [index, rawLine] of content.split(/\r?\n/).entries()) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) continue;

    const where = `linha ${index + 1}`;
    if (rules.length >= MAX_IGNORE_RULES) {
      warnings.push(`${where}: ignorada, o arquivo passa de ${MAX_IGNORE_RULES} regras`);
      continue;
    }
    if (line.startsWith("!")) {
      warnings.push(`${where}: negação ("!") não é aceita`);
      continue;
    }
    if (line.length > MAX_IGNORE_PATTERN_CHARS) {
      warnings.push(`${where}: padrão com mais de ${MAX_IGNORE_PATTERN_CHARS} caracteres`);
      continue;
    }
    if ((line.match(/[*?]/g) ?? []).length > MAX_IGNORE_WILDCARDS) {
      warnings.push(`${where}: padrão com mais de ${MAX_IGNORE_WILDCARDS} curingas`);
      continue;
    }

    const rule = compile(line);
    if (rule === undefined) warnings.push(`${where}: padrão vazio`);
    else rules.push(rule);
  }

  return {
    warnings,
    ignores(relativePath: string): boolean {
      const segments = relativePath.split("/");
      // Testa o caminho e cada pasta acima dele: esconder uma pasta esconde o que há nela.
      for (let depth = 1; depth <= segments.length; depth += 1) {
        const candidate = segments.slice(0, depth).join("/");
        const isDirectory = depth < segments.length;
        for (const rule of rules) {
          if ((isDirectory || !rule.directoryOnly) && rule.matcher.test(candidate)) return true;
        }
      }
      return false;
    },
  };
}

function compile(line: string): IgnoreRule | undefined {
  let pattern = line;
  const directoryOnly = pattern.endsWith("/");
  if (directoryOnly) pattern = pattern.replace(/\/+$/, "");

  // Com "/" no meio ou no início, o padrão vale a partir da raiz.
  const anchored = pattern.includes("/");
  pattern = pattern.replace(/^\/+/, "");
  if (pattern === "") return undefined;

  const body = globToRegExpSource(pattern);
  return { matcher: new RegExp(anchored ? `^${body}$` : `^(?:.*/)?${body}$`), directoryOnly };
}

/** Traduz os curingas do padrão. Todo o resto é tratado como texto literal. */
function globToRegExpSource(pattern: string): string {
  let source = "";
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern.charAt(index);

    if (pattern.startsWith("**/", index) && (index === 0 || pattern.charAt(index - 1) === "/")) {
      source += "(?:.*/)?";
      index += 2;
    } else if (pattern.startsWith("**", index)) {
      source += ".*";
      index += 1;
    } else if (char === "*") {
      source += "[^/]*";
    } else if (char === "?") {
      source += "[^/]";
    } else {
      source += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
    }
  }
  return source;
}

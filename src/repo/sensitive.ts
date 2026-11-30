const SENSITIVE_NAMES = new Set([
  ".npmrc",
  ".netrc",
  ".pypirc",
  "credentials",
  "id_rsa",
  "id_dsa",
  "id_ecdsa",
  "id_ed25519",
]);

const SENSITIVE_EXTENSIONS = new Set([".pem", ".key", ".p12", ".pfx", ".jks", ".keystore", ".kdbx"]);

/** Sufixos de `.env.*` que costumam trazer só os nomes das variáveis, sem valores reais. */
const ENV_TEMPLATE_SUFFIXES = new Set(["example", "sample", "template", "dist"]);

/**
 * Diz se um arquivo provavelmente guarda segredos, olhando apenas o nome.
 * É uma heurística: não encontra segredos escritos dentro de arquivos comuns.
 */
export function isSensitivePath(relativePath: string): boolean {
  const name = (relativePath.split("/").at(-1) ?? "").toLowerCase();
  if (SENSITIVE_NAMES.has(name)) return true;

  if (name.startsWith(".env.")) {
    return !ENV_TEMPLATE_SUFFIXES.has(name.slice(".env.".length));
  }
  if (name.endsWith(".env")) return true;

  const dot = name.lastIndexOf(".");
  return dot > 0 && SENSITIVE_EXTENSIONS.has(name.slice(dot));
}

export interface IndexSettings {
  /** Arquivos maiores que isto, em bytes, não são indexados. */
  readonly maxFileBytes: number;
  /** Quantidade máxima de arquivos indexados. */
  readonly maxFiles: number;
  /** Soma máxima, em bytes, do conteúdo indexado. */
  readonly maxTotalBytes: number;
  /** Linhas por trecho. */
  readonly linesPerChunk: number;
}

export const DEFAULT_INDEX_SETTINGS: IndexSettings = {
  maxFileBytes: 512 * 1024,
  maxFiles: 5000,
  maxTotalBytes: 64 * 1024 * 1024,
  linesPerChunk: 40,
};

export function resolveIndexSettings(overrides: Partial<IndexSettings> = {}): IndexSettings {
  const settings = { ...DEFAULT_INDEX_SETTINGS, ...overrides };
  for (const [name, value] of Object.entries(settings)) {
    if (!Number.isInteger(value) || value < 1) {
      throw new RangeError(`Configuração inválida: ${name} deve ser um inteiro positivo.`);
    }
  }
  return settings;
}

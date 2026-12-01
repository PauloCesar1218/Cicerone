import { z } from "zod";

/**
 * Conferência de um arquivo no disco, pedida pelo harness do agente depois da
 * resposta final para validar as citações. É o servidor quem olha o disco: o
 * agente continua sem acesso direto aos arquivos.
 */
export const FILE_CHECK_TOOL_NAME = "line_count";

/** Chave de metadado que diz a quem uma ferramenta do servidor se destina. */
export const AUDIENCE_META_KEY = "cicerone/audience";
/** Ferramenta de uso do harness: o agente não a oferece ao modelo. */
export const HARNESS_AUDIENCE = "harness";

export const fileCheckShape = {
  /**
   * `false` quando o caminho não pôde ser verificado: o arquivo não existe ou as
   * ferramentas se recusam a lê-lo. A resposta não diz qual dos dois.
   */
  available: z.boolean(),
  /** Caminho relativo à raiz, na forma usada pelas ferramentas de leitura. */
  path: z.string(),
  lineCount: z.number().int().min(0),
};

export const FileCheckSchema = z.object(fileCheckShape);

export type FileCheck = z.infer<typeof FileCheckSchema>;

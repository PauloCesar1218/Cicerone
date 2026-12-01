import type { EvidenceRange } from "../protocol/evidence.ts";
import type { FileCheck } from "../protocol/file-check.ts";
import type { ModelTool } from "./model.ts";

/** Resultado de uma chamada de ferramenta, como o laço o vê. */
export interface ToolOutcome {
  /** Texto entregue ao modelo. */
  readonly text: string;
  readonly isError: boolean;
  /** Linhas de arquivos que aparecem em `text`. */
  readonly evidence: readonly EvidenceRange[];
}

/**
 * De onde vêm as ferramentas do repositório. O laço não sabe se por trás há um
 * servidor MCP ou, nos testes, um objeto em memória.
 */
export interface ToolHost {
  /** Ferramentas oferecidas ao modelo, já no formato que ele recebe. */
  listTools(): Promise<ModelTool[]>;
  /** Executa uma ferramenta pedida pelo modelo. */
  callTool(name: string, input: unknown): Promise<ToolOutcome>;
  /**
   * Confere um arquivo no disco: se pode ser lido e quantas linhas tem. É
   * chamada pelo harness, nunca pelo modelo, para validar as citações.
   */
  checkFile(path: string): Promise<FileCheck>;
}

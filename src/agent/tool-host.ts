import type { EvidenceRange } from "../protocol/evidence.ts";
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
  /** Ferramentas disponíveis, já no formato que o modelo recebe. */
  listTools(): Promise<ModelTool[]>;
  callTool(name: string, input: unknown): Promise<ToolOutcome>;
}

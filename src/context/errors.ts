export type ContextWindowBreakdown = {
  tokenLimit: number;
  hardInputLimit: number;
  systemPromptTokens: number;
  transcriptTokens: number;
  toolSchemaTokens: number;
  requestOverheadTokens: number;
  sectionTokens: number;
};

/** 合法请求无法容纳于模型上下文窗口时，在调用提供器前抛出。 */
export class ContextWindowExceededError extends Error {
  readonly code = "CONTEXT_WINDOW_EXCEEDED";

  constructor(
    message: string,
    readonly breakdown: ContextWindowBreakdown,
    readonly diagnostics?: BuildContextDiagnostics,
  ) {
    super(message);
    this.name = "ContextWindowExceededError";
  }
}
import type {BuildContextDiagnostics} from "./types.js";

import type {ContextBudget} from "../types.js";

export type ContextBudgetInput = {
  tokenLimit: number;
  systemPromptTokens?: number;
  transcriptTokens?: number;
  toolSchemaTokens?: number;
  requestOverheadTokens?: number;
  sectionTokens?: number;
};

/** 用于从构建输入导出运行时上下文预算的策略。 */
export interface ContextBudgetPolicy {
  createBudget(input: ContextBudgetInput): ContextBudget;
}

export type DefaultContextBudgetPolicyOptions = {
  defaultMaxContextTokens?: number;
  reservedOutputTokens?: number;
};

const DEFAULT_MAX_CONTEXT_TOKENS = 128_000;
const DEFAULT_RESERVED_OUTPUT_TOKENS = 4_000;

/** 从模型限制派生输入令牌预算的默认预算策略。 */
export class DefaultContextBudgetPolicy implements ContextBudgetPolicy {
  private readonly defaultMaxContextTokens: number;
  private readonly reservedOutputTokens: number;

  constructor(options: DefaultContextBudgetPolicyOptions = {}) {
    this.defaultMaxContextTokens = positiveIntegerOrDefault(
      options.defaultMaxContextTokens,
      DEFAULT_MAX_CONTEXT_TOKENS,
    );
    this.reservedOutputTokens = nonNegativeIntegerOrDefault(
      options.reservedOutputTokens,
      DEFAULT_RESERVED_OUTPUT_TOKENS,
    );
  }

  createBudget(input: ContextBudgetInput): ContextBudget {
    const maxContextTokens =
      input.tokenLimit > 0 ? Math.floor(input.tokenLimit) : this.defaultMaxContextTokens;
    const reservedOutputTokens = Math.min(
      this.reservedOutputTokens,
      Math.floor(maxContextTokens * 0.2),
    );
    const maxInputTokens = Math.max(0, maxContextTokens - reservedOutputTokens);
    // 非常小的合成/测试窗口无法支持 256 个令牌的下限。真实的
    // 模型窗口接受保守的 2%/256 最小裕量。
    const safetyMarginTokens =
      maxContextTokens >= 4_096
        ? Math.min(maxInputTokens, Math.max(256, Math.floor(maxInputTokens * 0.02)))
        : 0;
    const hardInputLimit = Math.max(0, maxInputTokens - safetyMarginTokens);
    const systemPromptTokens = input.systemPromptTokens ?? 0;
    const transcriptTokens = input.transcriptTokens ?? 0;
    const toolSchemaTokens = input.toolSchemaTokens ?? 0;
    const requestOverheadTokens = input.requestOverheadTokens ?? 0;
    const sectionTokens = input.sectionTokens ?? 0;
    const availableSectionTokens = Math.max(
      0,
      hardInputLimit -
        systemPromptTokens -
        transcriptTokens -
        toolSchemaTokens -
        requestOverheadTokens,
    );
    const estimatedTotalInputTokens =
      systemPromptTokens +
      transcriptTokens +
      toolSchemaTokens +
      requestOverheadTokens +
      sectionTokens;

    return {
      tokenLimit: input.tokenLimit,
      maxContextTokens,
      reservedOutputTokens,
      maxInputTokens,
      systemPromptTokens,
      transcriptTokens,
      toolSchemaTokens,
      requestOverheadTokens,
      safetyMarginTokens,
      hardInputLimit,
      availableSectionTokens,
      sectionTokens,
      estimatedTotalInputTokens,
      estimatedTotalRequestTokens:
        estimatedTotalInputTokens + reservedOutputTokens + safetyMarginTokens,
    };
  }
}

function positiveIntegerOrDefault(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }

  return Math.floor(value);
}

function nonNegativeIntegerOrDefault(
  value: number | undefined,
  fallback: number,
): number {
  if (value === undefined || !Number.isFinite(value) || value < 0) {
    return fallback;
  }

  return Math.floor(value);
}

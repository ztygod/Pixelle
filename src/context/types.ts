import type {LLMMessage} from "../llm/types.js";

/** 上下文部分的源元数据。 */
export type ContextSource =
  | {kind: "system"; ref?: string}
  | {kind: "workspace"; ref?: string}
  | {kind: "memory"; ref?: string}
  | {kind: "provider"; ref?: string}
  | {kind: "user"; ref?: string}
  | {kind: "tool"; ref?: string}
  | {kind: "file"; ref?: string}
  | {kind: "runtime"; ref?: string}
  | {kind: "verification"; ref?: string}
  | {kind: "plan"; ref?: string}
  | {kind: "git"; ref?: string};

/** 未来预算政策部分所载的保留意图。 */
export type ContextRetention = "required" | "preferred" | "compressible" | "discardable";

/** 模型可见的运行时上下文块。 */
export type ContextSection = {
  id?: string;
  replaceKey?: string;
  title?: string;
  content: string;
  priority?: number;
  source?: ContextSource;
  /** 在第一阶段架构中仅供参考；当前策略会忽略此字段。 */
  retention?: ContextRetention;
};

/** 附加到上下文文档的阶段元数据。 */
export type ContextDocumentMetadata = {
  runId: string;
  iteration: number;
  stage: "agent" | "verification" | "repair";
};

/** 在预测、预算、压缩或组装之前收集上下文。 */
export type ContextDocument = {
  sections: readonly ContextSection[];
  transcript: readonly LLMMessage[];
  metadata: ContextDocumentMetadata;
};

/** 法律模型记录加上旧交易所预测的工具结果。 */
export type TranscriptProjection = {
  messages: readonly LLMMessage[];
  archivedSections: readonly ContextSection[];
};

/** 从模型令牌限制派生的运行时上下文预算。 */
export type ContextBudget = {
  tokenLimit: number;
  maxContextTokens: number;
  reservedOutputTokens: number;
  /** @deprecated 对运行时部分使用 availableSectionTokens。 */
  maxInputTokens: number;
  systemPromptTokens: number;
  transcriptTokens: number;
  toolSchemaTokens: number;
  requestOverheadTokens: number;
  safetyMarginTokens: number;
  hardInputLimit: number;
  availableSectionTokens: number;
  sectionTokens: number;
  estimatedTotalInputTokens: number;
  estimatedTotalRequestTokens: number;
};

/** 在执行任何压缩策略之前产生的预算决策。 */
export type BudgetedContext = {
  budget: ContextBudget;
  sections: readonly ContextSection[];
  compressionRequired: boolean;
  diagnostics: {
    estimatedContextChars: number;
    estimatedContextTokens: number;
    compressionLimitTokens: number;
    compressionThresholdRatio: number;
  };
};

/** 显式节级截断状态。 */
export type ContextSectionUsageStatus = "included" | "partial" | "dropped";

/** 单个上下文部分的截断和注入详细信息。 */
export type ContextSectionUsage = {
  section: ContextSection;
  status: ContextSectionUsageStatus;
  originalLength: number;
  includedLength: number;
  formattedLength: number;
  originalTokens?: number;
  includedTokens?: number;
  formattedTokens?: number;
  reason?: string;
};

/** 上下文压缩器返回的结果。 */
export type ContextCompressionResult = {
  section: ContextSection;
  originalSection: ContextSection;
  compressed: boolean;
  originalChars: number;
  compressedChars: number;
  strategy?: string;
  omittedChars?: number;
  savedChars?: number;
  compressionRatio?: number;
  maxSectionChars?: number;
  originalTokens?: number;
  compressedTokens?: number;
  savedTokens?: number;
  tokenCompressionRatio?: number;
  maxSectionTokens?: number;
  reason?: string;
};

/** 构建运行时上下文时生成的诊断。 */
export type BuildContextDiagnostics = {
  stage: ContextDocumentMetadata["stage"];
  budget: ContextBudget;
  estimatedContextChars: number;
  estimatedContextTokens: number;
  compressionThresholdRatio: number;
  compressionTriggered: boolean;
  compressionLimitTokens: number;
  compressionResults: ContextCompressionResult[];
  contextTextTokens: number;
  systemPromptVersion: string;
  systemPromptTokens: number;
  systemPromptSectionTokens: Array<{id: string; tokens: number}>;
  transcriptTokensBefore: number;
  transcriptTokensAfter: number;
  toolSchemaTokens: number;
  requestOverheadTokens: number;
  safetyMarginTokens: number;
  estimatedTotalInputTokens: number;
  finalHeadroomTokens: number;
  archivedToolExchangeCount: number;
  summarizedMessageCount: number;
  droppedSectionCount: number;
  estimationErrorTokens?: number;
};

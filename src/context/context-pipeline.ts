import type {ResolvedSystemPrompt} from "../agent/prompt/index.js";
import {LLMClient, type BaseLLMClient} from "../llm/index.js";
import type {LLMClientConfig} from "../config/index.js";
import type {LLMGenerateInput, LLMTool} from "../llm/types.js";
import {PromptAssembler} from "./assembly/prompt-assembler.js";
import {ContextBudgeter} from "./budget/context-budgeter.js";
import {ContextCompressionPipeline} from "./budget/compression-pipeline.js";
import {RuleBasedContextCompressor} from "./budget/compressor.js";
import {
  createDefaultTokenEstimator,
  estimateRequestTokens,
  type TokenEstimator,
} from "./budget/token-estimator.js";
import {ContextTruncator} from "./budget/truncator.js";
import {ContextWindowExceededError} from "./errors.js";
import {
  ModelTranscriptSummarizer,
  TranscriptBudgeter,
  type TranscriptSummarizer,
} from "./transcript/transcript-budgeter.js";
import {TranscriptProjector} from "./transcript/transcript-projector.js";
import type {BuildContextDiagnostics, ContextDocument} from "./types.js";

export type ContextPipelineBuildInput = {
  document: ContextDocument;
  resolvedSystemPrompt: ResolvedSystemPrompt;
  tools?: readonly LLMTool[];
  tokenLimit: number;
};

export type ContextPipelineBuildResult = {
  request: LLMGenerateInput;
  diagnostics: BuildContextDiagnostics;
  compacted: boolean;
};

export interface ContextPipelineLike {
  build(input: ContextPipelineBuildInput): Promise<ContextPipelineBuildResult>;
}

/**
 * 上下文构建算法的高级组合选项。
 *
 * 允许用自定义实现替换各个管道阶段。
 */
export type ContextPipelineOptions = {
  transcriptProjector?: TranscriptProjector;
  transcriptBudgeter?: TranscriptBudgeter;
  tokenEstimator?: TokenEstimator;
  budgeter?: ContextBudgeter;
  compressionPipeline?: ContextCompressionPipeline;
  truncator?: ContextTruncator;
  promptAssembler?: PromptAssembler;
};

export type DefaultContextPipelineOptions = ContextPipelineOptions & {
  transcriptSummarizer?: TranscriptSummarizer;
  llm?: BaseLLMClient;
  llmConfig?: LLMClientConfig;
};

/**
 * 在 LLM 请求之前协调上下文构建管道。
 *
 * 管道负责：
 *
 * 1. 将内部记录投射到模型兼容的消息中。
 * 2. 计算令牌预算并分配上下文空间。
 * 3. 必要时压缩对话历史记录。
 * 4. 压缩上下文部分以减少令牌使用。
 * 5. 当超出限制时截断低优先级上下文。
 * 6. 组装最终的系统提示和消息列表。
 * 7. 估计最终请求大小。
 * 8. 生成可观察性诊断。
 * 9. 实施模型上下文窗口约束。
 *
 * ContextManager 应该只协调这个管道，而不应该
 * 取决于个人的优化策略。
 */
export class ContextPipeline implements ContextPipelineLike {
  private readonly transcriptProjector: TranscriptProjector;
  private readonly transcriptBudgeter: TranscriptBudgeter;
  private readonly tokenEstimator: TokenEstimator;
  private readonly budgeter: ContextBudgeter;
  private readonly compressionPipeline: ContextCompressionPipeline;
  private readonly truncator: ContextTruncator;
  private readonly promptAssembler: PromptAssembler;

  constructor(options: ContextPipelineOptions = {}) {
    this.tokenEstimator = options.tokenEstimator ?? createDefaultTokenEstimator();

    this.transcriptProjector = options.transcriptProjector ?? new TranscriptProjector();

    this.transcriptBudgeter =
      options.transcriptBudgeter ??
      new TranscriptBudgeter({
        tokenEstimator: this.tokenEstimator,
      });

    this.budgeter =
      options.budgeter ??
      new ContextBudgeter({
        tokenEstimator: this.tokenEstimator,
      });

    this.compressionPipeline =
      options.compressionPipeline ??
      new ContextCompressionPipeline({
        compressor: new RuleBasedContextCompressor({
          tokenEstimator: this.tokenEstimator,
        }),
        tokenEstimator: this.tokenEstimator,
      });

    this.truncator =
      options.truncator ??
      new ContextTruncator({
        tokenEstimator: this.tokenEstimator,
      });

    this.promptAssembler = options.promptAssembler ?? new PromptAssembler();
  }

  /** 执行完整的上下文构建并验证最终请求预算。 */
  async build(input: ContextPipelineBuildInput): Promise<ContextPipelineBuildResult> {
    const tools = input.tools ?? [];
    let projection = this.transcriptProjector.project(input.document.transcript);
    const baseSystemPrompt = input.resolvedSystemPrompt.content;
    let budgeted = this.budgeter.budget(
      input.document,
      projection,
      input.tokenLimit,
      baseSystemPrompt,
      tools,
    );

    const fixedOverflow = Math.max(
      0,
      budgeted.budget.estimatedTotalInputTokens -
        budgeted.diagnostics.estimatedContextTokens -
        budgeted.budget.hardInputLimit,
    );

    let transcriptResult = {
      messages: projection.messages,
      tokensBefore: budgeted.budget.transcriptTokens,
      tokensAfter: budgeted.budget.transcriptTokens,
      summarizedMessageCount: 0,
    };

    if (fixedOverflow > 0) {
      transcriptResult = await this.transcriptBudgeter.compact(
        projection.messages,
        Math.max(0, budgeted.budget.transcriptTokens - fixedOverflow),
      );

      projection = {
        ...projection,
        messages: transcriptResult.messages,
      };

      budgeted = this.budgeter.budget(
        input.document,
        projection,
        input.tokenLimit,
        baseSystemPrompt,
        tools,
      );
    }

    const compression = this.compressionPipeline.process(budgeted);
    const truncation = this.truncator.truncate(compression.sections, budgeted.budget);
    const systemPrompt = this.promptAssembler.assembleSystemPrompt(
      input.resolvedSystemPrompt,
      truncation.contextText,
    );

    const messages = this.promptAssembler.assembleWithSystemPrompt(
      systemPrompt,
      projection,
    );

    const finalEstimate = estimateRequestTokens(this.tokenEstimator, messages, tools);

    const sectionTokens = this.tokenEstimator.countText(truncation.contextText);

    const finalBudget = {
      ...budgeted.budget,
      sectionTokens,
      estimatedTotalInputTokens: finalEstimate.totalTokens,
      estimatedTotalRequestTokens:
        finalEstimate.totalTokens +
        budgeted.budget.reservedOutputTokens +
        budgeted.budget.safetyMarginTokens,
    };

    const diagnostics: BuildContextDiagnostics = {
      stage: input.document.metadata.stage,
      budget: finalBudget,
      estimatedContextChars: compression.estimatedContextChars,
      estimatedContextTokens: compression.estimatedContextTokens,
      compressionThresholdRatio: compression.thresholdRatio,
      compressionTriggered: compression.triggered,
      compressionLimitTokens: compression.compressionLimitTokens,
      compressionResults: compression.results,
      contextTextTokens: sectionTokens,
      systemPromptVersion: input.resolvedSystemPrompt.version,
      systemPromptTokens: this.tokenEstimator.countText(systemPrompt),
      systemPromptSectionTokens: input.resolvedSystemPrompt.sections.map((section) => ({
        id: section.id,
        tokens: this.tokenEstimator.countText(`# ${section.title}\n${section.content}`),
      })),
      transcriptTokensBefore: transcriptResult.tokensBefore,
      transcriptTokensAfter: transcriptResult.tokensAfter,
      toolSchemaTokens: finalBudget.toolSchemaTokens,
      requestOverheadTokens: finalEstimate.overheadTokens,
      safetyMarginTokens: finalBudget.safetyMarginTokens,
      estimatedTotalInputTokens: finalEstimate.totalTokens,
      finalHeadroomTokens: finalBudget.hardInputLimit - finalEstimate.totalTokens,
      archivedToolExchangeCount: projection.archivedSections.length,
      summarizedMessageCount: transcriptResult.summarizedMessageCount,
      droppedSectionCount: truncation.droppedSections.length,
    };

    if (finalEstimate.totalTokens > finalBudget.hardInputLimit) {
      throw new ContextWindowExceededError(
        "Model request cannot fit the configured context window after safe compaction.",
        {
          tokenLimit: finalBudget.maxContextTokens,
          hardInputLimit: finalBudget.hardInputLimit,
          systemPromptTokens: finalBudget.systemPromptTokens,
          transcriptTokens: finalBudget.transcriptTokens,
          toolSchemaTokens: finalBudget.toolSchemaTokens,
          requestOverheadTokens: finalEstimate.overheadTokens,
          sectionTokens,
        },
        diagnostics,
      );
    }

    return {
      request: {
        messages,
        tools,
      },
      diagnostics,
      compacted:
        transcriptResult.summarizedMessageCount > 0 ||
        truncation.droppedSections.length > 0,
    };
  }
}

/**
 * Creates a default context pipeline with shared dependencies.
 *
 * All internal stages share the same TokenEstimator to ensure
 * consistent token calculation across budgeting, compression,
 * truncation, and validation.
 */
export function createDefaultContextPipeline(
  options: DefaultContextPipelineOptions = {},
): ContextPipeline {
  const {transcriptSummarizer, llm, llmConfig, ...pipelineOptions} = options;
  const tokenEstimator = pipelineOptions.tokenEstimator ?? createDefaultTokenEstimator();

  const summaryClient = llm ?? (llmConfig ? new LLMClient(llmConfig) : undefined);

  const resolvedTranscriptSummarizer =
    transcriptSummarizer ??
    (summaryClient ? new ModelTranscriptSummarizer(summaryClient) : undefined);

  const transcriptBudgeter =
    pipelineOptions.transcriptBudgeter ??
    new TranscriptBudgeter({
      tokenEstimator,
      summarizer: resolvedTranscriptSummarizer,
    });

  return new ContextPipeline({
    ...pipelineOptions,
    tokenEstimator,
    transcriptBudgeter,
  });
}

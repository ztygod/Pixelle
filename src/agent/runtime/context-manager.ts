import type {LLMGenerateInput, LLMTool} from "../../llm/types.js";
import {SystemPromptService, type ResolvedSystemPrompt} from "../prompt/index.js";
import {
  ContextCollector,
  ContextWindowExceededError,
  createDefaultContextPipeline,
  type BuildContextDiagnostics,
  type ContextPipelineLike,
  type ContextDocument,
  type ContextDocumentMetadata,
  type ContextSection,
} from "../../context/index.js";
import type {
  AgentModelResponse,
  AgentRuntimeConfig,
  AgentToolResult,
  AgentContextProvider,
} from "../types.js";
import {stringifyToolResult} from "../runtime-utils.js";
import type {AgentMemory} from "./memory.js";
import type {AgentObserver} from "./observer.js";
import type {AgentRunState} from "./run-state.js";

/**
 * 用于构建和维护模型记录的依赖项。
 *
 * ContextManager 协调上下文收集、转换和生命周期
 * 在向语言模型发送请求之前进行管理。
 */
export type ContextManagerOptions = {
  /**
   * 用于提示生成的规范化代理配置，
   * 上下文策略和令牌限制约束。
   */
  config: AgentRuntimeConfig;

  /**
   * 负责加载和管理的内存实现
   * 跨代理运行的持久上下文知识。
   */
  memory: AgentMemory;

  /**
   * 观察者用于发出上下文生命周期事件，例如
   * 上下文构建、压缩、截断和完成。
   */
  observer: AgentObserver;

  /**
   * 每次运行期间执行的 Agent 级上下文提供器
   * 收集额外的运行时上下文。
   *
   * 示例：
   * - 工作区信息
   * - 环境元数据
   * - 外部知识来源
   */
  contextProviders?: readonly AgentContextProvider[];

  /**
   * 负责收集原始上下文源的组件
   * 构建模型转录所需的。
   */
  collector?: ContextCollector;

  /**
   * 管道负责将收集到的上下文转换为
   * 模型就绪的转录本。
   *
   * 处理诸如以下的操作：
   * - 转录投影
   * - 令牌预算
   * - 上下文压缩
   * - 截断
   * - 提示词组装
   */
  pipeline?: ContextPipelineLike;

  /**
   * 负责解决和构建系统提示的服务
   * 用于当前代理执行。
   */
  systemPromptService?: SystemPromptService;
};

export type BuildModelRequestOptions = {
  stage: ContextDocumentMetadata["stage"];
  additionalSections?: readonly ContextSection[];
  tools?: readonly LLMTool[];
};

/** 构建模型上下文并拥有助理/工具轮换的转录本突变。 */
export class ContextManager {
  private readonly collector: ContextCollector;
  private readonly pipeline: ContextPipelineLike;
  private readonly systemPromptService: SystemPromptService;
  private readonly runStates = new WeakMap<AgentRunState, ContextManagerRunState>();

  /** 使用静态代理级上下文提供器创建上下文管理器。 */
  constructor(private readonly options: ContextManagerOptions) {
    this.collector =
      options.collector ??
      new ContextCollector({
        memory: options.memory,
        contextProviders: options.contextProviders,
      });
    this.pipeline =
      options.pipeline ?? createDefaultContextPipeline({llmConfig: options.config.llm});
    this.systemPromptService = options.systemPromptService ?? new SystemPromptService();
  }

  /** 初始化运行的静态上下文源和可变转录本。 */
  async prepare(run: AgentRunState): Promise<void> {
    const prompt = this.resolveSystemPrompt(run);
    const document = await this.collector.collect(run);
    this.initializeRunState(run, document, prompt);
    run.messages.push(...(run.input.messages ?? []));
    run.messages.push({role: "user", content: run.input.prompt});
  }

  /** 使用动态运行时上下文构建新的模型记录。 */
  async buildModelRequest(
    run: AgentRunState,
    options: BuildModelRequestOptions,
  ): Promise<LLMGenerateInput> {
    const state = this.getRunState(run);
    const document: ContextDocument = {
      ...state.document,
      sections: [...state.document.sections, ...(options.additionalSections ?? [])],
      transcript: run.messages,
      metadata: {
        ...state.document.metadata,
        iteration: run.iteration,
        stage: options.stage,
      },
    };
    try {
      const result = await this.pipeline.build({
        document,
        resolvedSystemPrompt: state.prompt,
        tools: options.tools,
        tokenLimit: this.options.config.runtime.tokensLimit,
      });
      this.recordAndObserveContextBuild(run, state, result.diagnostics);
      if (result.compacted) {
        this.options.observer.contextCompacted(run, result.diagnostics);
      }
      return result.request;
    } catch (error) {
      if (error instanceof ContextWindowExceededError && error.diagnostics) {
        this.recordAndObserveContextBuild(run, state, error.diagnostics);
        this.options.observer.contextBudgetFailed(run, error.diagnostics);
      }
      throw error;
    }
  }

  /** 将标准化的助理响应附加到记录中。 */
  appendAssistantResponse(run: AgentRunState, response: AgentModelResponse): void {
    run.messages.push({
      role: "assistant",
      content: response.content,
      toolCalls: response.toolCalls,
    });
  }

  /** 将模型可读的工具结果消息附加到记录中。 */
  appendToolResults(run: AgentRunState, toolResults: readonly AgentToolResult[]): void {
    for (const toolResult of toolResults) {
      run.messages.push({
        role: "tool",
        toolCallId: toolResult.call.id,
        name: toolResult.call.name,
        content: stringifyToolResult(toolResult.result),
      });
    }
  }

  /** 为内存实现提供了保存运行知识的机会。 */
  async save(run: AgentRunState): Promise<void> {
    await this.options.memory.saveRunMemory?.(run);
  }

  private initializeRunState(
    run: AgentRunState,
    document: ContextDocument,
    prompt: ResolvedSystemPrompt,
  ): void {
    const state: ContextManagerRunState = {
      document: {...document, sections: [...document.sections]},
      prompt,
      contextBuilds: [],
    };
    this.runStates.set(run, state);
    run.context.contextBuilds = state.contextBuilds;
  }

  private getRunState(run: AgentRunState): ContextManagerRunState {
    const state = this.runStates.get(run);
    if (state) {
      return state;
    }

    const fallbackState: ContextManagerRunState = {
      document: {
        sections: [],
        transcript: run.messages,
        metadata: {runId: run.runId, iteration: run.iteration, stage: "agent"},
      },
      prompt: this.resolveSystemPrompt(run),
      contextBuilds: [],
    };
    this.runStates.set(run, fallbackState);
    run.context.contextBuilds = fallbackState.contextBuilds;
    return fallbackState;
  }

  private recordContextBuild(
    run: AgentRunState,
    state: ContextManagerRunState,
    diagnostics: BuildContextDiagnostics | undefined,
  ): void {
    state.contextBuilds.push({iteration: run.iteration, diagnostics});
    run.context.lastContextBuildDiagnostics = diagnostics;
    run.context.contextBuilds = state.contextBuilds;
  }

  private recordAndObserveContextBuild(
    run: AgentRunState,
    state: ContextManagerRunState,
    diagnostics: BuildContextDiagnostics,
  ): void {
    this.recordContextBuild(run, state, diagnostics);
    this.options.observer.contextBuilt(run, diagnostics.estimatedTotalInputTokens);
  }

  private resolveSystemPrompt(run: AgentRunState): ResolvedSystemPrompt {
    return this.systemPromptService.resolve({
      mode: run.input.mode ?? "edit",
      configInstructions: this.options.config.runtime.systemInstructions,
      runInstructions: run.input.systemInstructions ?? [],
    });
  }
}

/** 创建默认上下文管理器。 */
export function createContextManager(options: ContextManagerOptions): ContextManager {
  return new ContextManager(options);
}

type ContextManagerRunState = {
  document: ContextDocument;
  prompt: ResolvedSystemPrompt;
  contextBuilds: Array<{
    iteration: number;
    diagnostics?: BuildContextDiagnostics;
  }>;
};

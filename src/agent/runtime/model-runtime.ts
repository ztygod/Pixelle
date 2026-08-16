import {LLMClient, type BaseLLMClient} from "../../llm/index.js";
import type {LLMGenerateInput} from "../../llm/types.js";
import {
  ContextWindowExceededError,
  createDefaultTokenEstimator,
  DefaultContextBudgetPolicy,
  estimateRequestTokens,
} from "../../context/index.js";
import {mergeUsage, missingLLMClient} from "../runtime-utils.js";
import type {
  AgentModelRequest,
  AgentModelResponse,
  AgentRuntimeConfig,
} from "../types.js";
import type {AgentMiddlewarePipeline} from "../middleware.js";
import type {AgentObserver} from "./observer.js";
import type {AgentRunState} from "./run-state.js";

/** 用于调用配置的语言模型的依赖项。 */
export type ModelRuntimeOptions = {
  /** 模型设置和重试/超时选项的标准化配置。 */
  config: AgentRuntimeConfig;
  /** 可选模型客户端覆盖。 */
  llm?: BaseLLMClient;
  /** 用于模型请求/响应钩子的中间件管道。 */
  middleware: AgentMiddlewarePipeline;
  /** 用于流式增量和模型生命周期钩子的观察器。 */
  observer: AgentObserver;
};

/** 封装模型请求、流回退、使用情况统计和中间件。 */
export class ModelRuntime {
  private readonly llm: BaseLLMClient;

  /** 从显式客户端或标准化 LLM 配置创建模型运行时。 */
  constructor(private readonly options: ModelRuntimeOptions) {
    this.llm =
      options.llm ??
      (options.config.llm ? new LLMClient(options.config.llm) : missingLLMClient());
  }

  /** 为当前运行生成一份助理响应并更新运行使用情况/内容。 */
  async generate(
    input: Omit<LLMGenerateInput, "timeoutMs" | "maxRetries">,
    run: AgentRunState,
  ): Promise<AgentModelResponse> {
    const request = await this.options.middleware.beforeModel(
      {
        ...input,
        timeoutMs: this.options.config.llm?.timeoutMs,
        maxRetries: this.options.config.llm?.maxRetries,
        iteration: run.iteration,
        runId: run.runId,
      },
      run.context,
    );
    const estimate = estimateRequestTokens(
      createDefaultTokenEstimator(),
      request.messages,
      request.tools,
    );
    const guardBudget = new DefaultContextBudgetPolicy().createBudget({
      tokenLimit: this.options.config.runtime.tokensLimit,
      sectionTokens: estimate.totalTokens,
    });
    if (estimate.totalTokens > guardBudget.hardInputLimit) {
      throw new ContextWindowExceededError(
        "Model request exceeded the context budget after model middleware.",
        {
          tokenLimit: guardBudget.maxContextTokens,
          hardInputLimit: guardBudget.hardInputLimit,
          systemPromptTokens: 0,
          transcriptTokens: estimate.messageTokens,
          toolSchemaTokens: estimate.toolSchemaTokens,
          requestOverheadTokens: estimate.overheadTokens,
          sectionTokens: 0,
        },
      );
    }
    const response = await this.generateStreamingModelResponse(request, run);
    const modelResponse = await this.options.middleware.afterModel(
      {
        ...response,
        iteration: run.iteration,
        runId: run.runId,
      },
      run.context,
    );
    run.usage = mergeUsage(run.usage, modelResponse.usage);
    if (
      typeof modelResponse.usage?.inputTokens === "number" &&
      run.context.lastContextBuildDiagnostics
    ) {
      run.context.lastContextBuildDiagnostics.estimationErrorTokens =
        modelResponse.usage.inputTokens - estimate.totalTokens;
    }
    run.content = modelResponse.content || run.content;
    this.options.observer.modelCompleted(run, modelResponse);
    return modelResponse;
  }

  private async generateStreamingModelResponse(
    request: AgentModelRequest,
    run: AgentRunState,
  ): Promise<Omit<AgentModelResponse, "iteration" | "runId">> {
    let streamedContent = "";
    let emittedContent = false;
    let finalResponse: Omit<AgentModelResponse, "iteration" | "runId"> | undefined;

    try {
      for await (const chunk of this.llm.stream(request)) {
        if (chunk.type === "content_delta") {
          streamedContent += chunk.content;
          emittedContent = true;
          this.options.observer.assistantDelta(run, chunk.content);
          continue;
        }

        if (chunk.type === "done") {
          finalResponse = {
            ...chunk.response,
            content: chunk.response.content || streamedContent,
          };
        }
      }
    } catch (error) {
      if (emittedContent) {
        throw error;
      }

      return this.llm.generate(request);
    }

    return finalResponse ?? this.llm.generate(request);
  }
}

/** 创建默认模型运行时。 */
export function createModelRuntime(options: ModelRuntimeOptions): ModelRuntime {
  return new ModelRuntime(options);
}

import {loadAgentConfig, type AgentConfig} from "../config/index.js";
import {EventBus, type PixelleEvent} from "../events/index.js";
import {createDefaultContextPipeline} from "../context/index.js";
import {AgentMiddlewarePipeline} from "./middleware.js";
import {
  AgentRunState,
  createAgentObserver,
  createChangeRuntime,
  createContextManager,
  createModelRuntime,
  createNoopMemory,
  createRuntimePolicy,
  createToolRuntime,
  createVerificationPipeline,
  createWorkspaceService,
  registerToolRuntimeRun,
  unregisterToolRuntimeRun,
  type AgentMemory,
  type AgentObserver,
  type ChangeRuntime,
  type ContextManager,
  type ModelRuntime,
  type RuntimePolicy,
  type ToolRuntime,
  type VerificationPipeline,
  type WorkspaceService,
} from "./runtime/index.js";
import {DEFAULT_MAX_ITERATIONS, normalizeConfig} from "./runtime-utils.js";
import type {
  AgentMiddleware,
  AgentOptions,
  AgentRunInput,
  AgentRunResult,
  AgentRuntimeConfig,
  CreateAgentRuntimeFromConfigOptions,
  RunInternalOptions,
  StreamQueueItem,
} from "./types.js";

/**
 * 用于模块化编码代理运行时的瘦编排器。
 *
 * 代理协调模型调用、工具执行、上下文管理、
 * 工作区准备、变更跟踪、验证、事件和中间件。
 * 具体的运行时行为被委托给专用的运行时模块。
 */
export class Agent {
  // 此代理实例的规范化运行时配置。
  readonly config: AgentRuntimeConfig;

  // 共享事件总线用于发布 Pixelle 运行时事件。
  readonly eventBus: EventBus<PixelleEvent>;

  // 处理模型请求、流式传输、重试和响应规范化。
  private readonly model: ModelRuntime;

  // 管理工具模式、工具执行、权限和工具结果。
  private readonly tools: ToolRuntime;

  // 为每次运行构建和更新模型可见上下文。
  private readonly context: ContextManager;

  // 准备并检查当前工作区。
  private readonly workspace: WorkspaceService;

  // 加载和存储代理、项目或用户内存。
  private readonly memory: AgentMemory;

  // 集中运行时权限、命令策略和安全决策。
  private readonly policy: RuntimePolicy;

  // 跟踪文件更改、检查点、差异和回滚行为。
  private readonly changes: ChangeRuntime;

  // 在代理执行后运行验证和修复流程。
  private readonly verification: VerificationPipeline;

  // 发布 UI、流式传输和观察者的生命周期事件。
  private readonly observer: AgentObserver;

  // 在此代理实例上注册的中间件的可变列表。
  private readonly middleware: AgentMiddleware[];

  // 围绕运行、模型调用和工具调用执行中间件钩子。
  private readonly middlewarePipeline: AgentMiddlewarePipeline;

  /**
   * 根据显式依赖项和运行时配置创建代理运行时。
   *
   * 缺少的依赖项是使用默认的模块化运行时初始化的
   * 实现，而注入的依赖项可以覆盖任何子系统。
   */
  constructor(options: AgentOptions) {
    this.config = normalizeConfig(options.config);
    this.eventBus = options.eventBus ?? new EventBus<PixelleEvent>();
    this.middleware = [...(options.middleware ?? [])];
    this.middlewarePipeline = new AgentMiddlewarePipeline(this.middleware);

    this.observer = options.observer ?? createAgentObserver({eventBus: this.eventBus});
    this.policy =
      options.policy ??
      createRuntimePolicy({
        config: this.config.permissions,
        permissions: options.permissions,
        commandPolicy: options.commandPolicy,
      });
    this.workspace =
      options.workspace ??
      createWorkspaceService({
        workspaceRoot: this.config.runtime.workspaceDir,
        scanner: options.workspaceScanner,
      });
    this.memory = options.memory ?? createNoopMemory();
    this.changes =
      options.changes ??
      createChangeRuntime({
        config: this.config,
        workspace: this.workspace,
        policy: this.policy,
        observer: this.observer,
        checkpointStore: options.checkpointStore,
      });
    this.tools =
      options.tools ??
      createToolRuntime({
        config: this.config,
        workspace: this.workspace,
        policy: this.policy,
        changes: this.changes,
        observer: this.observer,
        middleware: this.middlewarePipeline,
        toolRegistry: options.toolRegistry,
        toolRunner: options.toolRunner,
      });
    this.model =
      options.model ??
      createModelRuntime({
        config: this.config,
        llm: options.llm,
        middleware: this.middlewarePipeline,
        observer: this.observer,
      });
    this.context =
      options.context ??
      createContextManager({
        config: this.config,
        memory: this.memory,
        observer: this.observer,
        contextProviders: options.contextProviders,
        pipeline: createDefaultContextPipeline({
          transcriptSummarizer: options.transcriptSummarizer,
          llm: options.llm,
          llmConfig: this.config.llm,
        }),
      });
    this.verification =
      options.verification ??
      createVerificationPipeline({
        config: this.config,
        workspace: this.workspace,
        policy: this.policy,
        tools: this.tools,
        model: this.model,
        context: this.context,
        changes: this.changes,
        observer: this.observer,
        verifier: options.verifier,
      });
  }

  /**
   * 注册中间件并返回一个删除它的处理程序。
   */
  use(middleware: AgentMiddleware): () => void {
    this.middleware.push(middleware);

    return () => {
      const index = this.middleware.indexOf(middleware);
      if (index >= 0) {
        this.middleware.splice(index, 1);
      }
    };
  }

  /**
   * 运行代理完成并返回最终结果。
   */
  run(input: AgentRunInput): Promise<AgentRunResult> {
    return this.runInternal(input, {});
  }

  /**
   * 运行代理并生成生命周期事件。
   */
  async *stream(input: AgentRunInput): AsyncIterable<PixelleEvent> {
    const queue: StreamQueueItem[] = [];
    const waiters: Array<() => void> = [];

    const push = (item: StreamQueueItem): void => {
      queue.push(item);
      waiters.splice(0).forEach((resolve) => resolve());
    };

    const runPromise = this.runInternal(input, {
      eventSink: (event) => push({type: "event", event}),
    })
      .then(() => push({type: "done"}))
      .catch((error: unknown) => push({type: "error", error}));

    try {
      while (true) {
        if (!queue.length) {
          await new Promise<void>((resolve) => waiters.push(resolve));
        }

        const item = queue.shift();
        if (!item) {
          continue;
        }

        if (item.type === "event") {
          yield item.event;
          continue;
        }

        if (item.type === "error") {
          throw item.error;
        }

        break;
      }
    } finally {
      await runPromise;
    }
  }

  /**
   * 单次运行执行完整的代理工作流程。
   *
   * 工作流程准备运行时状态、构建模型上下文、执行
   * 模型/工具迭代，验证结果，可选择回滚更改，
   * 并返回最终的运行结果。
   */
  private async runInternal(
    input: AgentRunInput,
    options: RunInternalOptions,
  ): Promise<AgentRunResult> {
    const run = new AgentRunState({
      agent: this,
      config: this.config,
      input,
      internalOptions: options,
    });
    const maxIterations =
      input.maxIterations ?? this.config.runtime.maxIterations ?? DEFAULT_MAX_ITERATIONS;

    registerToolRuntimeRun(run);

    try {
      await this.executeRun(run, maxIterations);
    } catch (error) {
      run.fail(error);
    }

    return this.finalizeRun(run);
  }

  /** 执行用户工作，无需进行终端清理或结果发布。 */
  private async executeRun(run: AgentRunState, maxIterations: number): Promise<void> {
    this.observer.runStarted(run);
    await this.middlewarePipeline.beforeAgentRun(run.context);

    run.task.status = "planning";
    await this.workspace.prepare(run);
    this.changes.prepare(run);
    await this.context.prepare(run);

    run.task.status = "executing";
    while (run.canContinue(maxIterations)) {
      run.nextIteration();
      this.observer.assistantStage(run);

      const response = await this.model.generate(
        await this.context.buildModelRequest(run, {
          stage: "agent",
          tools: this.tools.schemas(),
        }),
        run,
      );
      this.context.appendAssistantResponse(run, response);

      if (!response.toolCalls.length) {
        run.complete(response.content);
        break;
      }

      const toolResults = await this.tools.execute(
        run,
        response.toolCalls.map((toolCall) => ({
          ...toolCall,
          iteration: run.iteration,
        })),
      );
      this.context.appendToolResults(run, toolResults);
      await this.changes.checkpoint(run);
    }

    if (run.input.signal?.aborted) {
      run.stopReason = "aborted";
    } else if (run.iteration >= maxIterations && run.stopReason === "completed") {
      run.stopReason = "max_iterations";
    }

    if (run.stopReason !== "aborted") {
      await this.verification.verifyAndRepair(run, maxIterations);
    }
  }

  /** 运行每个终端操作一次，同时保留主要运行结果。 */
  private async finalizeRun(run: AgentRunState): Promise<AgentRunResult> {
    let result: AgentRunResult | undefined;

    try {
      if (this.shouldRollback(run)) {
        try {
          run.finalization.rollback = await this.changes.rollback(run);
        } catch (error) {
          run.finalization.rollback = {
            status: "failed",
            restoredFiles: [],
            conflicts: [
              {path: "", message: error instanceof Error ? error.message : String(error)},
            ],
          };
          run.recordFinalizationIssue("rollback", error);
        }
      }

      this.finalizeTaskStatus(run);

      try {
        await this.context.save(run);
      } catch (error) {
        run.recordFinalizationIssue("memory", error);
      }

      try {
        result = await this.middlewarePipeline.afterAgentRun(run.toResult(), run.context);
      } catch (error) {
        run.recordFinalizationIssue("middleware", error);
      }

      this.observer.runTerminated(run);
    } finally {
      unregisterToolRuntimeRun(run);
      run.task.updatedAt = Date.now();
    }

    return result ?? run.toResult();
  }

  private shouldRollback(run: AgentRunState): boolean {
    return (
      run.stopReason !== "completed" &&
      (run.input.rollbackOnFailure ?? this.config.runtime.rollbackOnFailure)
    );
  }

  private finalizeTaskStatus(run: AgentRunState): void {
    if (run.stopReason === "completed") {
      run.task.status = "completed";
    } else if (run.stopReason === "aborted") {
      run.task.status = "cancelled";
    } else {
      run.task.status = "failed";
    }

    run.task.updatedAt = Date.now();
  }
}

/**
 * 为喜欢明确的 CodingAgent 名称的消费者保留别名。
 */
export const CodingAgent = Agent;

/**
 * 从完整代理选项或加载的配置创建代理运行时。
 */
export function createAgentRuntime(options: AgentOptions): Agent;
export function createAgentRuntime(config: AgentConfig): Agent;
export function createAgentRuntime(input: AgentOptions | AgentConfig): Agent {
  if ("runtime" in input && "llm" in input) {
    return new Agent({config: input});
  }

  return new Agent(input as AgentOptions);
}

/**
 * 通过从 pixelle.toml 加载 Pixelle 配置来创建产品运行时。
 */
export async function createAgentRuntimeFromConfig(
  options: CreateAgentRuntimeFromConfigOptions = {},
): Promise<Agent> {
  const {cwd, configFile, ...injections} = options;
  const config = await loadAgentConfig({cwd, configFile});

  return new Agent({
    ...injections,
    config,
  });
}

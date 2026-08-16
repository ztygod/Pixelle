import {
  createDefaultToolRegistry,
  toLLMToolParametersSchema,
  ToolRunner,
  type ToolRegistry,
  type ToolRunnerEvent,
} from "../../tool/index.js";
import type {LLMTool} from "../../llm/types.js";
import {createToolContext} from "../runtime-utils.js";
import type {AgentMiddlewarePipeline} from "../middleware.js";
import type {AgentToolCall, AgentToolResult, AgentRuntimeConfig} from "../types.js";
import type {AgentObserver} from "./observer.js";
import type {AgentRunState} from "./run-state.js";
import type {RuntimePolicy} from "./policy.js";
import type {ChangeRuntime} from "./change-runtime.js";
import type {WorkspaceService} from "./workspace-service.js";

/** 用于公开和执行运行时工具的依赖项。 */
export type ToolRuntimeOptions = {
  /** 为工具运行时选项保留的规范化代理配置。 */
  config: AgentRuntimeConfig;
  /** 为工具提供工作区根目录的工作区服务。 */
  workspace: WorkspaceService;
  /** 用于解决工具权限和命令检查的运行时策略。 */
  policy: RuntimePolicy;
  /** 更改提供运行范围文件编写器的运行时。 */
  changes: ChangeRuntime;
  /** 观察者用于发出工具生命周期事件。 */
  observer: AgentObserver;
  /** 用于工具前置/后置钩子的中间件管道。 */
  middleware: AgentMiddlewarePipeline;
  /** 可选工具注册表覆盖。 */
  toolRegistry?: ToolRegistry;
  /** 自定义执行行为的可选运行程序覆盖。 */
  toolRunner?: ToolRunner;
};

/** 管理工具模式、执行上下文构造和工具生命周期事件。 */
export class ToolRuntime {
  private readonly registry: ToolRegistry;
  private readonly runner: ToolRunner;

  /** 使用默认注册表和 ToolRunner（如果省略）创建工具运行时。 */
  constructor(private readonly options: ToolRuntimeOptions) {
    this.registry = options.toolRegistry ?? createDefaultToolRegistry();
    this.runner =
      options.toolRunner ??
      new ToolRunner(this.registry, {
        onEvent: (event) => this.handleRunnerEvent(event),
      });
  }

  /** 返回用于模型请求且与提供器无关的工具模式。 */
  schemas(): LLMTool[] {
    return this.registry.listDefinitions().map((definition) => ({
      name: definition.name,
      description: definition.description,
      inputSchema: toLLMToolParametersSchema(definition.parameters),
    }));
  }

  /** 按顺序执行模型请求的工具调用并记录运行状态的结果。 */
  async execute(
    run: AgentRunState,
    toolCalls: readonly AgentToolCall[],
  ): Promise<AgentToolResult[]> {
    const results: AgentToolResult[] = [];

    for (const call of toolCalls) {
      const toolCall = await this.options.middleware.beforeTool(call, run.context);
      this.options.observer.toolStarted(run, toolCall);
      const result = await this.runner.run(
        toolCall.name,
        toolCall.arguments,
        createToolContext({
          workspaceRoot: this.options.workspace.root,
          signal: run.input.signal,
          basePermissions: this.options.policy.toolPermissions(),
          runPermissions: run.input.permissions,
          fileWriter: run.context.fileWriter,
          workspaceProfile: run.workspaceProfile,
          commandPolicy: this.options.policy.commandPolicy,
          toolPolicy: this.options.policy.toolPolicy,
        }),
        {
          callId: toolCall.id,
          metadata: this.options.observer.metadata(run),
        },
      );
      const toolResult = await this.options.middleware.afterTool(
        {call: toolCall, result},
        run.context,
      );
      run.toolResults.push(toolResult);
      results.push(toolResult);
      this.options.observer.toolCompleted(run, toolCall, toolResult.result);
    }

    return results;
  }

  private handleRunnerEvent(event: ToolRunnerEvent): void {
    const run = this.findRunForEvent(event);
    if (!run || event.type !== "runner.tool.streamed") {
      return;
    }

    this.options.observer.toolStreamed(
      run,
      {
        id: event.callId,
        name: event.toolName,
        arguments: {},
        iteration: run.iteration,
      },
      event.stream,
    );
  }

  private findRunForEvent(event: ToolRunnerEvent): AgentRunState | undefined {
    const traceId =
      typeof event.metadata?.traceId === "string" ? event.metadata.traceId : undefined;
    return traceId ? activeRunsByTraceId.get(traceId) : undefined;
  }
}

/** 活动运行查找用于将 ToolRunner 流事件路由回其运行。 */
const activeRunsByTraceId = new Map<string, AgentRunState>();

/** 注册一个运行，以便 ToolRunner 流回调可以找到观察者元数据。 */
export function registerToolRuntimeRun(run: AgentRunState): void {
  activeRunsByTraceId.set(run.traceId, run);
}

/** 从 ToolRunner 流事件查找表中删除运行。 */
export function unregisterToolRuntimeRun(run: AgentRunState): void {
  activeRunsByTraceId.delete(run.traceId);
}

/** 创建默认工具运行时。 */
export function createToolRuntime(options: ToolRuntimeOptions): ToolRuntime {
  return new ToolRuntime(options);
}

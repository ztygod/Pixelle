import {randomUUID} from "node:crypto";

import type {LLMMessage, LLMUsage} from "../../llm/types.js";
import type {
  ChangeSet,
  TaskRun,
  VerificationResult,
  WorkspaceProfile,
} from "../../runtime/index.js";
import type {
  AgentRunContext,
  AgentRunInput,
  AgentRunResult,
  AgentRuntimeConfig,
  AgentFinalization,
  AgentStopReason,
  AgentToolResult,
  RunInternalOptions,
} from "../types.js";

/** 创建一个运行范围的状态对象所需的依赖项和用户输入。 */
export type AgentRunStateOptions = {
  /** 向遗留中间件和上下文提供者公开的代理实例。 */
  agent: AgentRunContext["agent"];
  /** 用于此运行的标准化运行时配置。 */
  config: AgentRuntimeConfig;
  /** 面向用户的运行输入。 */
  input: AgentRunInput;
  /** Agent.run() 和 Agent.stream() 使用的内部流/会话覆盖。 */
  internalOptions?: RunInternalOptions;
};

/** 一个代理运行的所有运行时模块共享的可变状态容器。 */
export class AgentRunState {
  /** 此逻辑运行稳定 ID。 */
  readonly runId: string;
  /** 对话/会话 ID;默认为运行 ID。 */
  readonly sessionId: string;
  /** 关联 ID 复制到发出的事件元数据中。 */
  readonly traceId: string;
  /** 运行的原始用户输入。 */
  readonly input: AgentRunInput;
  /** 任务生命周期摘要出现在最终结果中。 */
  readonly task: TaskRun;
  /** 运行期间积累的完整模型转录本。 */
  readonly messages: LLMMessage[] = [];
  /** 由模型请求的工具调用生成的标准化工具结果。 */
  readonly toolResults: AgentToolResult[] = [];
  /** 由工具创建的检查点变更集。 */
  readonly changes: ChangeSet[] = [];
  /** 验证命令是初始尝试和修复尝试的结果。 */
  readonly verification: VerificationResult[] = [];
  /** 传递给中间件和上下文提供者的兼容性上下文。 */
  readonly context: AgentRunContext;
  /** 内部运行选项，包括流事件接收器。 */
  readonly internalOptions: RunInternalOptions;

  /** 在构建上下文前发现的工作区元数据。 */
  workspaceProfile?: WorkspaceProfile;
  /** 最新的助手内容用作最终面向用户的输出。 */
  content = "";
  /** 所有模型调用的累积模型使用情况。 */
  usage?: LLMUsage;
  /** 代理循环停止的原因。 */
  stopReason: AgentStopReason = "completed";
  /** 当前模型/工具循环迭代。 */
  iteration = 0;
  /** 更改运行时返回的最新检查点路径。 */
  checkpointPath?: string;
  /** 运行意外失败时捕获的错误。 */
  error?: unknown;
  /** 尽最大努力的清理结果不得取代主要运行结果。 */
  readonly finalization: AgentFinalization = {
    rollback: {status: "not_required", restoredFiles: [], conflicts: []},
    issues: [],
  };

  /** 创建新的运行状态及其旧版兼容的 AgentRunContext。 */
  constructor(options: AgentRunStateOptions) {
    this.internalOptions = options.internalOptions ?? {};
    this.runId = this.internalOptions.runId ?? randomUUID();
    this.sessionId = this.internalOptions.sessionId ?? this.runId;
    this.traceId = this.internalOptions.traceId ?? randomUUID();
    this.input = options.input;
    this.task = createTaskRun(this.runId);
    this.context = {
      agent: options.agent,
      config: options.config,
      input: options.input,
      iteration: 0,
      runId: this.runId,
      sessionId: this.sessionId,
      signal: options.input.signal,
      traceId: this.traceId,
    };
  }

  /** 返回模型/工具循环是否可以执行另一次迭代。 */
  canContinue(maxIterations: number): boolean {
    return !this.input.signal?.aborted && this.iteration < maxIterations;
  }

  /** 推进运行迭代并将其镜像到中间件上下文中。 */
  nextIteration(): number {
    this.iteration += 1;
    this.context.iteration = this.iteration;
    return this.iteration;
  }

  /** 标记运行已完成并记录最终的助手内容（如果提供）。 */
  complete(content?: string): void {
    this.content = content || this.content;
    this.stopReason = "completed";
  }

  /** 标记运行失败，将中止保留为明显的停止原因。 */
  fail(error?: unknown): void {
    this.error = error;
    this.stopReason = this.input.signal?.aborted ? "aborted" : "error";
  }

  /** 记录完成运行时遇到的非主要故障。 */
  recordFinalizationIssue(
    stage: AgentFinalization["issues"][number]["stage"],
    error: unknown,
  ): void {
    this.finalization.issues.push({
      stage,
      message: error instanceof Error ? error.message : String(error),
      error,
    });
  }

  /** 将可变运行状态转换为公共 Agent.run() 结果形状。 */
  toResult(): AgentRunResult {
    return {
      runId: this.runId,
      sessionId: this.sessionId,
      traceId: this.traceId,
      content: this.content,
      messages: this.messages,
      toolResults: this.toolResults,
      usage: this.usage,
      iterations: this.iteration,
      stopReason: this.stopReason,
      task: this.task,
      changes: this.changes,
      verification: this.verification,
      workspaceProfile: this.workspaceProfile,
      checkpointPath: this.checkpointPath,
      error: this.error,
      finalization: this.finalization,
    };
  }
}

/** 创建与运行关联的轻量级任务记录。 */
function createTaskRun(runId: string): TaskRun {
  const now = Date.now();

  return {
    id: runId,
    runId,
    status: "created",
    createdAt: now,
    updatedAt: now,
    steps: [
      {id: "scan", title: "Scan workspace", status: "pending"},
      {id: "execute", title: "Execute agent loop", status: "pending"},
      {id: "verify", title: "Verify result", status: "pending"},
    ],
  };
}

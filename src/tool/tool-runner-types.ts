import type {ToolPolicyLike} from "../runtime/index.js";
import type {ApprovalGrant} from "../runtime/policy/index.js";
import type {ToolResult, ToolStreamChunk} from "./types.js";

/** 为所有调用配置 ToolRunner 行为的构造函数级选项。 */
export type ToolRunnerOptions = {
  /** 当特定运行不覆盖它时应用默认超时。 */
  defaultTimeoutMs?: number;
  /** 运行器生命周期事件的可观测性钩子；ToolRunner 会忽略其中的失败。 */
  onEvent?: (event: ToolRunnerEvent) => void | Promise<void>;
  /** 用于事件时间戳和持续时间的时钟，主要可注入用于测试。 */
  now?: () => number;
  /** 当运行未提供显式 callId 时，调用 ID 工厂。 */
  createCallId?: () => string;
  /** 所有工具共享的执行前策略权限，默认使用内置运行时策略。 */
  toolPolicy?: ToolPolicyLike;
};

/** 执行单个工具时提供的每次调用选项。 */
export type ToolRunOptions = {
  /** 此运行超时，或 false 以禁用超时处理。 */
  timeoutMs?: number | false;
  /** 除了 ToolContext.signal 之外，此运行的可选取消信号。 */
  signal?: AbortSignal;
  /** 用于关联运行器事件与 Agent 或提供器工具调用的稳定 ID。 */
  callId?: string;
  /** 复制到运行器事件的不透明元数据用于跟踪和适配器。 */
  metadata?: Record<string, unknown>;
  /** 本次调用携带的一次性审批凭证。 */
  approvalGrant?: ApprovalGrant;
};

type ToolRunnerEventBase = {
  callId: string;
  toolName: string;
  startedAt: number;
  timeoutMs?: number;
  metadata?: Record<string, unknown>;
};

type ToolRunnerTerminalEventBase = ToolRunnerEventBase & {
  endedAt: number;
  durationMs: number;
  result: ToolResult;
};

export type ToolRunnerEvent =
  /** 在注册表查找、验证或工具执行开始之前发出。 */
  | (ToolRunnerEventBase & {
      type: "runner.tool.started";
      input?: unknown;
    })
  /** 当正在运行的工具有可供显示的增量输出时发出。 */
  | (ToolRunnerEventBase & {
      type: "runner.tool.streamed";
      stream: ToolStreamChunk;
    })
  /** 在工具返回成功 ToolResult 后发出。 */
  | (ToolRunnerTerminalEventBase & {
      type: "runner.tool.completed";
    })
  /** 验证或执行后发出返回非控制失败。 */
  | (ToolRunnerTerminalEventBase & {
      type: "runner.tool.failed";
      errorCode: string;
    })
  /** 当 ToolRunner 的超时控制率先结束执行竞争时发出。 */
  | (ToolRunnerTerminalEventBase & {
      type: "runner.tool.timed_out";
      errorCode: "TOOL_TIMEOUT";
    })
  /** 当外部或上下文中止信号取消执行时发出。 */
  | (ToolRunnerTerminalEventBase & {
      type: "runner.tool.aborted";
      errorCode: "TOOL_ABORTED";
    });

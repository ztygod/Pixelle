import type {
  AgentConfig,
  LoadAgentConfigOptions,
  PermissionConfig,
  RuntimeConfig,
  TraceConfig,
  VerificationConfig,
} from "../config/index.js";
import type {PixelleEvent} from "../events/index.js";
import type {BuildContextDiagnostics} from "../context/index.js";
import type {TranscriptSummarizer} from "../context/index.js";
import type {BaseLLMClient} from "../llm/index.js";
import type {
  LLMGenerateInput,
  LLMMessage,
  LLMResponse,
  LLMToolCall,
  LLMUsage,
} from "../llm/types.js";
import type {
  ToolFileWriter,
  ToolPermissions,
  ToolRegistry,
  ToolResult,
  ToolRunner,
} from "../tool/index.js";
import type {
  ChangeSet,
  CheckpointStore,
  TaskRun,
  TraceStore,
  VerificationResult,
  RollbackResult,
  Verifier,
  WorkspaceProfile,
  WorkspaceScanner,
  CommandPolicyLike,
} from "../runtime/index.js";
import type {EventBus} from "../events/index.js";
import type {Agent} from "./agent.js";
import type {
  AgentMemory,
  AgentObserver,
  ChangeRuntime,
  ContextManager,
  ModelRuntime,
  RuntimePolicy,
  ToolRuntime,
  VerificationPipeline,
  WorkspaceService,
} from "./runtime/index.js";

/** 代理运行停止的原因。 */
export type AgentStopReason = "completed" | "max_iterations" | "aborted" | "error";

export type AgentFinalizationIssue = {
  stage: "rollback" | "memory" | "middleware" | "observer" | "cleanup";
  message: string;
  error?: unknown;
};

export type AgentFinalization = {
  rollback: RollbackResult;
  issues: AgentFinalizationIssue[];
};

/** 可以注入到保留的运行时上下文部分的上下文。 */
export type AgentContextValue =
  | string
  | {
      title?: string;
      content: string;
      priority?: number;
    };

/** 用于附加动态运行时上下文的延迟上下文提供器。 */
export type AgentContextProvider = {
  name: string;
  critical?: boolean;
  timeoutMs?: number;

  build(
    context: AgentRunContext,
    options: {
      signal: AbortSignal;
    },
  ): Promise<AgentContextValue>;
};

/** 一次代理运行的面向用户的输入。 */
export type AgentRunInput = {
  prompt: string;
  mode?: "ask" | "edit";
  messages?: readonly LLMMessage[];
  systemInstructions?: readonly string[];
  context?: readonly AgentContextValue[];
  contextProviders?: readonly AgentContextProvider[];
  maxIterations?: number;
  maxRepairAttempts?: number;
  verification?: {
    enabled?: boolean;
    commands?: readonly string[];
  };
  rollbackOnFailure?: boolean;
  permissions?: ToolPermissions;
  metadata?: Record<string, unknown>;
  signal?: AbortSignal;
};

/** 与中间件和上下文提供者共享可变的每次运行状态。 */
export type AgentRunContext = {
  agent: Agent;
  config: AgentRuntimeConfig;
  input: AgentRunInput;
  runId: string;
  sessionId: string;
  traceId: string;
  iteration: number;
  signal?: AbortSignal;
  fileWriter?: ToolFileWriter;
  traceStore?: TraceStore;
  workspaceProfile?: WorkspaceProfile;
  lastContextBuildDiagnostics?: BuildContextDiagnostics;
  contextBuilds?: Array<{
    iteration: number;
    diagnostics?: BuildContextDiagnostics;
  }>;
};

/** 通过代理跟踪数据丰富模型请求。 */
export type AgentModelRequest = LLMGenerateInput & {
  iteration: number;
  runId: string;
};

/** 通过代理跟踪数据丰富模型响应。 */
export type AgentModelResponse = LLMResponse & {
  iteration: number;
  runId: string;
};

/** 工具调用通过生成它的循环迭代而丰富。 */
export type AgentToolCall = LLMToolCall & {
  iteration: number;
};

/** 一个已执行工具调用的结构化结果。 */
export type AgentToolResult = {
  call: AgentToolCall;
  result: ToolResult;
};

/** Agent.run() 返回的完整结果。 */
export type AgentRunResult = {
  runId: string;
  sessionId: string;
  traceId: string;
  content: string;
  messages: LLMMessage[];
  toolResults: AgentToolResult[];
  usage?: LLMUsage;
  iterations: number;
  stopReason: AgentStopReason;
  task?: TaskRun;
  changes?: ChangeSet[];
  verification?: VerificationResult[];
  workspaceProfile?: WorkspaceProfile;
  tracePath?: string;
  checkpointPath?: string;
  error?: unknown;
  finalization: AgentFinalization;
};

/** 用于观察或改变 Agent 执行过程的生命周期钩子。 */
export type AgentMiddleware = {
  beforeAgentRun?(context: AgentRunContext): void | Promise<void>;
  afterAgentRun?(
    result: AgentRunResult,
    context: AgentRunContext,
  ): AgentRunResult | void | Promise<AgentRunResult | void>;
  beforeModel?(
    request: AgentModelRequest,
    context: AgentRunContext,
  ): AgentModelRequest | void | Promise<AgentModelRequest | void>;
  afterModel?(
    response: AgentModelResponse,
    context: AgentRunContext,
  ): AgentModelResponse | void | Promise<AgentModelResponse | void>;
  beforeTool?(
    call: AgentToolCall,
    context: AgentRunContext,
  ): AgentToolCall | void | Promise<AgentToolCall | void>;
  afterTool?(
    toolResult: AgentToolResult,
    context: AgentRunContext,
  ): AgentToolResult | void | Promise<AgentToolResult | void>;
};

/** 配置加载后代理接受运行时配置。 */
export type AgentRuntimeConfig = {
  llm?: AgentConfig["llm"];
  runtime: RuntimeConfig;
  permissions?: PermissionConfig;
  verification?: VerificationConfig;
  trace?: TraceConfig;
};

/** 用于将 Agent 连接到 LLM、工具、事件和钩子的构造函数选项。 */
export type AgentOptions = {
  config: AgentRuntimeConfig | AgentConfig;
  model?: ModelRuntime;
  tools?: ToolRuntime;
  context?: ContextManager;
  workspace?: WorkspaceService;
  memory?: AgentMemory;
  policy?: RuntimePolicy;
  changes?: ChangeRuntime;
  verification?: VerificationPipeline;
  observer?: AgentObserver;
  llm?: BaseLLMClient;
  toolRegistry?: ToolRegistry;
  toolRunner?: ToolRunner;
  eventBus?: EventBus<PixelleEvent>;
  middleware?: readonly AgentMiddleware[];
  contextProviders?: readonly AgentContextProvider[];
  transcriptSummarizer?: TranscriptSummarizer;
  permissions?: ToolPermissions;
  traceStore?: TraceStore;
  checkpointStore?: CheckpointStore;
  workspaceScanner?: WorkspaceScanner;
  verifier?: Verifier;
  commandPolicy?: CommandPolicyLike;
};

export type AgentRuntimeInjectionOptions = Omit<AgentOptions, "config" | "permissions">;

export type CreateAgentRuntimeFromConfigOptions = LoadAgentConfigOptions &
  AgentRuntimeInjectionOptions;

export type RunInternalOptions = {
  eventSink?: (event: PixelleEvent) => void;
  runId?: string;
  sessionId?: string;
  traceId?: string;
};

export type StreamQueueItem =
  | {type: "event"; event: PixelleEvent}
  | {type: "done"}
  | {type: "error"; error: unknown};

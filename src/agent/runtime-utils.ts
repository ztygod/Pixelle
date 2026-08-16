import type {AgentConfig} from "../config/index.js";
import type {EventBus, PixelleEvent} from "../events/index.js";
import type {BaseLLMClient} from "../llm/index.js";
import type {LLMUsage} from "../llm/types.js";
import type {
  CommandPolicyLike,
  ToolPolicyLike,
  WorkspaceProfile,
} from "../runtime/index.js";
import {
  type ToolContext,
  type ToolFileWriter,
  type ToolPermissions,
  type ToolStreamChunk,
  type ToolResult,
  projectToolResultForModel,
} from "../tool/index.js";
import type {AgentRunInput, AgentRuntimeConfig, RunInternalOptions} from "./types.js";

export const DEFAULT_PERMISSIONS: Required<ToolPermissions> = {
  readFile: true,
  writeFile: false,
  network: false,
  shell: false,
};

export const DEFAULT_MAX_ITERATIONS = 12;
export const DEFAULT_MAX_REPAIR_ATTEMPTS = 2;
export const DEFAULT_TOKEN_LIMIT = 32_000;
/** 应用运行时默认值而不改变调用者的配置对象。 */
export function normalizeConfig(
  config: AgentRuntimeConfig | AgentConfig,
): AgentRuntimeConfig {
  return {
    ...config,
    runtime: {
      maxIterations: config.runtime.maxIterations ?? DEFAULT_MAX_ITERATIONS,
      maxRepairAttempts: config.runtime.maxRepairAttempts ?? DEFAULT_MAX_REPAIR_ATTEMPTS,
      tokensLimit: config.runtime.tokensLimit ?? DEFAULT_TOKEN_LIMIT,
      systemInstructions: [...(config.runtime.systemInstructions ?? [])],
      workspaceDir: config.runtime.workspaceDir,
      rollbackOnFailure: config.runtime.rollbackOnFailure ?? true,
    },
    permissions: {
      ...DEFAULT_PERMISSIONS,
      ...config.permissions,
    },
    verification: {
      enabled: config.verification?.enabled ?? true,
      commands: [...(config.verification?.commands ?? [])],
    },
    trace: {
      enabled: config.trace?.enabled ?? true,
      directory: config.trace?.directory ?? config.runtime.workspaceDir,
    },
  };
}

export function missingLLMClient(): BaseLLMClient {
  throw new Error("Agent requires either config.llm or an explicit llm client.");
}

/** 创建由运行期间发出的所有事件共享的跟踪元数据。 */
export function createEventMetadata(
  input: AgentRunInput,
  sessionId: string,
  traceId: string,
): Record<string, unknown> {
  return {
    ...input.metadata,
    sessionId,
    traceId,
    source: "agent",
  };
}

/** 将事件发送到共享事件总线，并可选择同步转发给 stream()。 */
export function emitAgentEvent(
  eventBus: EventBus<PixelleEvent>,
  event: PixelleEvent,
  options: RunInternalOptions,
): void {
  const publishedEvent = eventBus.emit(event);
  options.eventSink?.(publishedEvent ?? event);
}

/** 合并保守的默认值、代理级别权限和每次运行覆盖。 */
export function mergePermissions(
  base?: ToolPermissions,
  override?: ToolPermissions,
): ToolPermissions {
  return {
    ...DEFAULT_PERMISSIONS,
    ...base,
    ...override,
  };
}

/** 构建传递给 ToolRunner 的执行上下文。 */
export function createToolContext(input: {
  workspaceRoot: string;
  signal?: AbortSignal;
  basePermissions?: ToolPermissions;
  runPermissions?: ToolPermissions;
  fileWriter?: ToolFileWriter;
  workspaceProfile?: WorkspaceProfile;
  commandPolicy?: CommandPolicyLike;
  toolPolicy?: ToolPolicyLike;
  emitStream?: (chunk: ToolStreamChunk) => void | Promise<void>;
}): ToolContext {
  return {
    workspaceRoot: input.workspaceRoot,
    signal: input.signal,
    permissions: mergePermissions(input.basePermissions, input.runPermissions),
    fileWriter: input.fileWriter,
    workspaceProfile: input.workspaceProfile,
    commandPolicy: input.commandPolicy,
    toolPolicy: input.toolPolicy,
    emitStream: input.emitStream,
  };
}

export function stringifyToolResult(result: ToolResult): string {
  return projectToolResultForModel(result);
}

/** 汇总多次模型调用的提供器用量，同时保留未知字段。 */
export function mergeUsage(
  current: LLMUsage | undefined,
  next: LLMUsage | undefined,
): LLMUsage | undefined {
  if (!current) {
    return next;
  }
  if (!next) {
    return current;
  }

  return {
    inputTokens: addOptional(current.inputTokens, next.inputTokens),
    outputTokens: addOptional(current.outputTokens, next.outputTokens),
    totalTokens: addOptional(current.totalTokens, next.totalTokens),
  };
}

function addOptional(
  left: number | undefined,
  right: number | undefined,
): number | undefined {
  if (left === undefined && right === undefined) {
    return undefined;
  }

  return (left ?? 0) + (right ?? 0);
}

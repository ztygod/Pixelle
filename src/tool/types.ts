import type {z} from "zod";
import type {
  ApprovalGrant,
  CommandPolicyLike,
  ToolPolicyLike,
  WorkspaceProfile,
} from "../runtime/index.js";

/** 工具完成工作后返回的成功结果。 */
export type ToolSuccessResult<TData = unknown> = {
  ok: true;
  message: string;
  data: TData;
  display?: ToolResultDisplay;
};

/** 当应向模型报告故障时工具返回的错误结果。 */
export type ToolErrorResult<TData = unknown> = {
  ok: false;
  message: string;
  code: string;
  data?: TData;
  display?: ToolResultDisplay;
};

/** 每个工具实现产生的标准化结果形状。 */
export type ToolResult<TData = unknown> = ToolSuccessResult<TData> | ToolErrorResult;

export type ToolResultDisplayKind =
  | "command"
  | "file"
  | "edit"
  | "search"
  | "list"
  | "network"
  | "text"
  | "json";

/** 可选的面向 UI 的元数据工具可以在不更改其数据契约的情况下返回。 */
export type ToolResultDisplay = {
  kind?: ToolResultDisplayKind;
  title?: string;
  target?: string;
  summary?: string;
  preview?: string;
  stats?: Record<string, string | number | boolean>;
  truncated?: boolean;
};

/** 当工具仍在运行时发出增量输出块。 */
export type ToolStreamChunk =
  | {
      type: "stdout" | "stderr" | "log";
      content: string;
      level?: "debug" | "info" | "warn" | "error";
      metadata?: Record<string, unknown>;
    }
  | {
      type: "data";
      data?: unknown;
      content?: string;
      metadata?: Record<string, unknown>;
    }
  | {
      type: "progress";
      label?: string;
      current?: number;
      total?: number;
      percent?: number;
      metadata?: Record<string, unknown>;
    };

/** 用于在执行前验证模型所提供工具输入的 Zod 模式。 */
export type ToolParameterSchema = z.ZodTypeAny;

export type ToolAnnotations = {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
};

/** 向 LLM 提供者公开的公共描述和输入模式。 */
export type ToolDefinition = {
  name: string;
  description: string;
  parameters: ToolParameterSchema;
  /** Optional runtime schema used to validate successful structured output. */
  outputSchema?: ToolParameterSchema;
  /** Stable behavioral hints used by scheduling, UI, and policy layers. */
  annotations?: ToolAnnotations;
  /** Only host-owned tools should set this. External declarations remain untrusted. */
  trusted?: boolean;
  /** Default execution deadline for this tool. */
  timeoutMs?: number | false;
};

/** 授予当前代理运行工具的运行时功能。 */
export type ToolPermissions = {
  readFile?: boolean;
  writeFile?: boolean;
  network?: boolean;
  shell?: boolean;
};

/** 代理使用可选的编写器抽象来跟踪文件更改。 */
export type ToolFileWriter = {
  writeFile(
    relativePath: string,
    content: string,
  ): Promise<{path: string; bytesWritten: number}>;
};

/** 执行上下文由 ToolRunner 与工具共享。 */
export type ToolContext = {
  workspaceRoot: string;
  signal?: AbortSignal;
  permissions?: ToolPermissions;
  fileWriter?: ToolFileWriter;
  workspaceProfile?: WorkspaceProfile;
  commandPolicy?: CommandPolicyLike;
  /** 统一的工具执行前策略；通常由 ToolRunner 注入默认实现。 */
  toolPolicy?: ToolPolicyLike;
  /** 用户针对完全相同调用签发的一次性审批凭证。 */
  approvalGrant?: ApprovalGrant;
  /** 内部标记：本次调用已经通过 ToolRunner 的统一策略检查。 */
  policyEvaluated?: boolean;
  emitStream?: (chunk: ToolStreamChunk) => void | Promise<void>;
};

/** ToolRunner 验证其输入后工具的实现函数。 */
export type ToolExecute<
  TParameters extends ToolParameterSchema = ToolParameterSchema,
  TResult = unknown,
> = (
  input: z.infer<TParameters>,
  context: ToolContext,
) => Promise<ToolResult<TResult>> | ToolResult<TResult>;

/** 运行时工具合约注册到 ToolRegistry 并由 ToolRunner 执行。 */
export type Tool<
  TParameters extends ToolParameterSchema = ToolParameterSchema,
  TResult = unknown,
> = {
  definition: ToolDefinition & {parameters: TParameters};
  execute: ToolExecute<TParameters, TResult>;
};

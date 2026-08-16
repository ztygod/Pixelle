/** 工具和 ToolRunner 使用稳定的错误代码来对故障进行分类。 */
export type ToolErrorCode =
  | "TOOL_NOT_FOUND"
  | "TOOL_ALREADY_REGISTERED"
  | "TOOL_PERMISSION_DENIED"
  | "TOOL_APPROVAL_REQUIRED"
  | "TOOL_COMMAND_POLICY_DENIED"
  | "TOOL_INVALID_INPUT"
  | "TOOL_PATH_OUTSIDE_WORKSPACE"
  | "TOOL_EXECUTION_FAILED"
  | "TOOL_TIMEOUT"
  | "TOOL_ABORTED";

/** ToolError 的构造函数选项，具有可选工具和详细上下文。 */
export type ToolErrorOptions = {
  code: ToolErrorCode;
  message: string;
  toolName?: string;
  details?: unknown;
  cause?: unknown;
};

/** 当 ToolRunner 应保留故障详细信息时，工具抛出结构化错误。 */
export class ToolError extends Error {
  readonly code: ToolErrorCode;
  readonly toolName?: string;
  readonly details?: unknown;

  /** 创建具有稳定代码和可选原因的工具错误。 */
  constructor(options: ToolErrorOptions) {
    super(options.message, {cause: options.cause});
    this.name = "ToolError";
    this.code = options.code;
    this.toolName = options.toolName;
    this.details = options.details;
  }
}

/** 将未知的抛出值转换为 ToolError，同时保留现有的 ToolErrors。 */
export function toToolError(
  error: unknown,
  fallback: Omit<ToolErrorOptions, "cause">,
): ToolError {
  if (error instanceof ToolError) {
    return error;
  }

  const message = error instanceof Error ? error.message : fallback.message;

  return new ToolError({
    ...fallback,
    message,
    cause: error,
  });
}

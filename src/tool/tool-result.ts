import type {ToolErrorResult, ToolResult, ToolSuccessResult} from "./types.js";

/** 创建工具实现返回的标准成功结果。 */
export function okToolResult<TData>(
  message: string,
  data: TData,
  display?: ToolSuccessResult<TData>["display"],
): ToolSuccessResult<TData> {
  return {
    ok: true,
    message,
    data,
    ...(display === undefined ? {} : {display}),
  };
}

/** 创建工具针对模型可见故障返回的标准错误结果。 */
export function errorToolResult<TData = unknown>(
  message: string,
  code: string,
  data?: TData,
  display?: ToolErrorResult<TData>["display"],
): ToolErrorResult<TData> {
  return {
    ok: false,
    message,
    code,
    ...(data === undefined ? {} : {data}),
    ...(display === undefined ? {} : {display}),
  };
}

export type {ToolErrorResult, ToolResult, ToolSuccessResult};

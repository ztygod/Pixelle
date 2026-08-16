import type {ToolResult} from "./types.js";

export const DEFAULT_MODEL_TOOL_RESULT_MAX_LENGTH = 20_000;

/** Produces a bounded, UI-free representation for the model transcript. */
export function projectToolResultForModel(
  result: ToolResult,
  maxLength = DEFAULT_MODEL_TOOL_RESULT_MAX_LENGTH,
): string {
  const envelope = result.ok
    ? {ok: true, message: result.message, data: result.data}
    : {ok: false, message: result.message, code: result.code, data: result.data};
  const serialized = JSON.stringify(envelope);
  if (serialized.length <= maxLength) {
    return serialized;
  }

  return JSON.stringify({
    ok: result.ok,
    message: result.message,
    ...(result.ok ? {} : {code: result.code}),
    truncated: true,
    originalLength: serialized.length,
    preview: serialized.slice(0, Math.max(0, maxLength - 160)),
  });
}

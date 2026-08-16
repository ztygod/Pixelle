import {z} from "zod";
import type {ToolParameterSchema} from "./types.js";

/** JSON 模式形状传递给提供者中立的 LLM 工具定义。 */
export type LLMToolParametersSchema = Record<string, unknown>;

/** 将 Zod 工具参数模式转换为供 LLM API 使用的 JSON Schema Draft 7。 */
export function toLLMToolParametersSchema(
  parameters: ToolParameterSchema,
): LLMToolParametersSchema {
  const schema = z.toJSONSchema(parameters, {
    target: "draft-7",
  }) as Record<string, unknown>;

  delete schema.$schema;
  delete schema.id;

  return schema;
}

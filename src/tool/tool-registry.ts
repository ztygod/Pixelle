import {ToolError} from "./tool-error.js";
import type {Tool, ToolDefinition} from "./types.js";

type RegisteredTool = Tool<any, unknown>;

/** 内存中注册表，拥有 ToolRunner 可用的工具集。 */
export class ToolRegistry {
  private readonly tools = new Map<string, RegisteredTool>();

  /** 按定义名称注册工具并拒绝重复名称。 */
  register(tool: RegisteredTool): void {
    const {name} = tool.definition;

    if (this.tools.has(name)) {
      throw new ToolError({
        code: "TOOL_ALREADY_REGISTERED",
        message: `Tool "${name}" is already registered.`,
        toolName: name,
      });
    }

    this.tools.set(name, tool);
  }

  /** 按名称返回已注册的工具实现（如果存在）。 */
  get(name: string): RegisteredTool | undefined {
    return this.tools.get(name);
  }

  /** 按注册顺序返回所有已注册的工具实现。 */
  list(): RegisteredTool[] {
    return [...this.tools.values()];
  }

  /** 返回适合向模型提供者公开的克隆工具定义。 */
  listDefinitions(): ToolDefinition[] {
    return this.list().map((tool) => ({...tool.definition}));
  }
}

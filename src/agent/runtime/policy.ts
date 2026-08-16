import {
  createCommandPolicy,
  createToolPolicyEngine,
  type CommandPolicyLike,
  type ToolPolicyLike,
} from "../../runtime/index.js";
import type {ToolPermissions} from "../../tool/index.js";
import {mergePermissions} from "../runtime-utils.js";
import type {AgentRuntimeConfig} from "../types.js";

/** 用于标准化权限和命令执行规则的策略输入。 */
export type RuntimePolicyOptions = {
  /** 代理级别权限默认来自标准化配置。 */
  config: AgentRuntimeConfig["permissions"];
  /** 可选的调用者覆盖合并在配置的权限之上。 */
  permissions?: ToolPermissions;
  /** shell 和验证命令的可选命令策略实现。 */
  commandPolicy?: CommandPolicyLike;
};

/** 用于权限、命令检查和未来批准的中央策略对象。 */
export class RuntimePolicy {
  /** shell工具使用的命令策略和验证。 */
  readonly commandPolicy: CommandPolicyLike;
  /** ToolRunner 使用统一参数级别权限策略。 */
  readonly toolPolicy: ToolPolicyLike;
  private readonly permissions: ToolPermissions;

  /** 创建具有合并的工具权限和命令策略默认值的策略。 */
  constructor(options: RuntimePolicyOptions) {
    this.permissions = mergePermissions(options.config, options.permissions);
    this.commandPolicy = options.commandPolicy ?? createCommandPolicy();
    this.toolPolicy = createToolPolicyEngine(this.commandPolicy);
  }

  /** 通过最后应用每次运行覆盖来解析运行的工具权限。 */
  toolPermissions(runPermissions?: ToolPermissions): ToolPermissions {
    return mergePermissions(this.permissions, runPermissions);
  }
}

/** 创建默认运行时策略。 */
export function createRuntimePolicy(options: RuntimePolicyOptions): RuntimePolicy {
  return new RuntimePolicy(options);
}

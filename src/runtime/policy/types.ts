import type {WorkspaceProfile} from "../types.js";

/** 调用者应采取的策略决策的运行时操作。 */
export type PolicyEffect = "allow" | "ask" | "deny";

/** 工具、审批 UI 和审计记录使用的粗粒度风险级别。 */
export type PolicyRisk = "low" | "medium" | "high" | "critical";

/** 向调用者公开稳定的命令存储桶，而不会泄漏规则内部结构。 */
export type CommandCategory =
  | "verification"
  | "format"
  | "git_read"
  | "git_write"
  | "dependency_mutation"
  | "network"
  | "destructive_fs"
  | "shell_composition"
  | "unknown";

export type PolicySource = "bash" | "verifier" | "git" | "dependency" | "runtime";

export type ApprovalMode = "disabled" | "manual";

export type WorkspaceTrustLevel = "untrusted" | "trusted";

/** 在执行之前由支持命令的运行时工具共享的输入。 */
export type CommandPolicyEvaluateInput = {
  command: string;
  cwd?: string;
  profile?: WorkspaceProfile;
  source?: PolicySource;
  approvalMode?: ApprovalMode;
  trustLevel?: WorkspaceTrustLevel;
};

/** 用于策略检查的轻量级 shell 结构；这不是完整的 shell AST。 */
export type ParsedCommand = {
  raw: string;
  normalized: string;
  executable?: string;
  args: string[];
  hasControlOperator: boolean;
  hasPipe: boolean;
  hasRedirection: boolean;
  hasCommandSubstitution: boolean;
  segments: string[];
};

export type CommandClassification = {
  category: CommandCategory;
  risk: PolicyRisk;
};

/** 工具和未来审批流消耗的最终政策输出。 */
export type CommandPolicyDecision = {
  effect: PolicyEffect;
  allowed: boolean;
  risk: PolicyRisk;
  category: CommandCategory;
  ruleId: string;
  reason: string;
  approvalMessage?: string;
  metadata?: Record<string, unknown>;
};

/** 向后兼容旧验证程序调用站点的允许/拒绝结果。 */
export type CommandPolicyCompatDecision = {
  allowed: boolean;
  reason?: string;
};

/** 解析和分类后的规则评估上下文。 */
export type CommandPolicyContext = Required<
  Pick<CommandPolicyEvaluateInput, "source" | "approvalMode" | "trustLevel">
> &
  Omit<CommandPolicyEvaluateInput, "source" | "approvalMode" | "trustLevel"> & {
    parsed: ParsedCommand;
    classification: CommandClassification;
  };

/** 默认拒绝决策管道中的单个有序策略规则。 */
export type CommandPolicyRule = {
  id: string;
  description: string;
  match(context: CommandPolicyContext): boolean;
  decide(context: CommandPolicyContext): CommandPolicyDecision;
};

export type CommandPolicyOptions = {
  rules?: readonly CommandPolicyRule[];
};

export type CommandPolicyLike = {
  evaluate(input: CommandPolicyEvaluateInput): CommandPolicyDecision;
  canRun(command: string, profile?: WorkspaceProfile): CommandPolicyCompatDecision;
};

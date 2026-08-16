import type {ToolPermissions} from "../../tool/types.js";
import type {CommandPolicyDecision, PolicyEffect, PolicyRisk} from "./types.js";

/** 工具调用经过参数解析后得到的标准动作，策略规则只依赖动作而不依赖工具实现。 */
export type RuntimeAction =
  | {kind: "filesystem.read"; path: string}
  | {kind: "filesystem.search"; path: string}
  | {kind: "filesystem.write"; path: string}
  | {kind: "command.execute"; command: string; decision: CommandPolicyDecision}
  | {kind: "network.fetch"; url: string}
  | {kind: "extension.execute"; toolName: string; trusted: true}
  | {kind: "unknown"; toolName: string};

/** 一次工具调用的统一策略输入。 */
export type ToolPolicyRequest = {
  toolName: string;
  arguments: Record<string, unknown>;
  workspaceRoot: string;
  permissions?: ToolPermissions;
  approvalGrant?: ApprovalGrant;
  commandPolicyDecision?: CommandPolicyDecision;
  trustedTool?: boolean;
};

/** 询问决策提出的诱导信息，调用方批准后可据此生成快照收益。 */
export type ApprovalRequest = {
  fingerprint: string;
  message: string;
  toolName: string;
  workspaceRoot: string;
};

/** 一次性审批凭证；只对完全相同的工具、参数和工作区有效。 */
export type ApprovalGrant = ApprovalRequest & {
  id: string;
  expiresAt: number;
};

/** ToolRunner在真正执行工具前消费的统一决策。 */
export type ToolPolicyDecision = {
  effect: PolicyEffect;
  allowed: boolean;
  risk: PolicyRisk;
  ruleId: string;
  reason: string;
  actions: RuntimeAction[];
  normalizedArguments: Record<string, unknown>;
  approval?: ApprovalRequest;
  metadata?: Record<string, unknown>;
};

export type ToolPolicyLike = {
  evaluate(request: ToolPolicyRequest): Promise<ToolPolicyDecision>;
};

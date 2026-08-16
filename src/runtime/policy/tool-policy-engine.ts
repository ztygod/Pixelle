import {realpath} from "node:fs/promises";

import {ApprovalStore, createPolicyFingerprint} from "./approval-store.js";
import {createCommandPolicy} from "./command-policy.js";
import type {CommandPolicyLike} from "./types.js";
import type {
  ApprovalRequest,
  RuntimeAction,
  ToolPolicyDecision,
  ToolPolicyLike,
  ToolPolicyRequest,
} from "./tool-policy-types.js";
import {resolveWorkspaceRealPath} from "./workspace-scope.js";

/** 统一的工具执行前策略引擎：解析参数、限制工作区、聚合风险并处理一次性审批。 */
export class ToolPolicyEngine implements ToolPolicyLike {
  private readonly approvals = new ApprovalStore();

  constructor(
    private readonly commandPolicy: CommandPolicyLike = createCommandPolicy(),
  ) {}

  async evaluate(request: ToolPolicyRequest): Promise<ToolPolicyDecision> {
    const workspaceRoot = await realpath(request.workspaceRoot);
    const resolved = await this.resolveActions({...request, workspaceRoot});

    if (resolved.denial) {
      return this.decision(request, resolved.actions, resolved.arguments, {
        effect: "deny",
        risk: "critical",
        ruleId: resolved.denial.ruleId,
        reason: resolved.denial.reason,
      });
    }

    const base = this.decideActions(resolved.actions, request.permissions);
    if (base.effect !== "ask") {
      return this.decision(request, resolved.actions, resolved.arguments, base);
    }

    const fingerprint = createPolicyFingerprint({
      toolName: request.toolName,
      arguments: resolved.arguments,
      workspaceRoot,
    });
    if (this.approvals.consume(request.approvalGrant, fingerprint)) {
      return this.decision(request, resolved.actions, resolved.arguments, {
        effect: "allow",
        risk: base.risk,
        ruleId: "approval.one-time-grant",
        reason: "用户已为本次工具调用授予一次性权限。",
      });
    }

    const approval: ApprovalRequest = {
      fingerprint,
      message: base.approvalMessage ?? `是否允许执行工具 ${request.toolName}？`,
      toolName: request.toolName,
      workspaceRoot,
    };
    return this.decision(request, resolved.actions, resolved.arguments, {
      ...base,
      approval,
    });
  }

  private async resolveActions(request: ToolPolicyRequest): Promise<{
    actions: RuntimeAction[];
    arguments: Record<string, unknown>;
    denial?: {ruleId: string; reason: string};
  }> {
    const argumentsCopy = {...request.arguments};
    const pathAction = FILE_TOOLS[request.toolName];

    if (pathAction) {
      const rawPath =
        request.toolName === "glob" || request.toolName === "grep"
          ? "."
          : argumentsCopy.path;
      if (typeof rawPath !== "string") {
        return this.denied(
          argumentsCopy,
          request.toolName,
          "tool.invalid-path",
          "工具缺少有效的路径参数。",
        );
      }
      const pathResult = await resolveWorkspaceRealPath(request.workspaceRoot, rawPath);
      if (!pathResult.ok) {
        return this.denied(
          argumentsCopy,
          request.toolName,
          pathResult.ruleId,
          pathResult.reason,
        );
      }
      if ("path" in argumentsCopy) {
        argumentsCopy.path = pathResult.relativePath;
      }
      return {
        actions: [{kind: pathAction, path: pathResult.relativePath}],
        arguments: argumentsCopy,
      };
    }

    if (request.toolName === "bash" && typeof argumentsCopy.command === "string") {
      const commandDecision =
        request.commandPolicyDecision ??
        this.commandPolicy.evaluate({
          command: argumentsCopy.command,
          cwd: request.workspaceRoot,
          source: "bash",
          profile: undefined,
          approvalMode: "manual",
          trustLevel: "untrusted",
        });
      return {
        actions: [
          {
            kind: "command.execute",
            command: argumentsCopy.command,
            decision: commandDecision,
          },
        ],
        arguments: argumentsCopy,
      };
    }

    if (request.toolName === "web_fetch" && typeof argumentsCopy.url === "string") {
      return {
        actions: [{kind: "network.fetch", url: argumentsCopy.url}],
        arguments: argumentsCopy,
      };
    }

    return {
      actions: [
        request.trustedTool
          ? {
              kind: "extension.execute" as const,
              toolName: request.toolName,
              trusted: true,
            }
          : {kind: "unknown" as const, toolName: request.toolName},
      ],
      arguments: argumentsCopy,
    };
  }

  private decideActions(
    actions: RuntimeAction[],
    permissions: ToolPolicyRequest["permissions"],
  ): BaseDecision {
    let result: BaseDecision | undefined;

    for (const action of actions) {
      const next = decideAction(action, permissions);
      if (!result || EFFECT_RANK[next.effect] > EFFECT_RANK[result.effect]) {
        result = next;
      }
    }
    return (
      result ?? {
        effect: "deny",
        risk: "critical",
        ruleId: "tool.no-action",
        reason: "工具调用没有声明任何可执行动作。",
      }
    );
  }

  private decision(
    request: ToolPolicyRequest,
    actions: RuntimeAction[],
    normalizedArguments: Record<string, unknown>,
    input: BaseDecision & {approval?: ApprovalRequest},
  ): ToolPolicyDecision {
    return {
      effect: input.effect,
      allowed: input.effect === "allow",
      risk: input.risk,
      ruleId: input.ruleId,
      reason: input.reason,
      actions,
      normalizedArguments,
      approval: input.approval,
      metadata: {toolName: request.toolName},
    };
  }

  private denied(
    argumentsCopy: Record<string, unknown>,
    toolName: string,
    ruleId: string,
    reason: string,
  ) {
    return {
      actions: [{kind: "unknown" as const, toolName}],
      arguments: argumentsCopy,
      denial: {ruleId, reason},
    };
  }
}

type BaseDecision = Pick<ToolPolicyDecision, "effect" | "risk" | "ruleId" | "reason"> & {
  approvalMessage?: string;
};

const FILE_TOOLS: Record<
  string,
  "filesystem.read" | "filesystem.search" | "filesystem.write"
> = {
  read_file: "filesystem.read",
  glob: "filesystem.search",
  grep: "filesystem.search",
  write_file: "filesystem.write",
  edit_file: "filesystem.write",
};
const EFFECT_RANK = {allow: 0, ask: 1, deny: 2} as const;

function decideAction(
  action: RuntimeAction,
  permissions: ToolPolicyRequest["permissions"],
): BaseDecision {
  switch (action.kind) {
    case "filesystem.read":
    case "filesystem.search":
      return permissions?.readFile === false
        ? {
            effect: "deny",
            risk: "high",
            ruleId: "permission.read-disabled",
            reason: "当前任务未授予文件读取权限。",
          }
        : {
            effect: "allow",
            risk: "low",
            ruleId: "filesystem.workspace-read",
            reason: "允许读取和搜索当前工作区。",
          };
    case "filesystem.write":
      return permissions?.writeFile
        ? {
            effect: "allow",
            risk: "medium",
            ruleId: "permission.write-granted",
            reason: "当前任务已获得工作区写权限。",
          }
        : {
            effect: "ask",
            risk: "medium",
            ruleId: "filesystem.write",
            reason: "写入项目文件需要用户确认。",
            approvalMessage: `是否允许修改工作区文件 ${action.path}？`,
          };
    case "network.fetch":
      return permissions?.network
        ? {
            effect: "allow",
            risk: "high",
            ruleId: "permission.network-granted",
            reason: "当前任务已获得网络权限。",
          }
        : {
            effect: "ask",
            risk: "high",
            ruleId: "network.fetch",
            reason: "访问网络需要用户确认。",
            approvalMessage: `是否允许访问 ${action.url}？`,
          };
    case "command.execute": {
      const command = action.decision;
      return {
        effect: command.effect,
        risk: command.risk,
        ruleId: command.ruleId,
        reason: command.reason,
        approvalMessage: command.approvalMessage,
      };
    }
    case "extension.execute":
      return {
        effect: "allow",
        risk: "medium",
        ruleId: "tool.trusted-extension",
        reason: "允许宿主显式信任的扩展工具执行。",
      };
    case "unknown":
      return {
        effect: "ask",
        risk: "high",
        ruleId: "tool.unclassified-extension",
        reason: "未分类的扩展工具需要用户确认。",
        approvalMessage: `是否允许执行扩展工具 ${action.toolName}？`,
      };
  }
}

export function createToolPolicyEngine(
  commandPolicy?: CommandPolicyLike,
): ToolPolicyEngine {
  return new ToolPolicyEngine(commandPolicy);
}

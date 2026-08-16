import type {WorkspaceProfile} from "../types.js";
import {classifyCommand} from "./command-classifier.js";
import {parseCommand} from "./command-parser.js";
import {createDefaultRules} from "./rules/index.js";
import type {
  CommandPolicyCompatDecision,
  CommandPolicyDecision,
  CommandPolicyEvaluateInput,
  CommandPolicyLike,
  CommandPolicyOptions,
  CommandPolicyRule,
} from "./types.js";

/** 运行时工具在执行命令前使用的默认命令策略门面。 */
export class CommandPolicy implements CommandPolicyLike {
  private readonly rules: readonly CommandPolicyRule[];

  constructor(options: CommandPolicyOptions = {}) {
    this.rules = options.rules ?? createDefaultRules();
  }

  /** 解析、分类，然后返回第一个匹配的有序规则决策。 */
  evaluate(input: CommandPolicyEvaluateInput): CommandPolicyDecision {
    const parsed = parseCommand(input.command);
    const classification = classifyCommand(parsed, input.profile);
    const context = {
      ...input,
      approvalMode: input.approvalMode ?? "disabled",
      source: input.source ?? "runtime",
      trustLevel: input.trustLevel ?? "untrusted",
      parsed,
      classification,
    };

    for (const rule of this.rules) {
      if (rule.match(context)) {
        return rule.decide(context);
      }
    }

    return {
      effect: "deny",
      allowed: false,
      risk: classification.risk,
      category: classification.category,
      ruleId: "policy-fallback",
      reason: "Command was denied by the default policy.",
    };
  }

  /** 旧版布尔允许/拒绝调用站点的兼容性 API。 */
  canRun(command: string, profile?: WorkspaceProfile): CommandPolicyCompatDecision {
    const decision = this.evaluate({
      command,
      profile,
      source: "verifier",
      approvalMode: "disabled",
      trustLevel: "untrusted",
    });

    return {
      allowed: decision.allowed,
      ...(decision.allowed ? {} : {reason: decision.reason}),
    };
  }
}

/** 工厂作为政策建设的稳定公共切入点。 */
export function createCommandPolicy(options: CommandPolicyOptions = {}): CommandPolicy {
  return new CommandPolicy(options);
}

export type {
  CommandPolicyCompatDecision,
  CommandPolicyDecision,
  CommandPolicyEvaluateInput,
  CommandPolicyLike,
  CommandPolicyOptions,
};

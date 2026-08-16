import {createHash, randomUUID} from "node:crypto";

import type {ApprovalGrant, ApprovalRequest} from "./tool-policy-types.js";

const DEFAULT_APPROVAL_TTL_MS = 60_000;

/** 生成稳定指纹，确保用户批准的正是随后执行的工具、参数和工作区。 */
export function createPolicyFingerprint(input: {
  toolName: string;
  arguments: Record<string, unknown>;
  workspaceRoot: string;
}): string {
  const payload = stableStringify({
    toolName: input.toolName,
    arguments: input.arguments,
    workspaceRoot: input.workspaceRoot,
  });
  return createHash("sha256").update(payload).digest("hex");
}

/** 创建短时、一次性的审批凭证。 */
export function createApprovalGrant(
  request: ApprovalRequest,
  ttlMs = DEFAULT_APPROVAL_TTL_MS,
): ApprovalGrant {
  return {
    ...request,
    id: randomUUID(),
    expiresAt: Date.now() + Math.max(1, ttlMs),
  };
}

/** 保存已经消费的凭证 ID，阻止同一授权被重复使用。 */
export class ApprovalStore {
  private readonly consumed = new Set<string>();

  consume(grant: ApprovalGrant | undefined, expectedFingerprint: string): boolean {
    if (
      !grant ||
      grant.expiresAt <= Date.now() ||
      grant.fingerprint !== expectedFingerprint ||
      this.consumed.has(grant.id)
    ) {
      return false;
    }

    this.consumed.add(grant.id);
    return true;
  }
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(",")}]`;
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
      a.localeCompare(b),
    );
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

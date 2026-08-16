import {mkdtemp, mkdir, symlink, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {describe, expect, it} from "vitest";

import {createApprovalGrant, createToolPolicyEngine} from "../src/runtime/index.js";

describe("ToolPolicyEngine", () => {
  it("未分类扩展默认询问，只有宿主显式信任后才放行", async () => {
    const workspaceRoot = await createWorkspace();
    const policy = createToolPolicyEngine();
    const request = {
      toolName: "plugin.deploy",
      arguments: {environment: "production"},
      workspaceRoot,
    };

    await expect(policy.evaluate(request)).resolves.toMatchObject({
      effect: "ask",
      ruleId: "tool.unclassified-extension",
    });
    await expect(policy.evaluate({...request, trustedTool: true})).resolves.toMatchObject(
      {
        effect: "allow",
        ruleId: "tool.trusted-extension",
      },
    );
  });

  it("允许工作区读取和代码搜索", async () => {
    const workspaceRoot = await createWorkspace();
    const policy = createToolPolicyEngine();

    await expect(
      policy.evaluate({
        toolName: "read_file",
        arguments: {path: "src/index.ts"},
        workspaceRoot,
        permissions: {readFile: true},
      }),
    ).resolves.toMatchObject({effect: "allow", ruleId: "filesystem.workspace-read"});
    await expect(
      policy.evaluate({
        toolName: "grep",
        arguments: {pattern: "hello"},
        workspaceRoot,
        permissions: {readFile: true},
      }),
    ).resolves.toMatchObject({effect: "allow"});
  });

  it("按命令参数区分 Git 只读、依赖变更和危险命令", async () => {
    const workspaceRoot = await createWorkspace();
    const policy = createToolPolicyEngine();

    for (const [command, effect] of [
      ["git diff", "allow"],
      ["rm generated.txt", "ask"],
      ["pnpm add zod", "ask"],
      ["git push origin main", "ask"],
      ["git reset --hard HEAD", "deny"],
    ] as const) {
      await expect(
        policy.evaluate({
          toolName: "bash",
          arguments: {command},
          workspaceRoot,
        }),
      ).resolves.toMatchObject({effect});
    }
  });

  it("拒绝路径穿越、绝对路径、敏感目录和符号链接逃逸", async () => {
    const workspaceRoot = await createWorkspace();
    const outside = await mkdtemp(path.join(tmpdir(), "pixelle-policy-outside-"));
    await writeFile(path.join(outside, "secret"), "secret", "utf8");
    await symlink(outside, path.join(workspaceRoot, "outside-link"));
    const policy = createToolPolicyEngine();

    for (const candidate of [
      "../secret",
      "/etc/passwd",
      ".ssh/id_rsa",
      "outside-link/secret",
    ]) {
      await expect(
        policy.evaluate({
          toolName: "read_file",
          arguments: {path: candidate},
          workspaceRoot,
          permissions: {readFile: true},
        }),
      ).resolves.toMatchObject({effect: "deny"});
    }
  });

  it("审批凭证仅允许完全相同的调用执行一次", async () => {
    const workspaceRoot = await createWorkspace();
    const policy = createToolPolicyEngine();
    const request = {
      toolName: "write_file",
      arguments: {path: "src/new.ts", content: "export {};"},
      workspaceRoot,
      permissions: {writeFile: false},
    };
    const ask = await policy.evaluate(request);
    expect(ask.effect).toBe("ask");
    const grant = createApprovalGrant(ask.approval!);

    await expect(
      policy.evaluate({...request, approvalGrant: grant}),
    ).resolves.toMatchObject({
      effect: "allow",
      ruleId: "approval.one-time-grant",
    });
    await expect(
      policy.evaluate({...request, approvalGrant: grant}),
    ).resolves.toMatchObject({
      effect: "ask",
    });
  });
});

async function createWorkspace(): Promise<string> {
  const workspaceRoot = await mkdtemp(path.join(tmpdir(), "pixelle-policy-"));
  await mkdir(path.join(workspaceRoot, "src"), {recursive: true});
  await writeFile(
    path.join(workspaceRoot, "src/index.ts"),
    "console.log('hello');",
    "utf8",
  );
  return workspaceRoot;
}

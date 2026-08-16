import {lstat, realpath} from "node:fs/promises";
import path from "node:path";

export type WorkspacePathResult =
  | {ok: true; absolutePath: string; relativePath: string}
  | {ok: false; reason: string; ruleId: string};

const SENSITIVE_SEGMENTS = new Set([".ssh", ".gnupg", ".aws", ".kube", ".docker"]);
const SENSITIVE_FILE_PATTERNS = [/^id_(?:rsa|dsa|ecdsa|ed25519)$/i, /\.pem$/i, /\.key$/i];

/**
 * 将模型提供的相对路径解析为工作区内的真实路径。
 * 已存在路径通过 realpath 解析符号链接；新路径则从最近存在的父目录开始解析。
 */
export async function resolveWorkspaceRealPath(
  workspaceRoot: string,
  inputPath: string,
): Promise<WorkspacePathResult> {
  if (!inputPath || path.isAbsolute(inputPath)) {
    return {ok: false, ruleId: "workspace.absolute-path", reason: "不允许访问绝对路径。"};
  }

  const normalizedInput = inputPath.replaceAll("\\", "/");
  const segments = normalizedInput.split("/").filter(Boolean);
  if (
    segments.some((segment) => SENSITIVE_SEGMENTS.has(segment.toLowerCase())) ||
    segments.some((segment) =>
      SENSITIVE_FILE_PATTERNS.some((pattern) => pattern.test(segment)),
    )
  ) {
    return {
      ok: false,
      ruleId: "workspace.sensitive-path",
      reason: "禁止访问敏感凭据路径。",
    };
  }

  const workspaceReal = await realpath(workspaceRoot);
  const lexicalTarget = path.resolve(workspaceReal, inputPath);
  if (!isInside(workspaceReal, lexicalTarget)) {
    return {
      ok: false,
      ruleId: "workspace.path-traversal",
      reason: "路径超出当前工作区。",
    };
  }

  const targetReal = await realpathExistingPrefix(lexicalTarget);
  if (!isInside(workspaceReal, targetReal)) {
    return {
      ok: false,
      ruleId: "workspace.symlink-escape",
      reason: "路径通过符号链接指向工作区外。",
    };
  }

  const relativePath =
    path.relative(workspaceReal, targetReal).split(path.sep).join("/") || ".";
  return {ok: true, absolutePath: targetReal, relativePath};
}

async function realpathExistingPrefix(target: string): Promise<string> {
  const suffix: string[] = [];
  let cursor = target;

  while (true) {
    try {
      await lstat(cursor);
      return path.resolve(await realpath(cursor), ...suffix.reverse());
    } catch (error) {
      if (!isMissingPath(error)) {
        throw error;
      }
      const parent = path.dirname(cursor);
      if (parent === cursor) {
        throw error;
      }
      suffix.push(path.basename(cursor));
      cursor = parent;
    }
  }
}

function isInside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return (
    relative === "" ||
    (!relative.startsWith(`..${path.sep}`) &&
      relative !== ".." &&
      !path.isAbsolute(relative))
  );
}

function isMissingPath(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

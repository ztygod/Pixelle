import {spawn} from "node:child_process";

const RG_TIMEOUT_MS = 10_000;
const RG_MAX_OUTPUT_LENGTH = 1_000_000;

/** 从 ripgrep 支持的文件发现和搜索中排除目录 glob。 */
export const DEFAULT_IGNORED_DIRECTORY_GLOBS = [
  "!node_modules/**",
  "!.git/**",
  "!dist/**",
  "!build/**",
  "!coverage/**",
] as const;

type RgRunOptions = {
  cwd: string;
  maxOutputLength?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
};

/** 共享 ripgrep 进程运行程序返回的有界结果。 */
export type RgRunResult = {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
};

let rgAvailability: boolean | undefined;

/** 探测 ripgrep 是否可用并缓存进程范围的答案。 */
export async function isRgAvailable(cwd: string): Promise<boolean> {
  // 缓存探针，以便每个工具调用都不会生成 `rg --version`。
  if (rgAvailability !== undefined) {
    return rgAvailability;
  }

  try {
    const result = await runRg(["--version"], {
      cwd,
      maxOutputLength: 2000,
      timeoutMs: 3000,
    });
    rgAvailability = result.exitCode === 0;
  } catch {
    rgAvailability = false;
  }

  return rgAvailability;
}

/** 在没有 shell 的情况下运行 ripgrep 并捕获有界的 stdout/stderr 输出。 */
export async function runRg(
  args: readonly string[],
  options: RgRunOptions,
): Promise<RgRunResult> {
  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;
    const maxOutputLength = options.maxOutputLength ?? RG_MAX_OUTPUT_LENGTH;
    // 直接传递 args 以避免模型提供的输入的 shell 插值。
    const child = spawn("rg", args, {
      cwd: options.cwd,
      shell: false,
      windowsHide: true,
    });

    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, options.timeoutMs ?? RG_TIMEOUT_MS);

    const abort = (): void => {
      timedOut = true;
      child.kill();
    };

    options.signal?.addEventListener("abort", abort, {once: true});

    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");

    child.stdout?.on("data", (chunk: string) => {
      stdout = appendLimited(stdout, chunk, maxOutputLength);
    });

    child.stderr?.on("data", (chunk: string) => {
      stderr = appendLimited(stderr, chunk, maxOutputLength);
    });

    child.on("error", (error) => {
      if (settled) {
        return;
      }

      settled = true;
      clearTimeout(timeout);
      options.signal?.removeEventListener("abort", abort);
      reject(error);
    });

    child.on("close", (exitCode) => {
      if (settled) {
        return;
      }

      settled = true;
      clearTimeout(timeout);
      options.signal?.removeEventListener("abort", abort);

      resolve({
        exitCode,
        stdout,
        stderr,
        timedOut,
      });
    });
  });
}

/** 为忽略的生成目录构建 ripgrep --glob 参数。 */
export function createIgnoredDirectoryArgs(): string[] {
  // 保持 rg 行为与 Node 后备的生成目录跳过列表保持一致。
  return DEFAULT_IGNORED_DIRECTORY_GLOBS.flatMap((glob) => ["--glob", glob]);
}

/** 将换行符分隔的 ripgrep 文件输出解析为 POSIX 样式的相对路径。 */
export function parseRgFileLines(stdout: string): string[] {
  return stdout
    .split(/\r?\n/)
    .filter((line) => line.length > 0)
    .map((line) => line.replaceAll("\\", "/"));
}

/** 附加进程输出，同时强制保留最大字符数。 */
function appendLimited(current: string, chunk: string, maxLength: number): string {
  if (current.length >= maxLength) {
    return current;
  }

  return `${current}${chunk}`.slice(0, maxLength);
}

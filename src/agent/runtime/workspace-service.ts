import {WorkspaceScanner, type WorkspaceProfile} from "../../runtime/index.js";
import type {AgentRunState} from "./run-state.js";

/** 用于工作区准备和发现的构造函数选项。 */
export type WorkspaceServiceOptions = {
  /** 所有工作区操作的作用域都是根目录。 */
  workspaceRoot: string;
  /** 可选的扫描器替代实现，主要用于测试或自定义工作区发现。 */
  scanner?: WorkspaceScanner;
};

/** 为运行准备工作区元数据并拥有工作区根边界。 */
export class WorkspaceService {
  private readonly scanner: WorkspaceScanner;

  /** 未提供扫描器时，使用默认扫描器创建工作区服务。 */
  constructor(private readonly options: WorkspaceServiceOptions) {
    this.scanner = options.scanner ?? new WorkspaceScanner();
  }

  /** 工具和验证流程使用的绝对路径或配置指定的工作区根目录。 */
  get root(): string {
    return this.options.workspaceRoot;
  }

  /** 扫描工作区并存储有关运行状态和上下文的结果配置文件。 */
  async prepare(run: AgentRunState): Promise<WorkspaceProfile> {
    const profile = await this.scanner.scan(this.root, run.input.signal);
    run.workspaceProfile = profile;
    run.context.workspaceProfile = profile;
    return profile;
  }
}

/** 创建默认工作区服务。 */
export function createWorkspaceService(
  options: WorkspaceServiceOptions,
): WorkspaceService {
  return new WorkspaceService(options);
}

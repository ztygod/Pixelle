import {
  ChangeTracker,
  JsonCheckpointStore,
  type CheckpointStore,
  type RollbackResult,
} from "../../runtime/index.js";
import type {ToolFileWriter} from "../../tool/index.js";
import type {AgentRuntimeConfig} from "../types.js";
import type {AgentObserver} from "./observer.js";
import type {AgentRunState} from "./run-state.js";
import type {RuntimePolicy} from "./policy.js";
import type {WorkspaceService} from "./workspace-service.js";

/** 跟踪、检查点和回滚文件更改所需的依赖项。 */
export type ChangeRuntimeOptions = {
  /** 用于检查点存储默认值的规范化代理配置。 */
  config: AgentRuntimeConfig;
  /** 提供工作区根目录的工作区服务。 */
  workspace: WorkspaceService;
  /** 为更改安全决策保留的运行时策略依赖性。 */
  policy: RuntimePolicy;
  /** 观察者用于发出变更集生命周期事件。 */
  observer: AgentObserver;
  /** 可选的检查点存储覆盖。 */
  checkpointStore?: CheckpointStore;
};

/** 拥有运行范围的更改跟踪、检查点和回滚行为。 */
export class ChangeRuntime {
  private readonly trackers = new WeakMap<AgentRunState, ChangeTracker>();

  /** 创建一个更改运行时，每次运行都会延迟创建一个 ChangeTracker。 */
  constructor(private readonly options: ChangeRuntimeOptions) {}

  /** 创建运行范围的文件编写器并通过运行上下文将其公开给工具。 */
  prepare(run: AgentRunState): ToolFileWriter {
    const tracker = new ChangeTracker({
      runId: run.runId,
      workspaceRoot: this.options.workspace.root,
      checkpointStore:
        this.options.checkpointStore ??
        new JsonCheckpointStore(
          this.options.config.trace?.directory ?? this.options.workspace.root,
          run.runId,
        ),
    });
    this.trackers.set(run, tracker);
    run.context.fileWriter = tracker;
    return tracker;
  }

  /** 保留当前的脏更改集、更新运行状态并发出事件。 */
  async checkpoint(run: AgentRunState): Promise<void> {
    const tracker = this.requireTracker(run);
    const checkpoint = await tracker.checkpoint();
    if (!checkpoint.changeSet) {
      return;
    }

    run.changes.push(checkpoint.changeSet);
    run.checkpointPath = checkpoint.path ?? run.checkpointPath;
    this.options.observer.changeSetApplied(run, checkpoint.changeSet, checkpoint.path);
  }

  /** 对于失败的运行，以相反的顺序回滚检查点更改。 */
  async rollback(run: AgentRunState): Promise<RollbackResult> {
    const tracker = this.trackers.get(run);
    const changeSet = tracker?.createCurrentChangeSet();
    if (!tracker || !changeSet) {
      return {status: "not_required", restoredFiles: [], conflicts: []};
    }

    this.options.observer.changeSetRollbackStarted(run, changeSet);
    const result = await tracker.rollbackAll();
    this.options.observer.changeSetRollbackCompleted(run, changeSet);
    return result;
  }

  private requireTracker(run: AgentRunState): ChangeTracker {
    const tracker = this.trackers.get(run);
    if (!tracker) {
      throw new Error("ChangeRuntime was not prepared for this run.");
    }

    return tracker;
  }
}

/** 创建默认更改运行时。 */
export function createChangeRuntime(options: ChangeRuntimeOptions): ChangeRuntime {
  return new ChangeRuntime(options);
}

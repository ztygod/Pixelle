import type {EventBus, PixelleEvent} from "../../events/index.js";
import type {VerificationResult, ChangeSet} from "../../runtime/index.js";
import type {ToolResult, ToolStreamChunk} from "../../tool/index.js";
import {createEventMetadata, emitAgentEvent} from "../runtime-utils.js";
import type {AgentModelResponse, AgentToolCall, RunInternalOptions} from "../types.js";
import type {BuildContextDiagnostics} from "../../context/index.js";
import type {AgentRunState} from "./run-state.js";

/** 事件支持的默认观察者的构造函数选项。 */
export type AgentObserverOptions = {
  /** 接收公共运行时、对话、工具和更改事件的事件总线。 */
  eventBus: EventBus<PixelleEvent>;
};

/** 发出公共代理生命周期事件，同时隐藏模块实现细节。 */
export class AgentObserver {
  /** 创建一个发布到提供的事件总线的观察者。 */
  constructor(private readonly options: AgentObserverOptions) {}

  /** 该观察者使用的事件总线；暴露兼容性和测试。 */
  get eventBus(): EventBus<PixelleEvent> {
    return this.options.eventBus;
  }

  /** 发出标准会话、状态、用户消息和任务启动事件。 */
  runStarted(run: AgentRunState): void {
    const metadata = this.metadata(run);
    this.emit(run, {type: "runtime.session_started", sessionId: run.sessionId, metadata});
    this.emit(run, {type: "runtime.status_changed", status: "running", metadata});
    this.emit(run, {
      type: "conversation.user_message",
      content: run.input.prompt,
      metadata,
    });
    this.emit(run, {
      type: "task.started",
      taskId: run.task.id,
      prompt: run.input.prompt,
      metadata,
    });
  }

  /** 发出当前模型/工具循环迭代的辅助阶段。 */
  assistantStage(run: AgentRunState): void {
    this.emit(run, {
      type: "conversation.assistant_stage",
      messageId: run.runId,
      stage: run.iteration === 1 ? "thinking" : "executing",
      metadata: this.metadata(run),
    });
  }

  /** 从模型运行时发出流式传输的助手内容增量。 */
  assistantDelta(run: AgentRunState, delta: string): void {
    this.emit(run, {
      type: "conversation.assistant_delta",
      messageId: run.runId,
      delta,
      stage: "thinking",
      metadata: this.metadata(run),
    });
  }

  /** 发出带有估计令牌计数的运行时上下文构建事件。 */
  contextBuilt(run: AgentRunState, tokenEstimate: number): void {
    this.emit(run, {
      type: "runtime.context_built",
      tokenEstimate,
      metadata: this.metadata(run),
    });
  }

  contextCompacted(run: AgentRunState, diagnostics: BuildContextDiagnostics): void {
    this.emit(run, {
      type: "runtime.context_compacted",
      summarizedMessageCount: diagnostics.summarizedMessageCount,
      droppedSectionCount: diagnostics.droppedSectionCount,
      tokenEstimate: diagnostics.estimatedTotalInputTokens,
      metadata: this.metadata(run),
    });
  }

  contextBudgetFailed(run: AgentRunState, diagnostics: BuildContextDiagnostics): void {
    this.emit(run, {
      type: "runtime.context_budget_failed",
      tokenEstimate: diagnostics.estimatedTotalInputTokens,
      hardInputLimit: diagnostics.budget.hardInputLimit,
      metadata: this.metadata(run),
    });
  }

  /** 为模型请求的工具调用发出公共工具启动事件。 */
  toolStarted(run: AgentRunState, call: AgentToolCall): void {
    this.emit(run, {
      type: "tool.call_started",
      id: call.id,
      name: call.name,
      input: call.arguments,
      status: "running",
      metadata: this.metadata(run),
    });
  }

  /** 发出工具运行时产生的增量输出。 */
  toolStreamed(run: AgentRunState, call: AgentToolCall, stream: ToolStreamChunk): void {
    this.emit(run, {
      type: "tool.call_stream",
      id: call.id,
      name: call.name,
      stream,
      metadata: this.metadata(run),
    });
  }

  /** 中间件最终确定结果后，发出公共已完成或失败的工具事件。 */
  toolCompleted(run: AgentRunState, call: AgentToolCall, result: ToolResult): void {
    if (result.ok) {
      this.emit(run, {
        type: "tool.call_completed",
        id: call.id,
        name: call.name,
        result,
        output: result.data,
        summary: result.message,
        display: result.display,
        metadata: this.metadata(run),
      });
      return;
    }

    this.emit(run, {
      type: "tool.call_failed",
      id: call.id,
      name: call.name,
      result,
      error: result.message,
      code: result.code,
      data: result.data,
      display: result.display,
      metadata: this.metadata(run),
    });
  }

  /** 为设置检查点的编辑集发出更改集创建和应用的事件。 */
  changeSetApplied(
    run: AgentRunState,
    changeSet: ChangeSet,
    checkpointPath?: string,
  ): void {
    const files = changeSet.files.map((file) => file.path);
    const metadata = this.metadata(run);
    this.emit(run, {type: "change_set.created", id: changeSet.id, files, metadata});
    this.emit(run, {
      type: "change_set.applied",
      id: changeSet.id,
      files,
      changes: changeSet.files,
      checkpointPath,
      metadata,
    });
  }

  /** 为一个更改集发出回滚开始事件。 */
  changeSetRollbackStarted(run: AgentRunState, changeSet: ChangeSet): void {
    this.emit(run, {
      type: "change_set.rollback_started",
      id: changeSet.id,
      metadata: this.metadata(run),
    });
  }

  /** 发出一个更改集的回滚完成事件。 */
  changeSetRollbackCompleted(run: AgentRunState, changeSet: ChangeSet): void {
    this.emit(run, {
      type: "change_set.rollback_completed",
      id: changeSet.id,
      metadata: this.metadata(run),
    });
  }

  /** 发出从所选命令列表开始的验证。 */
  verificationStarted(run: AgentRunState, commands: readonly string[]): void {
    this.emit(run, {
      type: "verification.started",
      commands,
      metadata: this.metadata(run),
    });
  }

  /** 发出一批验证已完成的验证。 */
  verificationCompleted(
    run: AgentRunState,
    results: readonly VerificationResult[],
  ): void {
    this.emit(run, {
      type: "verification.completed",
      passed: results.every((result) => result.passed),
      commands: results.map((result) => result.command),
      metadata: this.metadata(run),
    });
  }

  /** 发出正常运行完成和最终会话状态事件。 */
  runCompleted(run: AgentRunState): void {
    const metadata = this.metadata(run);
    this.emit(run, {
      type: "conversation.assistant_done",
      messageId: run.runId,
      metadata,
    });
    this.emit(run, {
      type: "runtime.status_changed",
      status: run.stopReason === "completed" ? "complete" : "waiting",
      detail: run.stopReason,
      metadata,
    });
    this.emit(run, {type: "runtime.session_stopped", sessionId: run.sessionId, metadata});
  }

  /** 针对意外运行错误发出故障状态和会话关闭事件。 */
  runFailed(run: AgentRunState, error: unknown): void {
    const metadata = this.metadata(run);
    this.emit(run, {
      type: "runtime.error",
      message: error instanceof Error ? error.message : "Agent run failed.",
      detail: error,
      metadata,
    });
    this.emit(run, {
      type: "runtime.status_changed",
      status: "error",
      detail: run.stopReason,
      metadata,
    });
    this.emit(run, {type: "runtime.session_stopped", sessionId: run.sessionId, metadata});
  }

  /** 根据最终停止原因准确发出一个终止事件序列。 */
  runTerminated(run: AgentRunState): void {
    if (run.stopReason === "error") {
      this.runFailed(run, run.error);
      return;
    }

    this.runCompleted(run);
  }

  /** 为未来的模型完成事件预留观察器行为钩子。 */
  modelCompleted(_run: AgentRunState, _response: AgentModelResponse): void {}

  /** 为运行期间发出的所有事件构建共享事件元数据。 */
  metadata(run: AgentRunState): Record<string, unknown> {
    return createEventMetadata(run.input, run.sessionId, run.traceId);
  }

  private emit(run: AgentRunState, event: PixelleEvent): void {
    try {
      emitAgentEvent(
        this.options.eventBus,
        event,
        run.internalOptions as RunInternalOptions,
      );
    } catch (error) {
      run.recordFinalizationIssue("observer", error);
    }
  }
}

/** 创建默认的事件支持观察者。 */
export function createAgentObserver(options: AgentObserverOptions): AgentObserver {
  return new AgentObserver(options);
}

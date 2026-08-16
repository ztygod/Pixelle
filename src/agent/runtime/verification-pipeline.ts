import {Verifier, type VerificationResult} from "../../runtime/index.js";
import type {ContextSection} from "../../context/index.js";
import type {AgentRuntimeConfig} from "../types.js";
import type {ChangeRuntime} from "./change-runtime.js";
import type {ContextManager} from "./context-manager.js";
import type {ModelRuntime} from "./model-runtime.js";
import type {AgentObserver} from "./observer.js";
import type {RuntimePolicy} from "./policy.js";
import type {AgentRunState} from "./run-state.js";
import type {ToolRuntime} from "./tool-runtime.js";
import type {WorkspaceService} from "./workspace-service.js";

/** 用于验证运行并选择性地要求模型修复它的依赖项。 */
export type VerificationPipelineOptions = {
  /** 用于验证默认值和修复限制的标准化配置。 */
  config: AgentRuntimeConfig;
  /** 提供验证工作目录的工作区服务。 */
  workspace: WorkspaceService;
  /** 默认验证程序使用的运行时策略。 */
  policy: RuntimePolicy;
  /** 修复尝试期间使用的工具运行时间。 */
  tools: ToolRuntime;
  /** 用于生成修复响应的模型运行时。 */
  model: ModelRuntime;
  /** 上下文管理器用于附加修复提示和响应。 */
  context: ContextManager;
  /** 更改用于检查修复期间所做编辑的运行时间。 */
  changes: ChangeRuntime;
  /** 观察者用于发出验证生命周期事件。 */
  observer: AgentObserver;
  /** 可选的验证器覆盖。 */
  verifier?: Verifier;
};

/** 运行验证命令并执行有界模型/工具修复尝试。 */
export class VerificationPipeline {
  private readonly verifier: Verifier;

  /** 使用策略支持的默认验证器创建验证管道。 */
  constructor(private readonly options: VerificationPipelineOptions) {
    this.verifier = options.verifier ?? new Verifier(options.policy.commandPolicy);
  }

  /** 验证运行、尝试修复故障并更新最终停止原因。 */
  async verifyAndRepair(run: AgentRunState, maxIterations: number): Promise<void> {
    if (!this.shouldVerify(run) || !run.workspaceProfile) {
      return;
    }

    run.task.status = "verifying";
    const commands = this.selectCommands(run);
    this.options.observer.verificationStarted(run, commands);
    const initialResults = await this.verify(run);
    run.verification.push(...initialResults);
    this.options.observer.verificationCompleted(run, initialResults);

    let failedVerification = run.verification.find((result) => !result.passed);
    const maxRepairAttempts =
      run.input.maxRepairAttempts ?? this.options.config.runtime.maxRepairAttempts;

    for (
      let repairAttempt = 1;
      failedVerification && repairAttempt <= maxRepairAttempts;
      repairAttempt += 1
    ) {
      if (!run.canContinue(maxIterations)) {
        break;
      }

      run.task.status = "repairing";
      run.nextIteration();
      this.options.observer.assistantStage(run);
      const response = await this.options.model.generate(
        await this.options.context.buildModelRequest(run, {
          stage: "repair",
          tools: this.options.tools.schemas(),
          additionalSections: [
            createVerificationFailureSection(failedVerification, repairAttempt),
          ],
        }),
        run,
      );
      this.options.context.appendAssistantResponse(run, response);
      const toolResults = await this.options.tools.execute(
        run,
        response.toolCalls.map((toolCall) => ({...toolCall, iteration: run.iteration})),
      );
      this.options.context.appendToolResults(run, toolResults);
      await this.options.changes.checkpoint(run);

      const repairResults = await this.verify(run);
      run.verification.push(...repairResults);
      this.options.observer.verificationCompleted(run, repairResults);
      failedVerification = repairResults.find((result) => !result.passed);
    }

    if (failedVerification) {
      run.stopReason = "error";
      run.content =
        `${run.content}\n\nVerification failed: ${failedVerification.command}`.trim();
    } else {
      run.stopReason = "completed";
    }
  }

  private shouldVerify(run: AgentRunState): boolean {
    return (
      run.input.verification?.enabled ??
      this.options.config.verification?.enabled ??
      run.input.mode !== "ask"
    );
  }

  private selectCommands(run: AgentRunState): string[] {
    if (!run.workspaceProfile) {
      return [];
    }

    return this.verifier.selectCommands(
      run.workspaceProfile,
      run.input.verification?.commands?.length
        ? run.input.verification.commands
        : this.options.config.verification?.commands,
    );
  }

  private verify(run: AgentRunState): Promise<VerificationResult[]> {
    if (!run.workspaceProfile) {
      return Promise.resolve([]);
    }

    return this.verifier.verify(this.options.workspace.root, run.workspaceProfile, {
      commands: run.input.verification?.commands?.length
        ? run.input.verification.commands
        : this.options.config.verification?.commands,
      signal: run.input.signal,
    });
  }
}

/** Creates the default verification pipeline. */
export function createVerificationPipeline(
  options: VerificationPipelineOptions,
): VerificationPipeline {
  return new VerificationPipeline(options);
}

/** Builds the required runtime section for the current verification failure. */
function createVerificationFailureSection(
  failure: VerificationResult,
  repairAttempt: number,
): ContextSection {
  const output = [failure.stderr, failure.stdout].filter(Boolean).join("\n\n");

  return {
    id: `verification-failure:${repairAttempt}`,
    replaceKey: "current-verification-failure",
    title: "Current Verification Failure",
    priority: 1_000,
    retention: "required",
    source: {kind: "verification", ref: failure.command},
    content: [
      `Verification failed on repair attempt ${repairAttempt}.`,
      `Command: ${failure.command}`,
      `Exit code: ${failure.exitCode ?? "none"}`,
      "Fix the issue using the available tools, then stop when the change is ready for verification.",
      "Verification output:",
      output.slice(0, 12_000),
    ].join("\n\n"),
  };
}

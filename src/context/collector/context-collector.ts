import type {AgentContextProvider, AgentContextValue} from "../../agent/types.js";
import type {AgentMemory} from "../../agent/runtime/memory.js";
import type {AgentRunState} from "../../agent/runtime/run-state.js";
import type {ContextDocument, ContextSection} from "../types.js";
import {ContextProviderExecutor} from "./context-provider-executor.js";

export type ContextCollectorOptions = {
  memory: AgentMemory;

  /**
   * 静态上下文提供者。
   *
   * 这些提供器在创建 Agent 运行时时注册。
   */
  contextProviders?: readonly AgentContextProvider[];
};

export type CollectContextOptions = {
  stage?: ContextDocument["metadata"]["stage"];
};

/**
 * 收集上下文源并构建 ContextDocument。
 *
 * 职责：
 * - 加载内存
 * - 收集工作区/用户上下文
 * - 执行上下文提供者
 * - 将值转换为 ContextSection
 *
 * 不负责：
 * - 令牌预算
 * - 压缩
 * - 订购政策
 * - 提示词组装
 */
export class ContextCollector {
  private readonly contextProviders: readonly AgentContextProvider[];

  private readonly providerExecutor: ContextProviderExecutor;

  constructor(private readonly options: ContextCollectorOptions) {
    this.contextProviders = options.contextProviders ?? [];

    this.providerExecutor = new ContextProviderExecutor();
  }

  async collect(
    run: AgentRunState,
    options: CollectContextOptions = {},
  ): Promise<ContextDocument> {
    const sections: ContextSection[] = [];

    /**
     * 内存上下文
     */
    const memories = await this.loadMemory(run);

    sections.push(...memories.map((value) => toContextSection(value, "memory")));

    /**
     * 用户提供的上下文
     */
    sections.push(
      ...(run.input.context ?? []).map((value) => toContextSection(value, "user")),
    );

    /**
     * 工作区上下文
     */
    sections.push({
      title: "Workspace Profile",

      priority: 100,

      content: JSON.stringify(run.workspaceProfile, null, 2),

      source: {
        kind: "workspace",
      },
    });

    /**
     * 上下文提供者
     */
    const providers = [...this.contextProviders, ...(run.input.contextProviders ?? [])];

    const providerResults = await this.providerExecutor.execute(providers, run.context);

    for (const result of providerResults) {
      /**
       * 非关键提供器故障
       *
       * 执行器已经隔离了错误。
       * 收集器仅跳过无效结果。
       */
      if (!result.success) {
        console.warn(`[ContextProvider] ${result.provider.name} failed:`, result.error);

        continue;
      }

      if (result.value === undefined) {
        continue;
      }

      sections.push(toProviderSection(result.provider, result.value));
    }

    return {
      sections,
      transcript: run.messages,
      metadata: {
        runId: run.runId,
        iteration: run.iteration,
        stage: options.stage ?? "agent",
      },
    };
  }

  private async loadMemory(run: AgentRunState): Promise<AgentContextValue[]> {
    const runMemory = await this.options.memory.loadRunMemory?.(run);
    const projectMemory = await this.options.memory.loadProjectMemory?.(run);

    return [...(projectMemory ?? []), ...(runMemory ?? [])];
  }
}

/**
 * Convert common context value to ContextSection.
 */
function toContextSection(
  value: AgentContextValue,
  source: "memory" | "user",
): ContextSection {
  if (typeof value === "string") {
    return {
      content: value,

      source: {
        kind: source,
      },
    };
  }

  return {
    ...value,

    source: {
      kind: source,
    },
  };
}

/**
 * 将提供器结果转换为 ContextSection。
 */
function toProviderSection(
  provider: AgentContextProvider,
  value: AgentContextValue,
): ContextSection {
  if (typeof value === "string") {
    return {
      title: provider.name,

      content: value,

      source: {
        kind: "provider",

        ref: provider.name,
      },
    };
  }

  return {
    title: value.title ?? provider.name,

    ...value,

    source: {
      kind: "provider",

      ref: provider.name,
    },
  };
}

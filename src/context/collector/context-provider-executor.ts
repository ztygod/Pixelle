import type {
  AgentContextProvider,
  AgentContextValue,
  AgentRunContext,
} from "../../agent/types.js";

export type ProviderExecutionResult = {
  provider: AgentContextProvider;
  value?: AgentContextValue;
  error?: Error;
  durationMs: number;
  success: boolean;
};

/**
 * 隔离地执行上下文提供者。
 *
 * 职责：
 * - 同时执行提供者。
 * - 独立处理提供器故障。
 * - 应用超时策略。
 * - 收集执行指标。
 *
 * 不负责：
 * - 将提供器结果转换为 ContextSection。
 * - 确定提供器失败是否致命。
 */
export class ContextProviderExecutor {
  async execute(
    providers: readonly AgentContextProvider[],
    context: AgentRunContext,
  ): Promise<ProviderExecutionResult[]> {
    return Promise.all(
      providers.map((provider) => this.executeProvider(provider, context)),
    );
  }

  private async executeProvider(
    provider: AgentContextProvider,
    context: AgentRunContext,
  ): Promise<ProviderExecutionResult> {
    const start = Date.now();
    const controller = new AbortController();

    try {
      const value = await this.withTimeout(
        provider.build(context, {signal: controller.signal}),
        provider.timeoutMs,
        provider.name,
      );

      return {
        provider,
        value,
        success: true,
        durationMs: Date.now() - start,
      };
    } catch (error) {
      return {
        provider,
        error: error instanceof Error ? error : new Error(String(error)),
        success: false,
        durationMs: Date.now() - start,
      };
    }
  }

  private async withTimeout<T>(
    promise: Promise<T>,
    timeoutMs?: number,
    providerName?: string,
  ): Promise<T> {
    /**
     * 如果提供器没有定义超时，
     * 直接等待 provider 执行。
     */
    if (!timeoutMs) {
      return promise;
    }

    return Promise.race([
      promise,

      new Promise<T>((_, reject) => {
        const timer = setTimeout(() => {
          reject(
            new Error(`Context provider "${providerName}" timeout after ${timeoutMs}ms`),
          );
        }, timeoutMs);

        /**
         * 在 Node.js 环境中：
         * 防止计时器使进程保持活动状态。
         */
        timer.unref?.();
      }),
    ]);
  }
}

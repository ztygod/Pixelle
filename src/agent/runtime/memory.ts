import type {AgentContextValue} from "../types.js";
import type {AgentRunState} from "./run-state.js";

/** ContextManager 用于加载和保存上下文知识的内存边界。 */
export type AgentMemory = {
  /** 加载当前运行或对话范围内的内存。 */
  loadRunMemory?(
    run: AgentRunState,
  ): Promise<readonly AgentContextValue[]> | readonly AgentContextValue[];
  /** 加载持久的项目级内存和首选项。 */
  loadProjectMemory?(
    run: AgentRunState,
  ): Promise<readonly AgentContextValue[]> | readonly AgentContextValue[];
  /** 运行完成后保留任何有价值的信息。 */
  saveRunMemory?(run: AgentRunState): Promise<void> | void;
};

/** 创建一个故意存储和返回任何内容的内存实现。 */
export function createNoopMemory(): AgentMemory {
  return {
    loadRunMemory: () => [],
    loadProjectMemory: () => [],
    saveRunMemory: () => {},
  };
}

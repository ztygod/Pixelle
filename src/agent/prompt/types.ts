export type SystemPromptSource = "core" | "mode" | "config" | "run" | "response";

/** 系统提示的一个稳定、可检查的组件。 */
export type SystemPromptSection = {
  id: string;
  title: string;
  content: string;
  source: SystemPromptSource;
  locked: boolean;
};

/** 版本化系统提示在代理运行时已解决一次。 */
export type ResolvedSystemPrompt = {
  version: "pixelle-coding-agent/v1";
  sections: readonly SystemPromptSection[];
  content: string;
};

export type ResolveSystemPromptInput = {
  mode: "ask" | "edit";
  configInstructions: readonly string[];
  runInstructions: readonly string[];
};

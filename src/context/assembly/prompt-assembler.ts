import type {LLMMessage} from "../../llm/types.js";
import type {ResolvedSystemPrompt} from "../../agent/prompt/index.js";
import type {TranscriptProjection} from "../types.js";

/** 将上下文文档和投影文本组装成模型消息。 */
export class PromptAssembler {
  assembleSystemPrompt(prompt: ResolvedSystemPrompt, contextText: string): string {
    if (!contextText) {
      return prompt.content;
    }

    return `${prompt.content}\n\n# Runtime Context\n${contextText}`;
  }

  assemble(
    prompt: ResolvedSystemPrompt,
    projection: TranscriptProjection,
    contextText: string,
  ): readonly LLMMessage[] {
    return this.assembleWithSystemPrompt(
      this.assembleSystemPrompt(prompt, contextText),
      projection,
    );
  }

  assembleWithSystemPrompt(
    systemPrompt: string,
    projection: TranscriptProjection,
  ): readonly LLMMessage[] {
    return [{role: "system", content: systemPrompt}, ...projection.messages];
  }
}

import type {
  LLMGenerateInput,
  LLMResponse,
  LLMStreamChunk,
  LLMStreamInput,
} from "./types.js";

/** 所有 Pixelle LLM 客户端的基础契约。 */
export abstract class BaseLLMClient {
  abstract generate(input: LLMGenerateInput): Promise<LLMResponse>;

  async *stream(input: LLMStreamInput): AsyncIterable<LLMStreamChunk> {
    const response = await this.generate(input);
    if (response.content) {
      yield {
        type: "content_delta",
        content: response.content,
        raw: response.raw,
      };
    }

    yield {
      type: "done",
      response,
      raw: response.raw,
    };
  }
}

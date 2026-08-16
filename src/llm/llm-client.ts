import type {LLMClientConfig} from "../config/index.js";
import {BaseLLMClient} from "./llm-base.js";
import {AnthropicLLMClient} from "./provider/anthropic-compatible-client.js";
import {OpenAICompatibleLLMClient} from "./provider/openai-compatible-client.js";
import type {
  LLMGenerateInput,
  LLMResponse,
  LLMStreamChunk,
  LLMStreamInput,
} from "./types.js";

/** 根据配置选择提供器适配器的公共 LLM 门面。 */
export class LLMClient extends BaseLLMClient {
  private readonly providerClient: BaseLLMClient;

  constructor(config: LLMClientConfig) {
    super();

    switch (config.provider) {
      case "openai-compatible":
        this.providerClient = new OpenAICompatibleLLMClient(config);
        break;
      case "anthropic":
        this.providerClient = new AnthropicLLMClient(config);
        break;
    }
  }

  override generate(input: LLMGenerateInput): Promise<LLMResponse> {
    return this.providerClient.generate(input);
  }

  override stream(input: LLMStreamInput): AsyncIterable<LLMStreamChunk> {
    return this.providerClient.stream(input);
  }
}

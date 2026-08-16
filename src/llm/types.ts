/** Pixelle 运行时代码使用的提供器无关聊天消息格式。 */
export type LLMMessage =
  | {
      role: "system";
      content: string;
    }
  | {
      role: "user";
      content: string;
    }
  | {
      role: "assistant";
      content?: string;
      toolCalls?: readonly LLMToolCall[];
    }
  | {
      role: "tool";
      toolCallId: string;
      name: string;
      content: string;
    };

/** 与 LLM 请求一起发送的提供者中立工具声明。 */
export type LLMTool = {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
};

/** 助理响应请求的标准化工具调用。 */
export type LLMToolCall = {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
};

/** 非流式 LLM 生成所接受的输入。 */
export type LLMGenerateInput = {
  messages: readonly LLMMessage[];
  tools?: readonly LLMTool[];
  timeoutMs?: number;
  maxRetries?: number;
};

export type LLMStreamInput = LLMGenerateInput;

/** 标准化非流式 LLM 响应。 */
export type LLMResponse = {
  content: string;
  toolCalls: LLMToolCall[];
  usage?: LLMUsage;
  raw?: unknown;
};

/** 由流式 LLM 生成发出的增量块。 */
export type LLMStreamChunk =
  | {
      type: "content_delta";
      content: string;
      raw?: unknown;
    }
  | {
      type: "tool_call_delta";
      toolCall: Partial<LLMToolCall> & {index: number};
      raw?: unknown;
    }
  | {
      type: "done";
      response: LLMResponse;
      raw?: unknown;
    };

/** 在数据可用时，对不同提供器的令牌用量进行规范化。 */
export type LLMUsage = {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
};

import type {LLMProvider} from "../config/types.js";

/** LLM 故障的稳定错误代码值。 */
export type LLMErrorCode =
  | "llm_error"
  | "llm_timeout"
  | "llm_rate_limit"
  | "llm_auth"
  | "llm_network"
  | "llm_model"
  | "llm_response_format"
  | "llm_unsupported_feature";

/** 附加到标准化 LLM 错误的元数据。 */
export type LLMErrorOptions = {
  code?: LLMErrorCode;
  provider?: LLMProvider;
  status?: number;
  model?: string;
  retryable?: boolean;
  cause?: unknown;
};

/** 所有规范化 LLM 提供器故障的基类。 */
export class LLMError extends Error {
  readonly code: LLMErrorCode;
  readonly provider?: LLMProvider;
  readonly status?: number;
  readonly model?: string;
  readonly retryable: boolean;

  constructor(message: string, options: LLMErrorOptions = {}) {
    super(message, {cause: options.cause});
    this.name = "LLMError";
    this.code = options.code ?? "llm_error";
    this.provider = options.provider;
    this.status = options.status;
    this.model = options.model;
    this.retryable = options.retryable ?? false;
  }
}

/** 当 LLM 请求超过超时时引发。 */
export class LLMTimeoutError extends LLMError {
  constructor(timeoutMs: number, options: Omit<LLMErrorOptions, "code"> = {}) {
    super(`LLM request timed out after ${timeoutMs}ms.`, {
      ...options,
      code: "llm_timeout",
      retryable: true,
    });
    this.name = "LLMTimeoutError";
  }
}

/** 提供器返回限流响应时抛出。 */
export class LLMRateLimitError extends LLMError {
  constructor(
    message = "LLM provider rate limit exceeded.",
    options: Omit<LLMErrorOptions, "code"> = {},
  ) {
    super(message, {
      ...options,
      code: "llm_rate_limit",
      retryable: true,
    });
    this.name = "LLMRateLimitError";
  }
}

/** 提供器身份验证失败时抛出。 */
export class LLMAuthError extends LLMError {
  constructor(
    message = "LLM provider authentication failed.",
    options: Omit<LLMErrorOptions, "code"> = {},
  ) {
    super(message, {
      ...options,
      code: "llm_auth",
      retryable: false,
    });
    this.name = "LLMAuthError";
  }
}

/** Raised for retryable network or upstream availability failures. */
export class LLMNetworkError extends LLMError {
  constructor(
    message = "LLM provider network request failed.",
    options: Omit<LLMErrorOptions, "code"> = {},
  ) {
    super(message, {
      ...options,
      code: "llm_network",
      retryable: true,
    });
    this.name = "LLMNetworkError";
  }
}

/** Raised when the requested model is unavailable or invalid. */
export class LLMModelError extends LLMError {
  constructor(
    message = "LLM model is unavailable or unsupported.",
    options: Omit<LLMErrorOptions, "code"> = {},
  ) {
    super(message, {
      ...options,
      code: "llm_model",
      retryable: false,
    });
    this.name = "LLMModelError";
  }
}

/** 无法安全规范化提供器响应时抛出。 */
export class LLMResponseFormatError extends LLMError {
  constructor(
    message = "LLM provider returned an unexpected response format.",
    options: Omit<LLMErrorOptions, "code"> = {},
  ) {
    super(message, {
      ...options,
      code: "llm_response_format",
      retryable: false,
    });
    this.name = "LLMResponseFormatError";
  }
}

/** 提供器不支持请求的 LLM 功能时抛出。 */
export class LLMUnsupportedFeatureError extends LLMError {
  constructor(message: string, options: Omit<LLMErrorOptions, "code"> = {}) {
    super(message, {
      ...options,
      code: "llm_unsupported_feature",
      retryable: false,
    });
    this.name = "LLMUnsupportedFeatureError";
  }
}

/** 配置加载器公开的完整 Pixelle 代理配置。 */
export type AgentConfig = {
  llm: LLMClientConfig;
  runtime: RuntimeConfig;
  permissions: PermissionConfig;
  verification: VerificationConfig;
  trace: TraceConfig;
};

/** 从 pixelle.toml 加载运行时就绪的 LLM 配置。 */
export type LLMClientConfig = {
  provider: LLMProvider;
  model: string;
  temperature: number;
  timeoutMs: number;
  maxRetries: number;
  apiKey?: string;
  apiKeyEnv?: string;
  baseUrl?: string;
};

/** 运行时代码使用的代理循环选项。 */
export type RuntimeConfig = {
  maxIterations: number;
  maxRepairAttempts: number;
  tokensLimit: number;
  systemInstructions: string[];
  workspaceDir: string;
  rollbackOnFailure: boolean;
};

export type PermissionConfig = {
  readFile: boolean;
  writeFile: boolean;
  network: boolean;
  shell: boolean;
};

export type VerificationConfig = {
  enabled: boolean;
  commands: string[];
};

export type TraceConfig = {
  enabled: boolean;
  directory: string;
};

/** 验证之前从 pixelle.toml 接受部分配置形状。 */
export type AgentConfigInput = {
  llm?: Partial<LLMClientConfig>;
  runtime?: Partial<RuntimeConfig>;
  permissions?: Partial<PermissionConfig>;
  verification?: Partial<VerificationConfig>;
  trace?: Partial<TraceConfig>;
};

/** 用于定位 pixelle.toml 的选项*/
export type LoadAgentConfigOptions = {
  cwd?: string;
  configFile?: string;
};

/** LLM 提供器。 */
export type LLMProvider = "openai-compatible" | "anthropic";

export type LoadPixelleConfigOptions = LoadAgentConfigOptions;

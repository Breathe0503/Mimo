/**
 * 运行时配置（来自 .env 中的 EXPO_PUBLIC_* 变量，见 .env.example）
 */
export type MimoConfig = {
  apiKey: string;
  baseURL: string;
  model: string;
};

export function getMimoConfig(): MimoConfig {
  return {
    apiKey: (process.env.EXPO_PUBLIC_MIMO_API_KEY ?? '').trim(),
    baseURL: (process.env.EXPO_PUBLIC_MIMO_BASE_URL ?? '').trim(),
    model: (process.env.EXPO_PUBLIC_MIMO_MODEL ?? '').trim(),
  };
}

/** 鉴权与网关：模型可在聊天页选择，EXPO_PUBLIC_MIMO_MODEL 仅作默认选中项 */
export function validateMimoConfig(config: MimoConfig): string | null {
  if (!config.apiKey) {
    return '未配置 EXPO_PUBLIC_MIMO_API_KEY，请复制 .env.example 为 .env 并填写。';
  }
  if (!config.baseURL) {
    return '未配置 EXPO_PUBLIC_MIMO_BASE_URL，请填写 MiMo OpenAI 兼容接口的 Base URL。';
  }
  return null;
}

function envTruthy(v: string | undefined): boolean | undefined {
  const t = (v ?? '').trim().toLowerCase();
  if (!t) return undefined;
  if (t === 'true' || t === '1' || t === 'yes') return true;
  if (t === 'false' || t === '0' || t === 'no') return false;
  return undefined;
}

/** 聊天默认是否开启推理（thinking）；未配置时为 false */
export function getDefaultReasoningEnabledFromEnv(): boolean {
  return envTruthy(process.env.EXPO_PUBLIC_MIMO_REASONING_ENABLED) ?? false;
}

/**
 * 是否在响应中包含推理内容（若网关支持）；未配置时不传该字段。
 * @see https://platform.xiaomimimo.com/docs/zh-CN/api/chat/openai-api
 */
export function getIncludeReasoningFromEnv(): boolean | undefined {
  return envTruthy(process.env.EXPO_PUBLIC_MIMO_INCLUDE_REASONING);
}

/** MiMo Chat Completions（OpenAI 兼容）支持的模型列表（用于文本对话） */
export const MIMO_CHAT_MODELS = [
  'mimo-v2.5-pro',
  'mimo-v2.5',
  'mimo-v2-pro',
  'mimo-v2-omni',
  'mimo-v2-flash',
] as const;

/** MiMo Speech Synthesis（TTS）支持的模型列表 */
export const MIMO_TTS_MODELS = [
  'mimo-v2.5-tts',
  'mimo-v2.5-tts-voicedesign',
  'mimo-v2.5-tts-voiceclone',
  'mimo-v2-tts',
] as const;

export type MimoChatModelId = (typeof MIMO_CHAT_MODELS)[number];
export type MimoTtsModelId = (typeof MIMO_TTS_MODELS)[number];
export type MimoModelId = MimoChatModelId | MimoTtsModelId;

export const MIMO_ALL_MODELS: readonly MimoModelId[] = [
  ...MIMO_CHAT_MODELS,
  ...MIMO_TTS_MODELS,
] as const;

function normalizeModelId(id: string): string {
  return id.trim().toLowerCase();
}

export function getDefaultModelFromEnv(envModel: string): MimoModelId {
  const normalized = normalizeModelId(envModel);
  if (normalized && isMimoModel(normalized)) {
    return normalized;
  }
  // 默认选聊天模型（保证聊天页最小可用）
  return MIMO_CHAT_MODELS[0];
}

export function isMimoChatModel(id: string): id is MimoChatModelId {
  const normalized = normalizeModelId(id);
  return (MIMO_CHAT_MODELS as readonly string[]).includes(normalized);
}

export function isMimoTtsModel(id: string): id is MimoTtsModelId {
  const normalized = normalizeModelId(id);
  return (MIMO_TTS_MODELS as readonly string[]).includes(normalized);
}

export function isMimoModel(id: string): id is MimoModelId {
  return isMimoChatModel(id) || isMimoTtsModel(id);
}

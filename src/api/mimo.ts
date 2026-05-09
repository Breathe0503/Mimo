import OpenAI, { APIError } from 'openai';
import type { ChatCompletionChunk } from 'openai/resources/chat/completions';

import { getMimoConfig, validateMimoConfig } from '../config/env';

export type { ChatCompletionChunk };

export type ChatMessage = {
  role: 'user' | 'assistant' | 'system';
  content: string;
};

const DEFAULT_TIMEOUT_MS = 60_000;

function apiErrorDetail(error: APIError): string {
  const raw = error.error;
  if (raw && typeof raw === 'object' && 'message' in raw) {
    const m = (raw as { message?: unknown }).message;
    if (typeof m === 'string' && m.trim()) {
      return m.trim();
    }
  }
  return error.message || '';
}

export function formatMimoError(error: unknown): string {
  if (error instanceof Error && error.name === 'AbortError') {
    return `请求超时（${DEFAULT_TIMEOUT_MS / 1000}s）`;
  }
  if (error instanceof APIError) {
    const detail = apiErrorDetail(error);
    return (
      detail ||
      error.message ||
      `请求失败（HTTP ${error.status ?? '?' }）`
    );
  }
  if (error instanceof Error) {
    return error.message;
  }
  return '未知错误';
}

/** 未显式关闭流式时默认开启；网关不支持 stream 时会在 sendChatStream 内回退为非流式 */
function isStreamingExplicitlyDisabled(): boolean {
  const v = (process.env.EXPO_PUBLIC_MIMO_STREAM ?? '').trim().toLowerCase();
  return v === 'false' || v === '0' || v === 'no';
}

function chatCompletionPayload(
  model: string,
  messages: ChatMessage[],
  opts: Pick<SendChatOptions, 'reasoning' | 'include_reasoning'> & { stream?: boolean }
): Record<string, unknown> {
  const body: Record<string, unknown> = { model, messages };
  if (opts.stream) body.stream = true;
  if (opts.reasoning !== undefined) body.reasoning = opts.reasoning;
  if (opts.include_reasoning !== undefined) body.include_reasoning = opts.include_reasoning;
  return body;
}

function syntheticFinalChunk(
  model: string,
  fullText: string
): ChatCompletionChunk {
  return {
    id: 'mimo-non-stream',
    object: 'chat.completion.chunk',
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [
      {
        index: 0,
        delta: { role: 'assistant' as const, content: fullText },
        finish_reason: 'stop',
      },
    ],
  } as ChatCompletionChunk;
}

/** MiMo OpenAI 兼容扩展：显式开关推理（thinking），参见文档 */
export type MimoReasoningParam = {
  enabled: boolean;
};

export type SendChatOptions = {
  /** 当前选用的模型 ID（与控制台一致） */
  model: string;
  /**
   * MiMo 扩展字段：控制是否进入推理/thinking。
   * @see https://platform.xiaomimimo.com/docs/zh-CN/api/chat/openai-api
   */
  reasoning?: MimoReasoningParam;
  /** 若网关支持，在响应中包含推理过程 */
  include_reasoning?: boolean;
};

export type StreamChatOptions = SendChatOptions & {
  /**
   * 每个流式 chunk（与 OpenAI Chat Completions chunk 结构一致）；
   * `accumulatedText` 为截至当前 chunk 拼接后的助手正文。
   */
  onChunk?: (chunk: ChatCompletionChunk, accumulatedText: string) => void;
  signal?: AbortSignal;
};

export type SendTtsOptions = {
  model: string;
  /**
   * TTS 文本内容：
   * - mimo-v2.5-tts / mimo-v2-tts / mimo-v2.5-tts-voiceclone：作为要朗读的文本
   * - mimo-v2.5-tts-voicedesign：作为“声音设计描述”
   */
  text: string;
  /**
   * built-in voice（如 mimo_default/default_en/default_zh 等），用于 mimo-v2.5-tts / mimo-v2-tts
   * voicedesign 通常用固定值（例如 Default）
   */
  voice?: string;
  /**
   * voice clone 需要传入参考音频（data URI），例如：data:audio/mpeg;base64,xxxxx
   */
  voiceDataUri?: string;
};

/**
 * 调用 MiMo OpenAI 兼容 Chat Completions（非流式）
 */
export async function sendChat(
  messages: ChatMessage[],
  options: SendChatOptions
): Promise<string> {
  const config = getMimoConfig();
  const validationError = validateMimoConfig(config);
  if (validationError) {
    throw new Error(validationError);
  }

  const model = options.model.trim();
  if (!model) {
    throw new Error('请选择模型');
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

  const client = new OpenAI({
    apiKey: config.apiKey,
    baseURL: config.baseURL,
    dangerouslyAllowBrowser: true,
    maxRetries: 0,
  });

  try {
    const completion = (await client.chat.completions.create(
      chatCompletionPayload(model, messages, {
        reasoning: options.reasoning,
        include_reasoning: options.include_reasoning,
      }) as unknown as Parameters<typeof client.chat.completions.create>[0],
      { signal: controller.signal }
    )) as {
      choices: Array<{ message?: { content?: string | null } }>;
    };

    const text = completion.choices[0]?.message?.content?.trim();
    if (!text) {
      throw new Error('模型返回内容为空，请检查模型名与接口路径是否正确');
    }
    return text;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * 流式 Chat Completions：按 chunk 推送，返回完整拼接文本。
 * 若网关对 stream 返回 400（常见：当前路由不支持 SSE），自动改为非流式一次请求，
 * 并以单次 synthetic chunk 回调，保证 UI 仍有一条完整助手消息。
 */
export async function sendChatStream(
  messages: ChatMessage[],
  options: StreamChatOptions
): Promise<string> {
  const config = getMimoConfig();
  const validationError = validateMimoConfig(config);
  if (validationError) {
    throw new Error(validationError);
  }

  const model = options.model.trim();
  if (!model) {
    throw new Error('请选择模型');
  }

  const finishNonStream = async (): Promise<string> => {
    const text = await sendChat(messages, {
      model,
      reasoning: options.reasoning,
      include_reasoning: options.include_reasoning,
    });
    options.onChunk?.(syntheticFinalChunk(model, text), text);
    return text;
  };

  if (isStreamingExplicitlyDisabled()) {
    return finishNonStream();
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

  const outerSignal = options.signal;
  const onAbort = () => controller.abort();
  if (outerSignal) {
    if (outerSignal.aborted) controller.abort();
    else outerSignal.addEventListener('abort', onAbort, { once: true });
  }

  const client = new OpenAI({
    apiKey: config.apiKey,
    baseURL: config.baseURL,
    dangerouslyAllowBrowser: true,
    maxRetries: 0,
  });

  try {
    let stream: AsyncIterable<ChatCompletionChunk>;
    try {
      stream = (await client.chat.completions.create(
        chatCompletionPayload(model, messages, {
          stream: true,
          reasoning: options.reasoning,
          include_reasoning: options.include_reasoning,
        }) as unknown as Parameters<typeof client.chat.completions.create>[0],
        { signal: controller.signal }
      )) as AsyncIterable<ChatCompletionChunk>;
    } catch (e) {
      if (e instanceof APIError && e.status === 400) {
        return finishNonStream();
      }
      throw e;
    }

    let full = '';
    for await (const chunk of stream) {
      const piece = chunk.choices[0]?.delta?.content ?? '';
      if (piece) {
        full += piece;
      }
      options.onChunk?.(chunk, full);
    }

    if (!full.trim()) {
      throw new Error('模型返回内容为空，请检查模型名与接口路径是否正确');
    }
    return full;
  } finally {
    clearTimeout(timeoutId);
    if (outerSignal) {
      outerSignal.removeEventListener('abort', onAbort);
    }
  }
}

type TtsResponse = {
  base64AudioData: string;
  mimeType: string;
};

function base64ToMimeType(format: string): string {
  switch (format) {
    case 'mp3':
      return 'audio/mpeg';
    case 'wav':
      return 'audio/wav';
    default:
      // 文档中语音输出常用 pcm16，但当前我们不尝试直接播放 pcm16
      return `audio/${format}`;
  }
}

/**
 * 调用 MiMo Speech Synthesis（非流式）
 * 返回 base64 音频数据，由调用方决定如何播放/落盘。
 */
export async function sendTts(options: SendTtsOptions): Promise<TtsResponse> {
  const config = getMimoConfig();
  const validationError = validateMimoConfig(config);
  if (validationError) {
    throw new Error(validationError);
  }

  const model = options.model.trim();
  const trimmedText = options.text.trim();
  if (!model) {
    throw new Error('请选择模型');
  }
  if (!trimmedText) {
    throw new Error('请输入要朗读的文本');
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

  const client = new OpenAI({
    apiKey: config.apiKey,
    baseURL: config.baseURL,
    dangerouslyAllowBrowser: true,
    maxRetries: 0,
  });

  // 依据不同 TTS 系列模型组织 messages 与 audio 参数
  const isVoiceDesign = model === 'mimo-v2.5-tts-voicedesign';
  const isVoiceClone = model === 'mimo-v2.5-tts-voiceclone';
  const isLegacyTts = model === 'mimo-v2-tts';

  const messages: ChatMessage[] = isVoiceDesign
    ? [{ role: 'user', content: trimmedText }]
    : [
        // docs 示例里 voice / tts 的“要朗读文本”放在 assistant content
        { role: 'user', content: '' },
        { role: 'assistant', content: trimmedText },
      ];

  const audioFormat = isVoiceDesign ? 'mp3' : 'wav';
  const mimeType = base64ToMimeType(audioFormat);

  const voice =
    isVoiceClone
      ? (options.voiceDataUri ?? '').trim()
      : (options.voice ?? (isLegacyTts ? 'default_en' : 'default_en')).trim();

  if (!isVoiceClone && !voice) {
    throw new Error('请选择/填写 TTS voice（例如 default_en）');
  }
  if (isVoiceClone && !voice) {
    throw new Error('voice clone 需要填写 voiceDataUri（例如 data:audio/mpeg;base64,xxxxx）');
  }

  try {
    const completion = await client.chat.completions.create(
      {
        model,
        messages,
        audio: {
          format: audioFormat,
          // voicedesign 模型的 voice 值在示例里是 Default（我们给个兜底）
          voice: isVoiceDesign ? 'Default' : voice,
        } as any,
      } as any,
      { signal: controller.signal }
    );

    const audioData = (completion as any)?.choices?.[0]?.message?.audio?.data as
      | string
      | undefined;
    if (!audioData) {
      throw new Error('模型未返回音频数据，请检查模型名/voice/接口是否支持该音频格式');
    }

    return {
      base64AudioData: audioData,
      mimeType,
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

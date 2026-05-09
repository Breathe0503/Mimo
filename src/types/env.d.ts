declare namespace NodeJS {
  interface ProcessEnv {
    EXPO_PUBLIC_MIMO_API_KEY?: string;
    EXPO_PUBLIC_MIMO_BASE_URL?: string;
    EXPO_PUBLIC_MIMO_MODEL?: string;
    /** 设为 false / 0 / no 时跳过 SSE，直接用非流式 Chat（可避免网关不支持 stream 时的 400） */
    EXPO_PUBLIC_MIMO_STREAM?: string;
    /** 可选：默认是否开启推理/thinking（true / false）；聊天页可改，并会持久化 */
    EXPO_PUBLIC_MIMO_REASONING_ENABLED?: string;
    /** 可选：是否在响应中包含推理过程（true / false）；未设置则不传 */
    EXPO_PUBLIC_MIMO_INCLUDE_REASONING?: string;
  }
}

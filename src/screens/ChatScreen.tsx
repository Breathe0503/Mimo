import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { Audio } from 'expo-av';
import * as FileSystem from 'expo-file-system';
import Markdown from 'react-native-markdown-display';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  formatMimoError,
  sendChatStream,
  sendTts,
  type ChatMessage,
} from '../api/mimo';
import { useAppTheme } from '../context/ThemeContext';
import {
  getDefaultReasoningEnabledFromEnv,
  getIncludeReasoningFromEnv,
  getMimoConfig,
} from '../config/env';
import {
  type MimoModelId,
  getDefaultModelFromEnv,
  isMimoModel,
  isMimoTtsModel,
  MIMO_ALL_MODELS,
} from '../constants/models';
import type { AppThemeTokens } from '../theme/colors';
import { darkTheme, lightTheme } from '../theme/colors';

type UiMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  model?: MimoModelId;
};

function nextId() {
  return `m-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function normalizeAssistantMarkdown(content: string): string {
  return content
    .replace(/\$\$([\s\S]*?)\$\$/g, '\n\n`$1`\n\n')
    .replace(/\$([^$\n]+)\$/g, '`$1`');
}

/** 无典型 MD 结构时用纯文本展示，避免「闲聊也像被套了一层 MD」 */
function looksLikeMarkdown(content: string): boolean {
  const s = content.trim();
  if (!s) return false;
  return (
    /^#{1,6}\s/m.test(content) ||
    /(^|\n)\s*[-*+]\s/.test(content) ||
    /(^|\n)\s*\d{1,3}\.\s/.test(content) ||
    /\*\*[^*\n]+\*\*/.test(content) ||
    /(^|\n)>\s/.test(content) ||
    /\[[^\]\n]+\]\([^)]+\)/.test(content) ||
    /```/.test(content) ||
    /(^|\n)\|[^\n]+\|\s*(\n|$)/.test(content) ||
    /^---+$/m.test(content) ||
    /`[^`\n]+`/.test(content) ||
    /\$\$[\s\S]*?\$\$/.test(content) ||
    /\$[^$\s][^$\n]*\$/.test(content)
  );
}

const CHAT_STORAGE_KEY = 'mimo.chat.v1';

type PersistedChatState = {
  selectedModel: MimoModelId;
  messages: UiMessage[];
  /** 显式推理（thinking）开关，持久化 */
  reasoningEnabled?: boolean;
};

type ChatStyles = ReturnType<typeof createStyles>;

function ThemeToggleButton({
  isDark,
  onToggle,
  styles,
  disabled,
}: {
  isDark: boolean;
  onToggle: () => void;
  styles: ChatStyles;
  disabled?: boolean;
}) {
  const pressScale = useRef(new Animated.Value(1)).current;
  const pulseScale = useRef(new Animated.Value(1)).current;
  const combinedScale = useMemo(
    () => Animated.multiply(pressScale, pulseScale),
    [pressScale, pulseScale]
  );
  const skipPulseRef = useRef(true);

  useEffect(() => {
    if (skipPulseRef.current) {
      skipPulseRef.current = false;
      return;
    }
    pulseScale.stopAnimation();
    pulseScale.setValue(1);
    Animated.sequence([
      Animated.spring(pulseScale, {
        toValue: 1.1,
        friction: 6,
        tension: 220,
        useNativeDriver: true,
      }),
      Animated.spring(pulseScale, {
        toValue: 1,
        friction: 7,
        tension: 220,
        useNativeDriver: true,
      }),
    ]).start();
  }, [isDark, pulseScale]);

  const pressIn = useCallback(() => {
    Animated.spring(pressScale, {
      toValue: 0.94,
      friction: 8,
      tension: 340,
      useNativeDriver: true,
    }).start();
  }, [pressScale]);

  const pressOut = useCallback(() => {
    Animated.spring(pressScale, {
      toValue: 1,
      friction: 8,
      tension: 340,
      useNativeDriver: true,
    }).start();
  }, [pressScale]);

  return (
    <Pressable
      onPress={onToggle}
      onPressIn={pressIn}
      onPressOut={pressOut}
      disabled={disabled}
      style={(state) => {
        const hovered = 'hovered' in state ? Boolean((state as { hovered?: boolean }).hovered) : false;
        return [
          styles.themeToggleWrapper,
          Platform.OS === 'web' && hovered && !disabled && styles.themeToggleHover,
          state.pressed && styles.themeTogglePressed,
          disabled && styles.themeToggleDisabled,
        ];
      }}
      accessibilityRole="button"
      accessibilityLabel={isDark ? '切换为浅色模式' : '切换为深色模式'}
    >
      <Animated.View
        style={[styles.themeToggleInner, { transform: [{ scale: combinedScale }] }]}
      >
        <Text style={styles.themeToggleText}>
          {isDark ? '☀️ 浅色' : '🌙 深色'}
        </Text>
      </Animated.View>
    </Pressable>
  );
}

export function ChatScreen() {
  const { height: windowHeight, width: windowWidth } = useWindowDimensions();
  const { tokens, isDark, setLight, setDark } = useAppTheme();
  const styles = useMemo(() => createStyles(tokens), [tokens]);
  const markdownStyles = useMemo(
    () => ({
      body: {
        color: tokens.bubbleTextAssistant,
        fontSize: 15,
        lineHeight: 24,
        minWidth: 0,
      },
      /** 显式上色，避免嵌套在 fence/blockquote 内继承到浅色底上的弱对比 */
      text: {
        color: tokens.bubbleTextAssistant,
      },
      textgroup: {
        color: tokens.bubbleTextAssistant,
      },
      /** 参考常见文档排版：标题块与正文列表分层级、留白 */
      heading1: {
        color: tokens.bubbleTextAssistant,
        fontSize: 22,
        marginTop: 4,
        marginBottom: 12,
      },
      heading2: {
        color: tokens.bubbleTextAssistant,
        fontSize: 20,
        marginTop: 18,
        marginBottom: 10,
      },
      heading3: {
        color: tokens.bubbleTextAssistant,
        fontSize: 17,
        marginTop: 16,
        marginBottom: 8,
      },
      heading4: {
        color: tokens.bubbleTextAssistant,
        fontSize: 16,
        marginTop: 14,
        marginBottom: 8,
      },
      heading5: {
        color: tokens.bubbleTextAssistant,
        fontSize: 15,
        marginTop: 12,
        marginBottom: 6,
      },
      heading6: {
        color: tokens.bubbleTextAssistant,
        fontSize: 14,
        marginTop: 10,
        marginBottom: 6,
      },
      strong: {
        fontWeight: '700' as const,
        color: tokens.bubbleTextAssistant,
      },
      em: {
        fontStyle: 'italic' as const,
        color: tokens.bubbleTextAssistant,
      },
      link: {
        color: tokens.modalLink,
        textDecorationLine: 'underline' as const,
      },
      paragraph: {
        marginTop: 0,
        marginBottom: 12,
      },
      bullet_list: {
        marginBottom: 16,
        marginTop: 4,
        paddingLeft: 2,
      },
      ordered_list: {
        marginBottom: 16,
        marginTop: 4,
        paddingLeft: 2,
      },
      list_item: {
        marginBottom: 10,
        alignItems: 'flex-start' as const,
      },
      /** 无序列表圆点：浅色低调，贴近常见 MD 阅读体验 */
      bullet_list_icon: {
        color: tokens.textMuted,
        marginLeft: 2,
        marginRight: 10,
        marginTop: 2,
        fontSize: 14,
        lineHeight: 22,
        width: 16,
        textAlign: 'center' as const,
      },
      bullet_list_content: {
        flex: 1,
        minWidth: 0,
      },
      ordered_list_icon: {
        color: tokens.textMuted,
        marginLeft: 2,
        marginRight: 8,
        marginTop: 1,
        fontSize: 14,
        lineHeight: 22,
        minWidth: 22,
      },
      ordered_list_content: {
        flex: 1,
        minWidth: 0,
      },
      hr: {
        backgroundColor: tokens.border,
        height: StyleSheet.hairlineWidth,
        marginVertical: 16,
      },
      /**
       * 库默认 blockquote 为浅灰底 #F5F5F5；深色主题下必须覆盖背景与边框，
       * 否则会出现浅底 + 浅色字（可见度极差）。
       */
      blockquote: {
        backgroundColor: tokens.surfaceElevated,
        borderLeftColor: tokens.borderStrong,
        borderLeftWidth: 3,
        paddingLeft: 10,
        paddingVertical: 8,
        paddingRight: 10,
        borderRadius: 8,
        marginVertical: 4,
      },
      code_inline: {
        backgroundColor: tokens.surfaceElevated,
        color: tokens.textPrimary,
        paddingHorizontal: 4,
        borderRadius: 4,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: tokens.border,
      },
      code_block: {
        backgroundColor: tokens.surfaceElevated,
        color: tokens.textPrimary,
        borderRadius: 8,
        padding: 10,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: tokens.border,
      },
      /** 三引号代码块走 fence 规则，不是 code_block；必须单独覆盖默认浅色底 */
      fence: {
        backgroundColor: tokens.surfaceElevated,
        color: tokens.textPrimary,
        borderRadius: 8,
        padding: 10,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: tokens.border,
      },
      table: {
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: tokens.borderStrong,
      },
      thead: {},
      tbody: {},
      tr: {
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderColor: tokens.border,
      },
      th: {
        color: tokens.bubbleTextAssistant,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: tokens.borderStrong,
        padding: 6,
      },
      td: {
        color: tokens.bubbleTextAssistant,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: tokens.borderStrong,
        padding: 6,
      },
    }),
    [tokens]
  );

  const initialModel = useMemo(
    () => getDefaultModelFromEnv(getMimoConfig().model),
    []
  );
  const [selectedModel, setSelectedModel] = useState<MimoModelId>(initialModel);
  const includeReasoningInResponse = useMemo(() => getIncludeReasoningFromEnv(), []);
  const [reasoningEnabled, setReasoningEnabled] = useState(() =>
    getDefaultReasoningEnabledFromEnv()
  );
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [modelSearch, setModelSearch] = useState('');
  const [maxModelTextWidth, setMaxModelTextWidth] = useState(0);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<UiMessage[]>([]);
  /** 助手消息：预览渲染 vs 原始 Markdown 源码 */
  const [assistantMdModeById, setAssistantMdModeById] = useState<
    Record<string, 'preview' | 'markdown'>
  >({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<FlatList<UiMessage>>(null);
  const modelAnchorRef = useRef<View>(null);
  const [pickerAnchor, setPickerAnchor] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);

  // --- TTS 状态（仅当选择 TTS 模型时使用）---
  const [ttsVoice, setTtsVoice] = useState('default_en');
  const [ttsVoiceDataUri, setTtsVoiceDataUri] = useState('');
  const [latestTts, setLatestTts] = useState<{
    base64AudioData: string;
    mimeType: string;
  } | null>(null);
  const [ttsPlaying, setTtsPlaying] = useState(false);
  const [composerHeight, setComposerHeight] = useState(96);
  const ttsSoundRef = useRef<Audio.Sound | null>(null);
  const hasHydratedRef = useRef(false);

  type ThemeRevealSession = { cx: number; cy: number; maxR: number; toDark: boolean };
  const themeToggleWrapRef = useRef<View>(null);
  /** Reveal 圆心与容器对齐：与对话列表同一原生层，避免 Modal 遮挡消息 */
  const themeRevealContainerRef = useRef<View>(null);
  const [themeReveal, setThemeReveal] = useState<ThemeRevealSession | null>(null);
  const themeRevealScale = useRef(new Animated.Value(0)).current;

  const startThemeReveal = useCallback(() => {
    const wrap = themeToggleWrapRef.current;
    const container = themeRevealContainerRef.current;
    const apply = (cx: number, cy: number, lw: number, lh: number) => {
      const maxR =
        Math.ceil(Math.hypot(Math.max(cx, lw - cx), Math.max(cy, lh - cy))) + 16;
      setThemeReveal({ cx, cy, maxR, toDark: !isDark });
    };
    const fallback = () => {
      apply(windowWidth / 2, windowHeight / 2, windowWidth, windowHeight);
    };
    if (!wrap || !container) {
      fallback();
      return;
    }
    wrap.measureInWindow((bx, by, bw, bh) => {
      container.measureInWindow((lx, ly, lw, lh) => {
        apply(bx + bw / 2 - lx, by + bh / 2 - ly, lw, lh);
      });
    });
  }, [isDark, windowWidth, windowHeight]);

  useEffect(() => {
    if (!themeReveal) return;
    themeRevealScale.setValue(0);
    const anim = Animated.timing(themeRevealScale, {
      toValue: 1,
      duration: 480,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start(({ finished }) => {
      if (!finished) return;
      const { toDark } = themeReveal;
      if (toDark) setDark();
      else setLight();
      setThemeReveal(null);
      themeRevealScale.setValue(0);
    });
    return () => anim.stop();
  }, [themeReveal, themeRevealScale, setDark, setLight]);

  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    if (!q) return MIMO_ALL_MODELS;
    return (MIMO_ALL_MODELS as readonly string[]).filter((m) =>
      m.toLowerCase().includes(q)
    ) as readonly MimoModelId[];
  }, [modelSearch]);

  useEffect(() => {
    void (async () => {
      try {
        const raw = await AsyncStorage.getItem(CHAT_STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw) as PersistedChatState;
        if (Array.isArray(parsed?.messages)) {
          const safeMessages = parsed.messages.filter(
            (m): m is UiMessage =>
              typeof m?.id === 'string' &&
              (m?.role === 'user' || m?.role === 'assistant') &&
              typeof m?.content === 'string'
          );
          setMessages(safeMessages);
        }
        if (typeof parsed?.selectedModel === 'string' && isMimoModel(parsed.selectedModel)) {
          setSelectedModel(parsed.selectedModel);
        }
        if (typeof parsed?.reasoningEnabled === 'boolean') {
          setReasoningEnabled(parsed.reasoningEnabled);
        }
      } catch {
        // ignore corrupted persisted state
      } finally {
        hasHydratedRef.current = true;
      }
    })();
  }, []);

  useEffect(() => {
    if (!hasHydratedRef.current) return;
    const payload: PersistedChatState = {
      selectedModel,
      messages,
      reasoningEnabled,
    };
    void AsyncStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(payload));
  }, [messages, selectedModel, reasoningEnabled]);

  const pickerWidth = useMemo(() => {
    const estimated = maxModelTextWidth > 0 ? Math.ceil(maxModelTextWidth + 88) : 220;
    const minWidth = 220;
    const maxWidth = Math.max(minWidth, windowWidth - 20);
    return Math.min(maxWidth, Math.max(minWidth, estimated));
  }, [maxModelTextWidth, windowWidth]);

  const PICKER_MAX_HEIGHT = 360;
  const openModelPicker = useCallback(() => {
    if (loading) return;
    setModelPickerOpen(true);
    setTimeout(() => {
      modelAnchorRef.current?.measureInWindow((x, y, width, height) => {
        setPickerAnchor({ x, y, width, height });
      });
    }, 0);
  }, [loading]);

  const scrollToEnd = useCallback(() => {
    requestAnimationFrame(() => {
      listRef.current?.scrollToEnd({ animated: true });
    });
  }, []);

  const scrollToEndQueued = useRef(false);
  const scheduleScrollToEnd = useCallback(() => {
    if (scrollToEndQueued.current) return;
    scrollToEndQueued.current = true;
    requestAnimationFrame(() => {
      scrollToEndQueued.current = false;
      scrollToEnd();
    });
  }, [scrollToEnd]);

  const handleSend = useCallback(async () => {
    const trimmed = input.trim();
    if (!trimmed || loading) return;

    const userMsg: UiMessage = { id: nextId(), role: 'user', content: trimmed };
    const userMsgId = userMsg.id;
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setError(null);
    setLoading(true);

    try {
      if (isMimoTtsModel(selectedModel)) {
        const replyAudio = await sendTts({
          model: selectedModel,
          text: trimmed,
          voice: ttsVoice,
          voiceDataUri: ttsVoiceDataUri,
        });
        setLatestTts(replyAudio);
        setMessages((prev) => [
          ...(prev.some((m) => m.id === userMsgId) ? prev : [...prev, userMsg]),
          {
            id: nextId(),
            role: 'assistant',
            content: '语音已生成（点击下方“播放语音”）',
            model: selectedModel,
          },
        ]);
      } else {
        const assistantId = nextId();
        const historyForApi: ChatMessage[] = [...messages, userMsg].map((m) => ({
          role: m.role,
          content: m.content,
        }));
        setMessages((prev) => [
          ...(prev.some((m) => m.id === userMsgId) ? prev : [...prev, userMsg]),
          {
            id: assistantId,
            role: 'assistant',
            content: '',
            model: selectedModel,
          },
        ]);
        await sendChatStream(historyForApi, {
          model: selectedModel,
          reasoning: { enabled: reasoningEnabled },
          ...(includeReasoningInResponse !== undefined && {
            include_reasoning: includeReasoningInResponse,
          }),
          onChunk: (_chunk, accumulated) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, content: accumulated } : m
              )
            );
            scheduleScrollToEnd();
          },
        });
      }
    } catch (e) {
      setError(formatMimoError(e));
    } finally {
      setLoading(false);
    }
  }, [
    input,
    loading,
    messages,
    selectedModel,
    reasoningEnabled,
    includeReasoningInResponse,
    ttsVoice,
    ttsVoiceDataUri,
    scheduleScrollToEnd,
    setMessages,
  ]);

  // 释放 TTS 播放资源，避免切换页面后仍在占用媒体通道
  useEffect(() => {
    return () => {
      const sound = ttsSoundRef.current;
      if (sound) {
        // 不阻塞卸载（React 卸载阶段不适合长等待）
        void sound.unloadAsync();
        ttsSoundRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    // 生成了新的语音时，停止/卸载旧的播放
    if (ttsSoundRef.current) {
      void ttsSoundRef.current.unloadAsync();
      ttsSoundRef.current = null;
    }
    setTtsPlaying(false);
  }, [latestTts]);

  useEffect(() => {
    if (!isMimoTtsModel(selectedModel)) {
      setLatestTts(null);
      setTtsPlaying(false);
      if (ttsSoundRef.current) {
        void ttsSoundRef.current.unloadAsync();
        ttsSoundRef.current = null;
      }
    }
  }, [selectedModel]);

  const playLatestTts = useCallback(async () => {
    if (!latestTts || loading) return;
    if (ttsPlaying) return;

    const prevSound = ttsSoundRef.current;
    if (prevSound) {
      await prevSound.unloadAsync();
      ttsSoundRef.current = null;
    }

    setTtsPlaying(true);
    setError(null);

    try {
      let uri: string;
      if (Platform.OS === 'web') {
        uri = `data:${latestTts.mimeType};base64,${latestTts.base64AudioData}`;
      } else {
        const ext = latestTts.mimeType === 'audio/mpeg' ? 'mp3' : 'wav';
        const fsAny = FileSystem as any;
        const dir: string = fsAny.cacheDirectory ?? fsAny.documentDirectory ?? '';
        if (!dir) {
          throw new Error('无法获取 expo-file-system 本地缓存目录，请检查运行环境。');
        }
        const fileUri = `${dir}mimo-tts-${Date.now()}.${ext}`;
        const encoding = fsAny.EncodingType?.Base64 ?? 'base64';
        await FileSystem.writeAsStringAsync(fileUri, latestTts.base64AudioData, { encoding });
        uri = fileUri;
      }

      const { sound } = await Audio.Sound.createAsync(
        { uri },
        { shouldPlay: true },
        (status) => {
          const s = status as any;
          if (!s?.isLoaded) return;
          if (s.didJustFinish) {
            setTtsPlaying(false);
          }
        }
      );

      ttsSoundRef.current = sound;
    } catch (e) {
      setTtsPlaying(false);
      setError(formatMimoError(e));
    }
  }, [latestTts, loading, ttsPlaying]);

  const selectModel = useCallback((id: MimoModelId) => {
    setSelectedModel(id);
    setModelPickerOpen(false);
    setModelSearch('');
  }, []);

  const isTts = isMimoTtsModel(selectedModel);
  const isVoiceCloneModel = selectedModel === 'mimo-v2.5-tts-voiceclone';
  const isVoiceDesignModel = selectedModel === 'mimo-v2.5-tts-voicedesign';
  const sendDisabled =
    loading || !input.trim() || (isVoiceCloneModel && !ttsVoiceDataUri.trim());
  const listContentStyle = useMemo(
    () => [
      styles.listContent,
      Platform.OS === 'web' ? styles.listContentWeb : null,
      {
        // Web：列表容器已用 paddingBottom 让出输入区，这里只保留末尾留白
        paddingBottom: Platform.OS === 'web' ? 28 : composerHeight + 28,
      },
    ],
    [styles.listContent, styles.listContentWeb, composerHeight]
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <View ref={themeRevealContainerRef} style={styles.flex} collapsable={false}>
        {themeReveal ? (
          <View style={styles.themeRevealLayer} pointerEvents="none">
            <Animated.View
              pointerEvents="none"
              style={[
                styles.themeRevealCircle,
                {
                  left: themeReveal.cx - themeReveal.maxR,
                  top: themeReveal.cy - themeReveal.maxR,
                  width: themeReveal.maxR * 2,
                  height: themeReveal.maxR * 2,
                  borderRadius: themeReveal.maxR,
                  backgroundColor: themeReveal.toDark ? darkTheme.bg : lightTheme.bg,
                  transform: [{ scale: themeRevealScale }],
                },
              ]}
            />
          </View>
        ) : null}
        <KeyboardAvoidingView
          style={styles.layerAboveThemeReveal}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
        >
        <View style={styles.topBar}>
          <View ref={modelAnchorRef} style={styles.modelChipWrap}>
            <Pressable
              style={({ pressed }) => [
                styles.modelChip,
                loading && styles.modelChipDisabled,
                pressed && !loading && styles.modelChipPressed,
              ]}
              onPress={openModelPicker}
              disabled={loading}
            >
              <Text style={styles.modelLabel} numberOfLines={1}>
                {selectedModel}
              </Text>
              <Text style={styles.modelChipCaret}>▼</Text>
            </Pressable>
          </View>
          <View ref={themeToggleWrapRef} collapsable={false}>
            <ThemeToggleButton
              isDark={isDark}
              onToggle={startThemeReveal}
              styles={styles}
              disabled={!!themeReveal}
            />
          </View>
        </View>

        <View style={styles.measureLayer} pointerEvents="none">
          {MIMO_ALL_MODELS.map((model) => (
            <Text
              key={`measure-${model}`}
              style={styles.measureText}
              numberOfLines={1}
              onTextLayout={(event) => {
                const width = event.nativeEvent.lines[0]?.width ?? 0;
                if (width > maxModelTextWidth) {
                  setMaxModelTextWidth(width);
                }
              }}
            >
              {model}
            </Text>
          ))}
        </View>

        <Modal
          visible={modelPickerOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setModelPickerOpen(false)}
        >
          <View style={styles.modalRoot}>
            <Pressable
              style={[StyleSheet.absoluteFillObject, styles.modalBackdrop]}
              onPress={() => setModelPickerOpen(false)}
              accessibilityRole="button"
              accessibilityLabel="关闭模型选择"
            />
            <View
              style={[
                styles.modalCardOuter,
                pickerAnchor
                  ? {
                      left: pickerAnchor.x,
                      width: Math.max(pickerAnchor.width, pickerWidth),
                      top:
                        pickerAnchor.y + pickerAnchor.height + 6 + PICKER_MAX_HEIGHT >
                        windowHeight
                          ? pickerAnchor.y - PICKER_MAX_HEIGHT - 6
                          : pickerAnchor.y + pickerAnchor.height + 6,
                    }
                  : null,
              ]}
              pointerEvents="box-none"
            >
              <View style={styles.modalCard}>
                <Text style={styles.modalTitle}>选择模型</Text>
                <View style={styles.modalSearchRow}>
                  <TextInput
                    style={styles.modalSearchInput}
                    value={modelSearch}
                    onChangeText={setModelSearch}
                    placeholder="搜索模型"
                    placeholderTextColor={tokens.modalSearchPlaceholder}
                    editable={!loading}
                    autoCorrect={false}
                    autoCapitalize="none"
                  />
                </View>
                <ScrollView style={styles.modalScroll} keyboardShouldPersistTaps="handled">
                  {filteredModels.length === 0 ? (
                    <Text style={styles.modalEmpty}>没有匹配的模型</Text>
                  ) : (
                    filteredModels.map((id) => (
                      <Pressable
                        key={id}
                        style={({ pressed }) => [
                          styles.modelRow,
                          id === selectedModel && styles.modelRowSelected,
                          pressed && styles.modelRowPressed,
                        ]}
                        onPress={() => selectModel(id)}
                      >
                        <View style={styles.modelRowInner}>
                          <Text
                            style={[
                              styles.modelRowText,
                              id === selectedModel && styles.modelRowTextSelected,
                            ]}
                            numberOfLines={1}
                          >
                            {id}
                          </Text>
                          {id === selectedModel ? (
                            <Text style={styles.modelRowCheck}>✓</Text>
                          ) : null}
                        </View>
                      </Pressable>
                    ))
                  )}
                </ScrollView>
                <Pressable style={styles.modalClose} onPress={() => setModelPickerOpen(false)}>
                  <Text style={styles.modalCloseText}>取消</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Modal>
        {error ? (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        <View
          style={[
            styles.chatViewport,
            Platform.OS === 'web' && styles.chatViewportWeb,
            // Web 输入区为 absolute，需为消息区预留底部高度，避免内容画在输入框下面
            Platform.OS === 'web' && { paddingBottom: composerHeight },
          ]}
        >
          <FlatList
            ref={listRef}
            data={messages}
            keyExtractor={(item) => item.id}
            style={Platform.OS === 'web' ? styles.flatListWeb : undefined}
            contentContainerStyle={listContentStyle}
            onContentSizeChange={scrollToEnd}
            renderItem={({ item }) => (
              <View
                style={[
                  styles.row,
                  item.role === 'user' ? styles.rowUser : styles.rowAssistant,
                ]}
              >
                {item.role === 'user' ? (
                  <View style={styles.userBubbleRow}>
                    <View style={[styles.bubble, styles.bubbleUser]}>
                      <Text style={[styles.bubbleText, styles.bubbleTextUser]}>{item.content}</Text>
                    </View>
                    <Text style={[styles.bubbleLabel, styles.userLabelOutside]}>你</Text>
                  </View>
                ) : (
                  <View
                    style={[
                      styles.bubble,
                      styles.bubbleAssistant,
                      Platform.OS === 'web' && styles.bubbleAssistantWeb,
                    ]}
                  >
                    <View style={styles.assistantToolbar}>
                      <Text
                        style={[styles.bubbleLabel, styles.bubbleLabelAssistant, styles.assistantModelChip]}
                        numberOfLines={1}
                      >
                        {item.model ?? 'MiMo'}
                      </Text>
                      <View style={styles.mdModeToggle}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="预览渲染"
                          style={({ pressed }) => [
                            styles.mdModeSegment,
                            styles.mdModeSegmentLeft,
                            (assistantMdModeById[item.id] ?? 'preview') === 'preview' &&
                              styles.mdModeSegmentActive,
                            pressed && styles.mdModeSegmentPressed,
                          ]}
                          onPress={() =>
                            setAssistantMdModeById((p) => ({ ...p, [item.id]: 'preview' }))
                          }
                        >
                          <Text
                            style={[
                              styles.mdModeSegmentText,
                              (assistantMdModeById[item.id] ?? 'preview') === 'preview' &&
                                styles.mdModeSegmentTextActive,
                            ]}
                          >
                            预览
                          </Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Markdown 源码"
                          style={({ pressed }) => [
                            styles.mdModeSegment,
                            styles.mdModeSegmentRight,
                            (assistantMdModeById[item.id] ?? 'preview') === 'markdown' &&
                              styles.mdModeSegmentActive,
                            pressed && styles.mdModeSegmentPressed,
                          ]}
                          onPress={() =>
                            setAssistantMdModeById((p) => ({ ...p, [item.id]: 'markdown' }))
                          }
                        >
                          <Text
                            style={[
                              styles.mdModeSegmentText,
                              (assistantMdModeById[item.id] ?? 'preview') === 'markdown' &&
                                styles.mdModeSegmentTextActive,
                            ]}
                          >
                            Markdown
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                    {(assistantMdModeById[item.id] ?? 'preview') === 'preview' ? (
                      looksLikeMarkdown(item.content) ? (
                        <Markdown style={markdownStyles}>
                          {normalizeAssistantMarkdown(item.content)}
                        </Markdown>
                      ) : (
                        <Text
                          selectable
                          style={[
                            styles.assistantPlainBody,
                            ...(Platform.OS === 'web'
                              ? ([{ whiteSpace: 'pre-wrap' }] as any[])
                              : []),
                          ]}
                        >
                          {item.content}
                        </Text>
                      )
                    ) : (
                      <View style={styles.mdSourceWrap}>
                        <Text
                          selectable
                          style={styles.mdSourceText}
                        >
                          {item.content}
                        </Text>
                      </View>
                    )}
                  </View>
                )}
              </View>
            )}
            ListEmptyComponent={<View style={styles.emptyStateSpacer} />}
          />
        </View>

        {latestTts ? (
          <View style={styles.ttsPlayerBar}>
            <Pressable
              style={({ pressed }) => [
                styles.ttsPlayerBtn,
                (loading || ttsPlaying) && styles.ttsPlayerBtnDisabled,
                pressed && !loading && !ttsPlaying && styles.ttsPlayerBtnPressed,
              ]}
              onPress={playLatestTts}
              disabled={loading || ttsPlaying}
            >
              <Text style={styles.ttsPlayerBtnText}>
                {ttsPlaying ? '播放中…' : '播放语音'}
              </Text>
            </Pressable>
          </View>
        ) : null}

        <View
          style={styles.composerWrap}
          onLayout={(event) => {
            const next = Math.ceil(event.nativeEvent.layout.height);
            if (Math.abs(next - composerHeight) > 2) {
              setComposerHeight(next);
            }
          }}
        >
        <View style={[styles.composer, Platform.OS === 'web' && styles.composerWeb]}>
          <View style={styles.composerBody}>
            <View style={styles.inputContainer}>
              <TextInput
                style={styles.input}
                placeholder={isTts ? '输入要朗读的文本…' : '输入消息…'}
                placeholderTextColor={tokens.inputPlaceholder}
                value={input}
                onChangeText={setInput}
                onKeyPress={(event) => {
                  if (Platform.OS !== 'web') return;
                  const native = event.nativeEvent as { key?: string; shiftKey?: boolean };
                  if (native.key === 'Enter' && !native.shiftKey) {
                    event.preventDefault?.();
                    void handleSend();
                  }
                }}
                editable={!loading}
                multiline
                blurOnSubmit={false}
                onSubmitEditing={handleSend}
                returnKeyType="send"
              />
            </View>
            <Pressable
              style={({ pressed }) => [
                styles.sendBtn,
                sendDisabled && styles.sendBtnDisabled,
                pressed && styles.sendBtnPressed,
              ]}
              onPress={handleSend}
              disabled={sendDisabled}
            >
              {loading ? (
                <ActivityIndicator color={tokens.textOnPrimary} />
              ) : (
                <Text style={styles.sendBtnText}>{isTts ? '♪' : '➤'}</Text>
              )}
            </Pressable>
          </View>

          {!isTts ? (
            <View style={styles.composerThinkingRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  reasoningEnabled ? '关闭深度思考' : '开启深度思考'
                }
                style={({ pressed }) => [
                  styles.reasoningChip,
                  reasoningEnabled ? styles.reasoningChipOn : styles.reasoningChipOff,
                  loading && styles.modelChipDisabled,
                  pressed && !loading && styles.modelChipPressed,
                ]}
                onPress={() => setReasoningEnabled((v) => !v)}
                disabled={loading}
              >
                <Text
                  style={[
                    styles.reasoningChipText,
                    reasoningEnabled ? styles.reasoningChipTextOn : styles.reasoningChipTextOff,
                  ]}
                  numberOfLines={1}
                >
                  深度思考 {reasoningEnabled ? '开' : '关'}
                </Text>
              </Pressable>
            </View>
          ) : null}

          {isTts ? (
            <View style={styles.ttsOptions}>
              {isVoiceCloneModel ? (
                <TextInput
                  style={styles.ttsVoiceInput}
                  placeholder="voice data uri（例如 data:audio/mpeg;base64,xxxx）"
                  placeholderTextColor={tokens.inputPlaceholder}
                  value={ttsVoiceDataUri}
                  onChangeText={setTtsVoiceDataUri}
                  editable={!loading}
                  autoCorrect={false}
                  autoCapitalize="none"
                  multiline
                />
              ) : isVoiceDesignModel ? (
                <Text style={styles.ttsInfoText}>voicedesign 使用固定 voice（Default），无需额外填写。</Text>
              ) : (
                <TextInput
                  style={styles.ttsVoiceInput}
                  placeholder="voice（例如 default_en / mimo_default）"
                  placeholderTextColor={tokens.inputPlaceholder}
                  value={ttsVoice}
                  onChangeText={setTtsVoice}
                  editable={!loading}
                  autoCorrect={false}
                  autoCapitalize="none"
                />
              )}
            </View>
          ) : null}
        </View>
        </View>
      </KeyboardAvoidingView>
      </View>
    </SafeAreaView>
  );
}

function createStyles(t: AppThemeTokens) {
  return StyleSheet.create({
    safe: {
      flex: 1,
      backgroundColor: t.bg,
    },
    flex: {
      flex: 1,
    },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 18,
      paddingVertical: 12,
      backgroundColor: t.bg,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: t.border,
    },
    modelChipWrap: {
      flexShrink: 1,
      minWidth: 0,
      maxWidth: '78%',
    },
    themeToggleWrapper: {
      borderRadius: 4,
      borderWidth: 1,
      borderColor: t.border,
      backgroundColor: t.surface,
      overflow: 'hidden',
    },
    themeToggleHover: {
      borderColor: t.primary,
      backgroundColor: t.isDark ? 'rgba(64, 158, 255, 0.14)' : '#ecf5ff',
      shadowColor: '#409eff',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: t.isDark ? 0.25 : 0.18,
      shadowRadius: 8,
      elevation: 3,
    },
    themeTogglePressed: {
      opacity: 0.88,
    },
    themeToggleDisabled: {
      opacity: 0.55,
    },
    /** 置于对话下层，扩散时仅替换可视缝隙中的底色，不遮挡气泡与文字 */
    themeRevealLayer: {
      ...StyleSheet.absoluteFillObject,
      zIndex: 0,
      elevation: 0,
    },
    layerAboveThemeReveal: {
      flex: 1,
      zIndex: 1,
      elevation: 2,
      backgroundColor: 'transparent',
    },
    themeRevealCircle: {
      position: 'absolute',
    },
    themeToggleInner: {
      paddingHorizontal: 14,
      paddingVertical: 7,
      alignItems: 'center',
      justifyContent: 'center',
    },
    themeToggleText: {
      fontSize: 13,
      fontWeight: '500',
      color: t.textSecondary,
    },
    measureLayer: {
      position: 'absolute',
      left: -9999,
      top: -9999,
      opacity: 0,
    },
    measureText: {
      fontSize: 15,
      fontWeight: '400',
    },
    modelChip: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: t.chipBorder,
      backgroundColor: t.surface,
      minWidth: 210,
      maxWidth: 420,
      alignSelf: 'flex-start',
    },
    reasoningChip: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 999,
      borderWidth: 1,
      flexShrink: 0,
    },
    reasoningChipOn: {
      borderColor: t.primary,
      backgroundColor: t.isDark ? 'rgba(64, 158, 255, 0.14)' : '#ecf5ff',
    },
    reasoningChipOff: {
      borderColor: t.chipBorder,
      backgroundColor: t.surface,
    },
    reasoningChipText: {
      fontSize: 12,
      fontWeight: '500',
    },
    reasoningChipTextOn: {
      color: t.primary,
    },
    reasoningChipTextOff: {
      color: t.textSecondary,
    },
    modelChipDisabled: {
      opacity: 0.55,
    },
    modelChipPressed: {
      opacity: 0.85,
    },
    modelLabel: {
      fontSize: 13,
      color: t.chipText,
      marginRight: 8,
      maxWidth: 360,
    },
    modelChipCaret: {
      fontSize: 10,
      color: t.chipCaret,
    },
    modalRoot: {
      ...StyleSheet.absoluteFillObject,
    },
    modalBackdrop: {
      backgroundColor: t.modalBackdrop,
    },
    modalCardOuter: {
      position: 'absolute',
    },
    modalCard: {
      maxHeight: 360,
      backgroundColor: t.modalBg,
      borderRadius: 16,
      overflow: 'hidden',
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: t.modalBorder,
    },
    modalTitle: {
      fontSize: 17,
      fontWeight: '700',
      paddingHorizontal: 16,
      paddingVertical: 14,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: t.modalBorder,
      color: t.modalTitle,
    },
    modalSearchRow: {
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: t.modalBorder,
    },
    modalSearchInput: {
      backgroundColor: t.modalSearchBg,
      borderWidth: 1,
      borderColor: t.modalSearchBorder,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 10,
      color: t.modalSearchText,
      fontSize: 14,
    },
    modalScroll: {
      maxHeight: 300,
    },
    modelRow: {
      paddingHorizontal: 16,
      paddingVertical: 14,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: t.modalRowBorder,
      backgroundColor: 'transparent',
    },
    modelRowSelected: {
      backgroundColor: t.modalRowSelectedBg,
    },
    modelRowPressed: {
      opacity: 0.92,
    },
    modelRowText: {
      fontSize: 15,
      color: t.modalRowText,
    },
    modelRowTextSelected: {
      fontWeight: '600',
      color: t.modalRowTextSelected,
    },
    modelRowInner: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
    },
    modelRowCheck: {
      color: t.checkmark,
      fontSize: 16,
      fontWeight: '700',
    },
    modalClose: {
      paddingVertical: 14,
      alignItems: 'center',
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: t.modalBorder,
      backgroundColor: t.modalBg,
    },
    modalCloseText: {
      fontSize: 16,
      color: t.modalLink,
      fontWeight: '600',
    },
    modalEmpty: {
      paddingHorizontal: 16,
      paddingVertical: 18,
      color: t.modalEmpty,
      fontSize: 14,
    },
    errorBanner: {
      backgroundColor: t.errorBannerBg,
      marginHorizontal: 20,
      marginTop: 8,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 8,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: t.errorBannerBorder,
    },
    errorText: {
      color: t.errorText,
      fontSize: 13,
    },
    chatViewport: {
      flex: 1,
      alignItems: 'center',
      paddingHorizontal: 12,
    },
    /** Web：列表占满视口宽度，滚动条在浏览器最右侧；内容由 listContentWeb 限制宽度并居中 */
    chatViewportWeb: {
      alignSelf: 'stretch',
      alignItems: 'stretch',
      width: '100%',
      paddingHorizontal: 0,
    },
    flatListWeb: {
      flex: 1,
      width: '100%',
      minHeight: 0,
    },
    listContent: {
      width: '100%',
      maxWidth: 840,
      paddingHorizontal: 8,
      paddingTop: 18,
      paddingBottom: 120,
      flexGrow: 1,
    },
    listContentWeb: {
      maxWidth: 1200,
      width: '100%',
      alignSelf: 'center',
      paddingHorizontal: 24,
    },
    emptyStateSpacer: {
      height: 24,
    },
    hint: {
      color: t.textMuted,
      fontSize: 14,
      lineHeight: 20,
      textAlign: 'center',
      marginTop: 32,
    },
    row: {
      width: '100%',
      minWidth: 0,
      marginBottom: 10,
    },
    rowUser: {
      alignItems: 'flex-end',
    },
    rowAssistant: {
      alignItems: 'flex-start',
    },
    /** 用户气泡与外侧「你」字同一行，标签在框外右侧 */
    userBubbleRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      maxWidth: '100%',
      alignSelf: 'flex-end',
    },
    userLabelOutside: {
      marginLeft: 8,
      marginTop: 1,
      flexShrink: 0,
      fontSize: 14,
      lineHeight: 20,
      /** 在气泡外的页面底色上展示，勿用 labelOnUserBubble（为气泡内浅色字设计） */
      color: t.textSecondary,
    },
    bubble: {
      maxWidth: '92%',
      minWidth: 0,
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 14,
    },
    bubbleUser: {
      backgroundColor: t.userBubbleBg,
      borderWidth: 1,
      borderColor: t.primary,
      alignSelf: 'flex-end',
    },
    bubbleAssistant: {
      backgroundColor: 'transparent',
      borderWidth: 0,
      borderColor: 'transparent',
      alignSelf: 'flex-start',
      maxWidth: '86%',
      overflow: 'hidden',
    },
    bubbleAssistantWeb: {
      maxWidth: '96%',
    },
    bubbleLabel: {
      fontSize: 11,
      fontWeight: '600',
      marginBottom: 4,
    },
    bubbleLabelAssistant: {
      color: t.labelAssistant,
      backgroundColor: t.surfaceElevated,
      alignSelf: 'flex-start',
      paddingHorizontal: 8,
      paddingVertical: 2,
      borderRadius: 999,
      marginBottom: 8,
    },
    assistantToolbar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      gap: 8,
      marginBottom: 8,
      width: '100%',
      minWidth: 0,
    },
    assistantModelChip: {
      marginBottom: 0,
      flexShrink: 1,
      maxWidth: '100%',
    },
    mdModeToggle: {
      flexDirection: 'row',
      alignItems: 'center',
      borderRadius: 8,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: t.border,
      overflow: 'hidden',
      flexShrink: 0,
    },
    mdModeSegment: {
      paddingVertical: 5,
      paddingHorizontal: 11,
      backgroundColor: t.surfaceElevated,
    },
    mdModeSegmentLeft: {
      borderRightWidth: StyleSheet.hairlineWidth,
      borderRightColor: t.border,
    },
    mdModeSegmentRight: {},
    mdModeSegmentActive: {
      backgroundColor: t.isDark ? 'rgba(64, 158, 255, 0.18)' : '#ecf5ff',
    },
    mdModeSegmentPressed: {
      opacity: 0.92,
    },
    mdModeSegmentText: {
      fontSize: 12,
      fontWeight: '500',
      color: t.textMuted,
    },
    mdModeSegmentTextActive: {
      color: t.primary,
      fontWeight: '600',
    },
    mdSourceWrap: {
      marginTop: 0,
      padding: 12,
      borderRadius: 10,
      backgroundColor: t.surfaceElevated,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: t.border,
      width: '100%',
      minWidth: 0,
    },
    mdSourceText: {
      fontSize: 13,
      lineHeight: 20,
      color: t.textPrimary,
      ...Platform.select({
        web: {
          fontFamily:
            'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
        },
        default: {
          fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
        },
      }),
    },
    bubbleText: {
      fontSize: 15,
      lineHeight: 20,
      minWidth: 0,
    },
    bubbleTextUser: {
      color: t.bubbleTextUser,
    },
    bubbleTextAssistant: {
      color: t.bubbleTextAssistant,
    },
    /** 预览模式下未识别为 MD 时的正文（与 MD body 字号行高对齐） */
    assistantPlainBody: {
      fontSize: 15,
      lineHeight: 24,
      color: t.bubbleTextAssistant,
      minWidth: 0,
    },
    composerWeb: {
      maxWidth: 1200,
    },
    composer: {
      width: '100%',
      maxWidth: 860,
      paddingHorizontal: 10,
      paddingVertical: 10,
      borderRadius: 14,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: t.border,
      backgroundColor: t.surface,
      shadowColor: '#000',
      shadowOpacity: t.isDark ? 0 : 0.08,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 6 },
      elevation: 4,
    },
    composerWrap: {
      position: Platform.OS === 'web' ? 'absolute' : 'relative',
      left: 0,
      right: 0,
      bottom: 0,
      alignItems: 'center',
      paddingHorizontal: 16,
      paddingBottom: Platform.OS === 'web' ? 14 : 10,
      backgroundColor: Platform.OS === 'web' ? 'transparent' : t.composerBg,
    },
    composerBody: {
      flexDirection: 'row',
      alignItems: 'flex-end',
    },
    composerThinkingRow: {
      marginTop: 8,
      flexDirection: 'row',
      alignItems: 'center',
    },
    inputContainer: {
      flex: 1,
      borderWidth: 0,
      borderRadius: 10,
      paddingHorizontal: 4,
      paddingVertical: 2,
      marginRight: 8,
      backgroundColor: 'transparent',
    },
    input: {
      flex: 1,
      minHeight: 32,
      maxHeight: 140,
      paddingHorizontal: 8,
      paddingVertical: 8,
      fontSize: 15,
      color: t.textPrimary,
    },
    sendBtn: {
      width: 40,
      height: 40,
      borderRadius: 999,
      backgroundColor: t.primary,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 0,
    },
    sendBtnDisabled: {
      backgroundColor: t.primaryDisabled,
    },
    sendBtnPressed: {
      opacity: 0.88,
    },
    sendBtnText: {
      color: t.textOnPrimary,
      fontSize: 18,
      fontWeight: '600',
    },

    ttsPlayerBar: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: t.border,
      backgroundColor: t.surface,
    },
    ttsPlayerBtn: {
      height: 40,
      borderRadius: 10,
      backgroundColor: t.primary,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 12,
    },
    ttsPlayerBtnDisabled: {
      backgroundColor: t.primaryDisabled,
    },
    ttsPlayerBtnPressed: {
      opacity: 0.88,
    },
    ttsPlayerBtnText: {
      color: t.textOnPrimary,
      fontSize: 15,
      fontWeight: '600',
    },
    ttsOptions: {
      marginTop: 8,
      paddingHorizontal: 8,
      paddingBottom: 6,
    },
    ttsVoiceInput: {
      borderWidth: 1,
      borderColor: t.borderStrong,
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 8,
      backgroundColor: t.inputBg,
      color: t.textPrimary,
      minHeight: 36,
      maxHeight: 110,
      fontSize: 14,
      marginRight: 0,
    },
    ttsInfoText: {
      color: t.textMuted,
      fontSize: 13,
      paddingHorizontal: 6,
      paddingVertical: 8,
    },
  });
}

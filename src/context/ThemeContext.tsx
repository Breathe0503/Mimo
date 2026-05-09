import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { Appearance, Platform } from 'react-native';

import { darkTheme, lightTheme, type AppThemeTokens } from '../theme/colors';

const STORAGE_KEY = 'mimo.theme';

type ThemeMode = 'light' | 'dark';

type ThemeContextValue = {
  isDark: boolean;
  tokens: AppThemeTokens;
  mode: ThemeMode;
  toggleColorScheme: () => void;
  setLight: () => void;
  setDark: () => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

function resolveInitialMode(system: ThemeMode | null | undefined): ThemeMode {
  return system === 'dark' ? 'dark' : 'light';
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(() =>
    resolveInitialMode(Appearance.getColorScheme())
  );

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY).then((stored) => {
      if (stored === 'dark' || stored === 'light') {
        setModeState(stored);
      }
    });
  }, []);

  /** Web：与 Element Plus 一致为根节点挂 `dark`，并设置 color-scheme，滚动条/表单更协调 */
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const root = document.documentElement;
    if (mode === 'dark') {
      root.classList.add('dark');
      root.style.colorScheme = 'dark';
    } else {
      root.classList.remove('dark');
      root.style.colorScheme = 'light';
    }
  }, [mode]);

  const persistMode = useCallback((next: ThemeMode) => {
    setModeState(next);
    void AsyncStorage.setItem(STORAGE_KEY, next);
  }, []);

  const toggleColorScheme = useCallback(() => {
    persistMode(mode === 'dark' ? 'light' : 'dark');
  }, [mode, persistMode]);

  const setLight = useCallback(() => persistMode('light'), [persistMode]);
  const setDark = useCallback(() => persistMode('dark'), [persistMode]);

  const tokens = mode === 'dark' ? darkTheme : lightTheme;

  const value = useMemo(
    () => ({
      isDark: mode === 'dark',
      tokens,
      mode,
      toggleColorScheme,
      setLight,
      setDark,
    }),
    [tokens, mode, toggleColorScheme, setLight, setDark]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useAppTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useAppTheme must be used inside ThemeProvider');
  return ctx;
}

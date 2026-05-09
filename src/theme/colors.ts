/**
 * 浅色 / 深色主题色板参考 Element Plus 设计变量
 * @see https://element-plus.org/zh-CN/
 * （主色 --el-color-primary、背景与文字 --el-bg-color* / --el-text-color* 等）
 */
export type AppThemeTokens = {
  isDark: boolean;
  bg: string;
  surface: string;
  surfaceElevated: string;
  border: string;
  borderStrong: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  textOnPrimary: string;
  primary: string;
  primaryDisabled: string;
  userBubbleBg: string;
  assistantBubbleBg: string;
  assistantBubbleBorder: string;
  labelOnUserBubble: string;
  labelAssistant: string;
  bubbleTextUser: string;
  bubbleTextAssistant: string;
  composerBg: string;
  inputBg: string;
  inputPlaceholder: string;
  chipBg: string;
  chipBorder: string;
  chipText: string;
  chipCaret: string;
  modalBackdrop: string;
  modalBg: string;
  modalBorder: string;
  modalTitle: string;
  modalSearchBg: string;
  modalSearchBorder: string;
  modalSearchText: string;
  modalSearchPlaceholder: string;
  modalRowBorder: string;
  modalRowSelectedBg: string;
  modalRowText: string;
  modalRowTextSelected: string;
  modalLink: string;
  modalEmpty: string;
  errorBannerBg: string;
  errorBannerBorder: string;
  errorText: string;
  checkmark: string;
};

/** Element Plus 默认主色 */
const EL_PRIMARY = '#409eff';
const EL_PRIMARY_DISABLED_LIGHT = '#a0cfff';
const EL_PRIMARY_DISABLED_DARK = '#2b6cb0';

export const lightTheme: AppThemeTokens = {
  isDark: false,
  // --el-bg-color-page / --el-bg-color
  bg: '#f2f3f5',
  surface: '#ffffff',
  surfaceElevated: '#f5f7fa',
  border: '#dcdfe6',
  borderStrong: '#c0c4cc',
  textPrimary: '#303133',
  textSecondary: '#606266',
  textMuted: '#909399',
  textOnPrimary: '#ffffff',
  primary: EL_PRIMARY,
  primaryDisabled: EL_PRIMARY_DISABLED_LIGHT,
  userBubbleBg: EL_PRIMARY,
  assistantBubbleBg: '#ffffff',
  assistantBubbleBorder: '#ebeef5',
  labelOnUserBubble: 'rgba(255,255,255,0.95)',
  labelAssistant: '#909399',
  bubbleTextUser: '#ffffff',
  bubbleTextAssistant: '#303133',
  composerBg: '#ffffff',
  inputBg: '#ffffff',
  inputPlaceholder: '#a8abb2',
  chipBg: '#f5f7fa',
  chipBorder: '#dcdfe6',
  chipText: '#303133',
  chipCaret: '#909399',
  modalBackdrop: 'rgba(0,0,0,0.45)',
  modalBg: '#ffffff',
  modalBorder: '#dcdfe6',
  modalTitle: '#303133',
  modalSearchBg: '#f5f7fa',
  modalSearchBorder: '#dcdfe6',
  modalSearchText: '#303133',
  modalSearchPlaceholder: '#a8abb2',
  modalRowBorder: '#ebeef5',
  modalRowSelectedBg: '#ecf5ff',
  modalRowText: '#303133',
  modalRowTextSelected: EL_PRIMARY,
  modalLink: EL_PRIMARY,
  modalEmpty: '#909399',
  errorBannerBg: '#fef0f0',
  errorBannerBorder: '#fde2e2',
  errorText: '#f56c6c',
  checkmark: '#67c23a',
};

export const darkTheme: AppThemeTokens = {
  isDark: true,
  bg: '#0a0a0a',
  surface: '#141414',
  surfaceElevated: '#1d1e1f',
  border: '#4c4d4f',
  borderStrong: '#636466',
  textPrimary: '#e5eaf3',
  textSecondary: '#cfd3dc',
  textMuted: '#a3a6ad',
  textOnPrimary: '#ffffff',
  primary: EL_PRIMARY,
  primaryDisabled: EL_PRIMARY_DISABLED_DARK,
  userBubbleBg: EL_PRIMARY,
  assistantBubbleBg: '#141414',
  assistantBubbleBorder: '#4c4d4f',
  labelOnUserBubble: 'rgba(255,255,255,0.95)',
  labelAssistant: '#a3a6ad',
  bubbleTextUser: '#ffffff',
  bubbleTextAssistant: '#e5eaf3',
  composerBg: '#141414',
  inputBg: '#1d1e1f',
  inputPlaceholder: '#8d9095',
  chipBg: '#1d1e1f',
  chipBorder: '#4c4d4f',
  chipText: '#e5eaf3',
  chipCaret: '#a3a6ad',
  modalBackdrop: 'rgba(0,0,0,0.65)',
  modalBg: '#141414',
  modalBorder: '#4c4d4f',
  modalTitle: '#e5eaf3',
  modalSearchBg: '#1d1e1f',
  modalSearchBorder: '#4c4d4f',
  modalSearchText: '#e5eaf3',
  modalSearchPlaceholder: '#8d9095',
  modalRowBorder: '#363637',
  modalRowSelectedBg: 'rgba(64, 158, 255, 0.18)',
  modalRowText: '#e5eaf3',
  modalRowTextSelected: '#79bbff',
  modalLink: '#79bbff',
  modalEmpty: '#a3a6ad',
  errorBannerBg: '#2b1a1a',
  errorBannerBorder: '#5c2a2a',
  errorText: '#f89898',
  checkmark: '#95d475',
};

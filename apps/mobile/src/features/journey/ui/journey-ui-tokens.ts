import { lightTheme } from "../../../core/design/theme";

const { color } = lightTheme;

export const journeyColors = {
  background: color.background,
  text: color.text,
  mutedText: color.textSecondary,
  border: color.interactiveBorder,
  actionBackground: color.primary,
  actionText: color.onPrimary,
  selectedBackground: color.surfaceAccent,
  selectedText: color.primary,
  disabledBackground: color.disabledFill,
  disabledText: color.disabledText,
  noticeBackground: color.surfaceMuted,
  noticeText: color.text,
  successBackground: color.surfaceAccent,
  successText: color.success,
  errorBackground: color.dangerSurface,
  errorText: color.onDanger,
} as const;

export const journeySpacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32
} as const;

export const journeyRadii = {
  sm: 8,
  md: 12,
  pill: 999
} as const;

export const journeySizes = {
  minimumTouchTarget: 44
} as const;

export const journeyUiTokens = {
  colors: journeyColors,
  spacing: journeySpacing,
  radii: journeyRadii,
  sizes: journeySizes
} as const;

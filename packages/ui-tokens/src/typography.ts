export const typography = {
  fontFamily: {
    sans: '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    mono: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  },
  fontSize: {
    xs: 12,
    sm: 14,
    base: 16,
    lg: 18,
    xl: 20,
    '2xl': 24,
    '3xl': 32,
  },
  lineHeight: {
    tight: 1.22,
    normal: 1.5,
    relaxed: 1.65,
  },
  tabularVariant: 'tabular-nums' as const,
} as const;

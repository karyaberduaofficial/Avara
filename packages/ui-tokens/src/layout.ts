export const layout = {
  spacing: {
    xs: 4,
    sm: 8,
    md: 12,
    lg: 16,
    xl: 24,
    '2xl': 32,
  },
  radius: {
    sm: 8,
    md: 12,
    lg: 16,
    xl: 22,
    full: 9999,
  },
  borderWidth: {
    hairline: 1,
  },
  shadow: {
    card: '0 1px 2px rgba(15, 30, 54, 0.04), 0 4px 16px rgba(15, 30, 54, 0.03)',
    elevated: '0 10px 30px rgba(15, 30, 54, 0.08), 0 2px 8px rgba(15, 30, 54, 0.04)',
  },
  touchTargetMinPx: 48,
  breakpoints: {
    mobile: 375,
    tablet: 768,
    laptop: 1024,
    desktop: 1440,
    wide: 1920,
  },
} as const;

/**
 * Computes concentric inner border radius (`R_in = max(4, R_out - padding)`).
 */
export function getConcentricInnerRadius(outerRadius: number, padding: number): number {
  return Math.max(4, outerRadius - padding);
}

/**
 * AVARA Smart Building Ecosystem — Modern Luxury Smart Living Color Palette
 * Warm Ivory + Deep Navy + Muted Champagne Gold + Sage Emerald + Muted Coral
 */
export const colors = {
  brand: {
    navy950: '#091325',
    navy900: '#0F1E36', // Primary brand anchor (Deep Navy)
    navy800: '#182D4F',
    navy700: '#26416B',
    gold600: '#9A7839', // Accessible Muted Gold on light ivory surfaces
    gold500: '#C5A46D', // Champagne accent on dark surfaces & trims
    gold200: '#E7D8BC',
    gold100: '#F7F1E4',
  },
  neutral: {
    canvas: '#FAF8F4',        // Warm Ivory primary canvas
    surface: '#FFFFFF',       // Elevated crisp card / table surface
    surfaceSubtle: '#F3EFE8', // Soft Warm Beige / Stone secondary surface
    border: '#E6E0D6',        // 1px refined warm hairline border
    borderStrong: '#D5CCC0',
    textPrimary: '#141C2B',   // Deep Charcoal ink
    textSecondary: '#4A5568',
    textMuted: '#6C7687',
  },
  semantic: {
    successBg: '#ECFDF3',
    successBorder: '#ABEFC6',
    successText: '#0E7454',   // Sage Emerald
    warningBg: '#FFF9EB',
    warningBorder: '#FDE09B',
    warningText: '#A84E08',
    dangerBg: '#FEF3F2',
    dangerBorder: '#FBCAC5',
    dangerText: '#B93228',    // Muted Coral / Crimson
    infoBg: '#EFF5FC',
    infoBorder: '#C2D9F5',
    infoText: '#1D4E89',
    neutralBg: '#F3F1ED',
    neutralBorder: '#DDD7CC',
    neutralText: '#3E4652',
  },
} as const;

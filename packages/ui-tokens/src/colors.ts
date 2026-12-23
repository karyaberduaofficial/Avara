/**
 * AVARA Smart Building Ecosystem — Brand & Semantic Color Palette
 * Mode A Operational Precision (Web) + Premium Minimalist Residential (Mobile)
 */
export const colors = {
  brand: {
    navy950: '#081121',
    navy900: '#0F1E36', // Primary brand identity (Deep Navy)
    navy800: '#182D4F',
    navy700: '#244170',
    gold600: '#9A7839', // Accessible Muted Gold on light surface
    gold500: '#B89552', // Subtle accent (used sparingly)
    gold100: '#F6F0E4',
  },
  neutral: {
    canvas: '#FAFAF9',      // Warm White primary canvas
    surface: '#FFFFFF',     // Elevated card / table surface
    surfaceSubtle: '#F5F5F4', // Stone secondary surface
    border: '#E7E5E4',      // 1px hairline border
    borderStrong: '#D6D3D1',
    textPrimary: '#111827',
    textSecondary: '#4B5563',
    textMuted: '#6B7280',
  },
  semantic: {
    successBg: '#ECFDF3',
    successBorder: '#ABEFC6',
    successText: '#067647',
    warningBg: '#FFFAEB',
    warningBorder: '#FEDF89',
    warningText: '#B54708',
    dangerBg: '#FEF3F2',
    dangerBorder: '#FECDCA',
    dangerText: '#B42318',
    infoBg: '#EFF6FF',
    infoBorder: '#BFDBFE',
    infoText: '#1D4ED8',
    neutralBg: '#F3F4F6',
    neutralBorder: '#D1D5DB',
    neutralText: '#374151',
  },
} as const;

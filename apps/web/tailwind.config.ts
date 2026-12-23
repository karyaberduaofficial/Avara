import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        avara: {
          navy: '#0F1E36',
          'navy-hover': '#182D4F',
          gold: '#9A7839',
          'gold-bg': '#F6F0E4',
          canvas: '#FAFAF9',
          subtle: '#F5F5F4',
          border: '#E7E5E4',
        },
      },
      fontFamily: {
        sans: ['var(--font-inter)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-jetbrains)', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
};

export default config;

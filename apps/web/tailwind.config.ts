import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        avara: {
          navy: '#0F1E36',
          'navy-deep': '#091325',
          'navy-hover': '#182D4F',
          'navy-soft': '#26416B',
          gold: '#9A7839',
          'gold-accent': '#C5A46D',
          'gold-border': '#E7D8BC',
          'gold-bg': '#F7F1E4',
          canvas: '#FAF8F4',
          subtle: '#F3EFE8',
          border: '#E6E0D6',
          'border-strong': '#D5CCC0',
          ink: '#141C2B',
          muted: '#6C7687',
          sage: '#0E7454',
          coral: '#B93228',
        },
      },
      fontFamily: {
        sans: ['var(--font-jakarta)', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['var(--font-jetbrains)', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(15, 30, 54, 0.04), 0 4px 16px rgba(15, 30, 54, 0.03)',
        elevated: '0 10px 30px rgba(15, 30, 54, 0.08), 0 2px 8px rgba(15, 30, 54, 0.04)',
        drawer: '-8px 0 32px rgba(9, 19, 37, 0.14)',
      },
      borderRadius: {
        card: '16px',
        inner: '10px',
      },
    },
  },
  plugins: [],
};

export default config;

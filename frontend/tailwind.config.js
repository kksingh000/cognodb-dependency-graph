/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          DEFAULT: '#0A0F2C',
          900: '#0A0F2C',
          800: '#101735',
          700: '#16204A',
          600: '#1E2A5E',
        },
        gold: {
          DEFAULT: '#C9A84C',
          light: '#E3C978',
          dim: 'rgba(201,168,76,0.16)',
        },
        ink: {
          DEFAULT: '#F5F7FF',
          secondary: '#A8B2D6',
          muted: '#7C87B0',
        },
        // Status palette — reserved for severity/licence state, never decorative.
        status: {
          critical: '#d03b3b',
          'critical-text': '#ef7a76',
          serious: '#ec835a',
          warning: '#fab219',
          good: '#0ca30c',
          'good-text': '#3fc23f',
          neutral: '#8FA3D9',
        },
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      boxShadow: {
        card: '0 1px 0 0 rgba(255,255,255,0.04) inset, 0 8px 24px -16px rgba(0,0,0,0.8)',
      },
      keyframes: {
        shimmer: { '0%': { backgroundPosition: '-500px 0' }, '100%': { backgroundPosition: '500px 0' } },
        fadein: { from: { opacity: 0, transform: 'translateY(4px)' }, to: { opacity: 1, transform: 'none' } },
      },
      animation: {
        shimmer: 'shimmer 1.6s linear infinite',
        fadein: 'fadein .28s ease-out both',
      },
    },
  },
  plugins: [],
}

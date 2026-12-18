/** @type {import('tailwindcss').Config} */

// Cam (yarı saydam) yüzey: yalnız ARKA PLAN yardımcılarında (bg-ui-surface,
// hover:bg-ui-surface, bg-ui-surface/60 …) dolgu saydamlığı `--ui-glass-a` ile
// çarpılır. Metin / kenarlık / halka renkleri `colors.ui.*` üzerinden opak kalır.
// Bağlam (yapışkan başlık, açılır katman, yazdırma, azaltılmış saydamlık) yalnız
// bu değişkeni değiştirir; ayrıntı: src/index.css "CAM KATMANI".
const glass = (token, alphaVar) =>
  `rgb(var(--ui-${token}) / calc(<alpha-value> * var(${alphaVar}, 1)))`

export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'Segoe UI', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'Consolas', 'monospace'],
      },
      // Yazı ölçeği index.css belirteçlerinden gelir (yoğunluk bunları değiştirir).
      fontSize: {
        xs: ['var(--ui-fs-xs, 0.75rem)', { lineHeight: 'var(--ui-lh-xs, 1rem)' }],
        sm: ['var(--ui-fs-sm, 0.875rem)', { lineHeight: 'var(--ui-lh-sm, 1.25rem)' }],
      },
      colors: {
        // Aerospace / defense industrial palette
        ui: {
          bg: 'rgb(var(--ui-bg) / <alpha-value>)',
          surface: 'rgb(var(--ui-surface) / <alpha-value>)',
          'surface-2': 'rgb(var(--ui-surface-2) / <alpha-value>)',
          'surface-3': 'rgb(var(--ui-surface-3) / <alpha-value>)',
          line: 'rgb(var(--ui-line) / <alpha-value>)',
          field: 'rgb(var(--ui-field) / <alpha-value>)',
          text: 'rgb(var(--ui-text) / <alpha-value>)',
          'text-2': 'rgb(var(--ui-text-2) / <alpha-value>)',
          'text-3': 'rgb(var(--ui-text-3) / <alpha-value>)',
          accent: 'rgb(var(--ui-accent) / <alpha-value>)',
          'accent-2': 'rgb(var(--ui-accent-2) / <alpha-value>)',
          'accent-fg': 'rgb(var(--ui-accent-fg) / <alpha-value>)',
          'accent-soft': 'rgb(var(--ui-accent-soft) / <alpha-value>)',
          'accent-soft-fg': 'rgb(var(--ui-accent-soft-fg) / <alpha-value>)',
          focus: 'rgb(var(--ui-focus) / <alpha-value>)',
          ok: 'rgb(var(--ui-ok) / <alpha-value>)',
          'ok-bg': 'rgb(var(--ui-ok-bg) / <alpha-value>)',
          warn: 'rgb(var(--ui-warn) / <alpha-value>)',
          'warn-bg': 'rgb(var(--ui-warn-bg) / <alpha-value>)',
          err: 'rgb(var(--ui-err) / <alpha-value>)',
          'err-bg': 'rgb(var(--ui-err-bg) / <alpha-value>)',
          info: 'rgb(var(--ui-info) / <alpha-value>)',
          'info-bg': 'rgb(var(--ui-info-bg) / <alpha-value>)',
          violet: 'rgb(var(--ui-violet) / <alpha-value>)',
          'violet-bg': 'rgb(var(--ui-violet-bg) / <alpha-value>)',
          neutral: 'rgb(var(--ui-neutral) / <alpha-value>)',
          'neutral-bg': 'rgb(var(--ui-neutral-bg) / <alpha-value>)',
        },
        // Marka mavisi: mor dokunuşlu, canlı ama kurumsal (600 ve üstü beyaz
        // metinle >= 4.5:1; --ui-accent ile aynı aile).
        brand: {
          50: '#eef3ff',
          100: '#e0e8ff',
          200: '#c6d4ff',
          300: '#a2b8ff',
          400: '#7d98fb',
          500: '#5878f6',
          600: '#3461f5',
          700: '#2a4fd8',
          800: '#2742b8',
          900: '#253a8f',
          950: '#161f52',
        },
      },
      // Yüzey dolguları cam katmanına bağlanır (yalnız arka plan).
      backgroundColor: {
        ui: {
          bg: glass('bg', '--ui-canvas-a'),
          surface: glass('surface', '--ui-glass-a'),
          'surface-2': glass('surface-2', '--ui-glass-a2'),
        },
      },
      // Eski soluk metin (text-slate-500, ~300 kullanım): açık temada renkli zemin
      // geçişi üstünde AA için bir ton koyu; koyu temada açık ton. text-slate-400
      // (`dark:text-slate-400` dahil) açıkta slate-400 kalır, koyuda aynı açık
      // tona çıkar. Yalnız METİN rengi; slate paleti (zemin / kenarlık) kalır.
      textColor: {
        slate: {
          400: 'rgb(var(--ui-muted-400) / <alpha-value>)',
          500: 'rgb(var(--ui-muted-legacy) / <alpha-value>)',
        },
      },
      // İnce, yarı saydam kenarlık: ayırıcı çizgiler zemine uyum sağlar. Giriş
      // kenarlığı (`border-ui-field`, >= 3:1) opak kalır.
      borderColor: {
        ui: {
          line: 'rgb(var(--ui-hairline) / calc(<alpha-value> * var(--ui-hairline-a, 1)))',
        },
      },
      // Köşeler bir kademe daha yuvarlak (sınıf adları değişmez).
      borderRadius: {
        sm: '0.25rem',
        DEFAULT: '0.375rem',
        md: '0.5rem',
        lg: '0.75rem',
        xl: '1rem',
        '2xl': '1.25rem',
      },
      // Tasarim belirtecleri (index.css :root / :root.dark). Rol adlariyla kullanilir.
      boxShadow: {
        e1: 'var(--ui-e1)',
        e2: 'var(--ui-e2)',
        e3: 'var(--ui-e3)',
      },
      keyframes: {
        'fade-in': {
          '0%': { opacity: '0', transform: 'translateY(4px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        'fade-in': 'fade-in 0.18s ease-out',
      },
    },
  },
  plugins: [],
}

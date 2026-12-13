/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ['class', '[data-theme="dark"]'],
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'Noto Sans Ethiopic', 'system-ui', '-apple-system', 'sans-serif'],
      },
      colors: {
        navy: {
          DEFAULT: 'var(--color-navy)',
          dark: 'var(--color-navy-dark)',
        },
        brand: {
          DEFAULT: 'var(--color-brand-cobalt)',
          hover: 'var(--color-brand-cobalt-hover)',
          soft: 'var(--color-brand-cobalt-soft)',
          text: 'var(--color-brand-text)',
          sky: 'var(--color-accent-sky)',
          ice: 'var(--color-accent-ice)',
        },
        primary: {
          DEFAULT: 'var(--color-primary)',
          hover: 'var(--color-primary-hover)',
        },
        stripe: {
          red: 'var(--color-stripe-red)',
          gold: 'var(--color-stripe-gold)',
          blue: 'var(--color-stripe-blue)',
        },
        status: {
          success: 'var(--color-success)',
          'success-bg': 'var(--color-success-bg)',
          'success-text': 'var(--color-success-text)',
          'success-border': 'var(--color-success-border)',
          warning: 'var(--color-warning)',
          'warning-bg': 'var(--color-warning-bg)',
          'warning-text': 'var(--color-warning-text)',
          'warning-border': 'var(--color-warning-border)',
          danger: 'var(--color-danger)',
          'danger-bg': 'var(--color-danger-bg)',
          'danger-text': 'var(--color-danger-text)',
          'danger-border': 'var(--color-danger-border)',
          neutral: 'var(--color-neutral)',
          'neutral-bg': 'var(--color-neutral-bg)',
          'neutral-text': 'var(--color-neutral-text)',
          'neutral-border': 'var(--color-neutral-border)',
          info: 'var(--color-info)',
          'info-bg': 'var(--color-info-bg)',
          'info-text': 'var(--color-info-text)',
          'info-border': 'var(--color-info-border)',
        },
        surface: {
          DEFAULT: 'var(--color-surface)',
          subtle: 'var(--color-surface-subtle)',
          hover: 'var(--color-surface-hover)',
          disabled: 'var(--color-disabled-bg)',
        },
        canvas: 'var(--color-bg)',
        border: {
          DEFAULT: 'var(--color-border)',
          strong: 'var(--color-border-strong)',
        },
        ink: {
          DEFAULT: 'var(--color-text)',
          muted: 'var(--color-text-muted)',
          subtle: 'var(--color-text-subtle)',
          placeholder: 'var(--color-placeholder)',
          disabled: 'var(--color-disabled-text)',
          'calendar-muted': 'var(--color-calendar-muted)',
        },
      },
      boxShadow: {
        card: 'var(--shadow-card)',
        'card-hover': 'var(--shadow-card-hover)',
        tooltip: 'var(--shadow-tooltip)',
      },
      maxWidth: {
        shell: '1380px',
      },
    },
  },
  plugins: [],
};

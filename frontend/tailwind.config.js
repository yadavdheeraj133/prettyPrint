/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        bg: 'var(--bg)',
        surf: 'var(--surf)',
        ink: 'var(--ink)',
        mut: 'var(--mut)',
        line: 'var(--line)',
        vio: 'var(--vio)',
        org: 'var(--org)',
        mint: 'var(--mint)',
        lem: 'var(--lem)',
        pink: 'var(--pink)',
      },
      fontFamily: {
        sans: ['"Space Grotesk"', 'system-ui', 'sans-serif'],
      },
      spacing: {
        s1: '8px',
        s2: '16px',
        s3: '24px',
        s4: '32px',
        s5: '48px',
        s6: '96px',
      },
      borderRadius: {
        btn: '12px',
        card: '18px',
        ticket: '22px',
        chip: '99px',
      },
      boxShadow: {
        card: '5px 5px 0 var(--line)',
        btn: '4px 4px 0 var(--line)',
        'btn-hover': '6px 6px 0 var(--line)',
        'btn-active': '1px 1px 0 var(--line)',
        'btn-sm': '3px 3px 0 var(--line)',
      },
      maxWidth: {
        page: '1120px',
      },
      keyframes: {
        shimmer: {
          '100%': { transform: 'translateX(100%)' },
        },
      },
      animation: {
        shimmer: 'shimmer 1.4s infinite',
      },
    },
  },
  plugins: [],
}

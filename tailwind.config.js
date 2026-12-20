/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ivory: '#FAF8F3',
        ivoryedge: '#EFECE4',
        paper: '#FDFBF7',
        line: '#E4DFD3',
        divider: '#EAE5DA',
        ink: '#1E242B',
        muted: '#646E7A',
        pine: '#1B6B56',
        navy: '#2B5B84',
        clay: '#C47335',
        sea: '#DCE7EE',
        coast: '#C9C2B4',
      },
      fontFamily: {
        sans: [
          'Inter',
          'PingFang SC',
          'Microsoft YaHei',
          'system-ui',
          '-apple-system',
          'Segoe UI',
          'sans-serif',
        ],
        mono: ['JetBrains Mono', 'SFMono-Regular', 'Consolas', 'monospace'],
      },
      boxShadow: {
        paper: '0 8px 30px rgba(30, 36, 43, 0.06)',
        card: '0 12px 36px rgba(30, 36, 43, 0.08)',
      },
    },
  },
  plugins: [],
};

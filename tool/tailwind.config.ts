import type { Config } from 'tailwindcss';

// Seit 2026-12-04 im Designsystem „LFSM-Tools“ von Fabian Derks (Wunsch bohm, damit Notenbuch und
// Werkzeugkiste zusammenpassen). Die Skalen behalten ihre Tailwind-Namen, damit die Klassen im Code
// bleiben können: stone = warmes Papier/Stein (LFSM „slate“), amber = Messing, emerald = LFSM-Grün,
// red = LFSM-Rot. Primärknöpfe (bg-stone-800) werden in styles.css auf das Alexianer-Blau gelegt.
const lfsm = {
  stone: { 50: '#f4f1ed', 100: '#efeae2', 200: '#e2dbcd', 300: '#cfc6b5', 400: '#a89d8c', 500: '#7c7264',
           600: '#5a5248', 700: '#443d34', 800: '#2e2922', 900: '#1a1714', 950: '#121008' },
  amber: { 50: '#faf4e8', 100: '#f3e6c9', 200: '#e6cf9a', 300: '#d4ae63', 400: '#b8863b', 500: '#9c7228',
           600: '#8a6220', 700: '#6f4e18', 800: '#5a3f13', 900: '#47320f' },
  emerald: { 50: '#eef8f1', 100: '#ddf0e2', 200: '#bfe3c9', 300: '#93cfa6', 400: '#4fae74', 500: '#279159',
             600: '#1e7a4a', 700: '#186340', 800: '#134f33', 900: '#0f3f29' },
  red: { 50: '#fcf1f2', 100: '#f7dfe2', 200: '#efbcc3', 300: '#e2909b', 400: '#d45a6b', 500: '#c52a3f',
         600: '#b5152b', 700: '#931223', 800: '#760f1c', 900: '#5e0c17' },
  blue: { 50: '#eef6fa', 100: '#dbe9f2', 200: '#bfdcea', 300: '#93c4dc', 400: '#56a2c7', 500: '#2a8bb8',
          600: '#0c7aac', 700: '#0a6690', 800: '#0a5578', 900: '#0b4763', 950: '#082f42' },
  ink: { 700: '#235248', 800: '#1a463f', 900: '#12332e' },
};

export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: lfsm,
      fontFamily: {
        display: ['"Source Serif 4"', 'Georgia', '"Times New Roman"', 'serif'],
        sans: ['"Hanken Grotesk"', 'system-ui', '-apple-system', '"Segoe UI"', 'Roboto', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'Menlo', 'monospace'],
      },
    },
  },
  plugins: [],
} satisfies Config;

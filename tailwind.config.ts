import type { Config } from 'tailwindcss'

export default {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      // Italy With Bella brand (Dec 9 2026).
      colors: {
        iwb: {
          green: '#103432',
          apricot: '#E1AF78',
          sand: '#EDDDCD',
          charcoal: '#474646',
          canvas: '#F7F1EA',
          // My Workspace (Dec 9 2026 prototype): page and panel tones.
          cream: '#F6F1EA',
          paper: '#FFFAF4',
          line: '#DFD1C2',
          band: '#F1E5D7',
        },
      },
      fontFamily: {
        display: ['var(--font-cinzel)', 'Georgia', 'serif'],
        sans: ['var(--font-lato)', 'system-ui', 'sans-serif'],
        button: ['var(--font-pt-serif)', 'Georgia', 'serif'],
      },
    },
  },
  plugins: [],
} satisfies Config

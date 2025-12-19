import { defineConfig } from 'vite'
import { refurbish } from 'refurbish/vite'

export default defineConfig({
  plugins: [refurbish()].filter(Boolean),
  esbuild: {
    // rEFui JSX automatic runtime
    jsx: 'automatic',
    jsxImportSource: 'refui',
  },
})

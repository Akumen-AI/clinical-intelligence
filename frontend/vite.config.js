import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// VITE_BASE controls where the built SPA is served from:
//   "/ui/" (default build) → served by FastAPI at /ui/* (backend/app/static)
//   "/"                    → served by nginx at the site root (Docker image)
// The router basename is derived from it (import.meta.env.BASE_URL).
const backend = 'http://localhost:8000'

export default defineConfig(({ command }) => ({
  base: process.env.VITE_BASE || (command === 'build' ? '/ui/' : '/'),
  plugins: [react()],
  build: {
    outDir: process.env.VITE_OUT_DIR || '../backend/app/static',
    emptyOutDir: true,
    rolldownOptions: {
      output: {
        // Large, rarely-changing vendor libraries get their own cacheable chunks.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/ },
            { name: 'charts', test: /node_modules[\\/](recharts|d3-[^\\/]+|victory-vendor)[\\/]/ },
            { name: 'markdown', test: /node_modules[\\/](react-markdown|remark-[^\\/]+|micromark[^\\/]*|mdast-[^\\/]+|unified|hast-[^\\/]+)[\\/]/ },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': { target: backend, changeOrigin: true, secure: false },
      '/docs': { target: backend, changeOrigin: true },
      '/openapi.json': { target: backend, changeOrigin: true },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.js'],
    exclude: ['e2e/**', 'node_modules/**', 'dist/**'],
  },
}))

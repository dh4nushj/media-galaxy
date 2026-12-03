import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { loadEnv } from 'vite'
import { catalogServer } from './scripts/catalog-server'

export default defineConfig(({ mode }) => ({
  base: './',
  server: {
    fs: {
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem}',
        '**/.git/**',
        '**/data/imports/**',
        '**/data/private/**',
      ],
    },
    watch: { ignored: ['**/data/imports/**', '**/data/private/**'] },
  },
  plugins: [react(), ...(mode === 'catalog' ? [catalogServer(
    loadEnv(mode, process.cwd(), 'APPLE_MUSIC_DEVELOPER_TOKEN').APPLE_MUSIC_DEVELOPER_TOKEN,
  )] : [])],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/three/build/')) return 'three'
        },
      },
    },
  },
  test: { include: ['tests/**/*.test.ts'] },
}))

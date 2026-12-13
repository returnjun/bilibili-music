import { defineConfig } from 'vite'

const backendPort = process.env.MUSIC_PLAYER_PORT ?? '18765'
const backend = 'http://127.0.0.1:' + backendPort

export default defineConfig({
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: backend, ws: true },
      '/media': backend,
    },
  },
})

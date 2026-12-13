import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '')
  return {
  plugins: [react(), tailwindcss()],
  server: {
    allowedHosts: env.VITE_DEV_ALLOWED_HOSTS?.split(',').map((host) => host.trim()).filter(Boolean) || [],
    proxy: {
      '/api': {
        target: env.VITE_DEV_API_PROXY_TARGET || 'http://localhost:3000',
        changeOrigin: true,
      }
    }
  }
  }
})

import react from '@vitejs/plugin-react'
import {defineConfig} from 'vite'

// Tailwind is processed through PostCSS (see postcss.config.cjs), so no Vite Tailwind plugin is needed.
//
// `/api` is proxied to the Express server so the browser only ever talks to its own origin. That
// keeps `VITE_API_URL` optional (src/services/authApi.ts falls back to the relative `/api`), avoids
// CORS in development, and means a preview URL works without knowing the API's host.
// Set VITE_API_URL only when the API lives on another host.
const API_TARGET = process.env.VITE_API_PROXY ?? 'http://localhost:5000'

export default defineConfig({
    plugins: [react()],
    server: {
        host: '0.0.0.0',
        allowedHosts: true,
        proxy: {
            '/api': {
                target: API_TARGET,
                changeOrigin: true,
            },
        },
    },
    preview: {
        host: '0.0.0.0',
        allowedHosts: true,
        proxy: {
            '/api': {
                target: API_TARGET,
                changeOrigin: true,
            },
        },
    },
})
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Same origin as in production, so the session cookie works without CORS.
const proxy = { '/api': process.env.API_PROXY_TARGET || 'http://localhost:3001' };

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, strictPort: true, proxy },
  // Serves the build under the policy that production uses.
  preview: {
    port: 5173,
    strictPort: true,
    proxy,
    headers: { 'content-security-policy': "default-src 'self'" },
  },
  test: { environment: 'jsdom', include: ['test/**/*.test.{ts,tsx}'] },
});

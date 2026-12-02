import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// In development the React app runs on :5173 and forwards /api calls to the Node backend.
// Change DEV_API_TARGET in frontend/.env if your backend runs on another port (for example 3000).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react()],
    server: { port: 5173, proxy: { '/api': env.DEV_API_TARGET || 'http://localhost:4000' } },
    preview: { port: 4173 }
  };
});

import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { handleGeminiRequest } from './api/gemini.ts';

function geminiDevMiddleware(geminiApiKey: string | undefined): Plugin {
  return {
    name: 'gemini-dev-api-middleware',
    configureServer(server) {
      server.middlewares.use('/api/gemini', (req, res, next) => {
        if (req.url && req.url !== '/' && !req.url.startsWith('/?')) {
          next();
          return;
        }
        void handleGeminiRequest(
          req,
          res,
          geminiApiKey || process.env.GEMINI_API_KEY
        );
      });
    },
  };
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const serverEnv = loadEnv(mode, process.cwd(), '');

  return {
    plugins: [
      react(),
      tailwindcss(),
      geminiDevMiddleware(serverEnv.GEMINI_API_KEY),
    ],
  };
});

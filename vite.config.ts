import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { handleGeminiRequest, type GeminiHandlerConfig } from './api/gemini.ts';

function geminiDevMiddleware(config: GeminiHandlerConfig): Plugin {
  return {
    name: 'gemini-dev-api-middleware',
    configureServer(server) {
      server.middlewares.use('/api/gemini', (req, res, next) => {
        if (req.url && req.url !== '/' && !req.url.startsWith('/?')) {
          next();
          return;
        }
        void handleGeminiRequest(req, res, {
          apiKey: config.apiKey || process.env.GEMINI_API_KEY,
          supabaseUrl:
            config.supabaseUrl ||
            process.env.SUPABASE_URL ||
            process.env.VITE_SUPABASE_URL,
          supabaseKey:
            config.supabaseKey ||
            process.env.SUPABASE_SERVICE_ROLE_KEY ||
            process.env.SUPABASE_ANON_KEY ||
            process.env.VITE_SUPABASE_ANON_KEY,
        });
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
      geminiDevMiddleware({
        apiKey: serverEnv.GEMINI_API_KEY,
        supabaseUrl: serverEnv.SUPABASE_URL || serverEnv.VITE_SUPABASE_URL,
        supabaseKey:
          serverEnv.SUPABASE_SERVICE_ROLE_KEY ||
          serverEnv.SUPABASE_ANON_KEY ||
          serverEnv.VITE_SUPABASE_ANON_KEY,
      }),
    ],
  };
});

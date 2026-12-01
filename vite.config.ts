import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import {
  handleGeminiRequest,
  normalizeSupabaseKey,
  normalizeSupabaseUrl,
  type GeminiHandlerConfig,
} from './api/gemini.ts';

function resolveGeminiConfig(
  primary: GeminiHandlerConfig,
  fallback: Record<string, string | undefined>
): GeminiHandlerConfig {
  return {
    apiKey: normalizeSupabaseKey(primary.apiKey) || normalizeSupabaseKey(fallback.GEMINI_API_KEY),
    supabaseUrl:
      normalizeSupabaseUrl(primary.supabaseUrl) ||
      normalizeSupabaseUrl(fallback.SUPABASE_URL) ||
      normalizeSupabaseUrl(fallback.VITE_SUPABASE_URL),
    supabaseKey:
      normalizeSupabaseKey(primary.supabaseKey) ||
      normalizeSupabaseKey(fallback.SUPABASE_SERVICE_ROLE_KEY) ||
      normalizeSupabaseKey(fallback.SUPABASE_ANON_KEY) ||
      normalizeSupabaseKey(fallback.VITE_SUPABASE_ANON_KEY),
  };
}

function geminiDevMiddleware(config: GeminiHandlerConfig): Plugin {
  return {
    name: 'gemini-dev-api-middleware',
    configureServer(server) {
      server.middlewares.use('/api/gemini', (req, res, next) => {
        if (req.url && req.url !== '/' && !req.url.startsWith('/?')) {
          next();
          return;
        }
        void handleGeminiRequest(req, res, resolveGeminiConfig(config, process.env));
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
      geminiDevMiddleware(resolveGeminiConfig({}, serverEnv)),
    ],
  };
});

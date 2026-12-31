import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => {
  // Read here, on the server. Without a VITE_ prefix the key never reaches the browser.
  const apiKey = loadEnv(mode, '.', 'ANTHROPIC_').ANTHROPIC_API_KEY ?? '';
  return {
    server: {
      proxy: {
        // Only the one endpoint the app uses, so the key can't be used for anything else.
        '^/api/anthropic/v1/messages$': {
          target: 'https://api.anthropic.com',
          changeOrigin: true,
          rewrite: (path) => path.replace('/api/anthropic', ''),
          // Other websites open in the same browser must not be able to spend the key.
          bypass: (req) => (req.headers['sec-fetch-site'] === 'same-origin' ? undefined : false),
          configure: (proxy) => {
            proxy.on('proxyReq', (request) => {
              for (const header of ['authorization', 'cookie', 'origin', 'referer']) request.removeHeader(header);
              request.setHeader('x-api-key', apiKey);
            });
          },
        },
      },
    },
    // `vite preview` would otherwise reuse the proxy above.
    preview: { proxy: {} },
    build: { rolldownOptions: { input: ['index.html', 'app.html', 'review.html'] } },
    test: {
      environment: 'node',
      include: ['src/**/*.test.ts'],
    },
  };
});

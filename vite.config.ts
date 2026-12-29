import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: '127.0.0.1',
    port: 4808,
    strictPort: true,
    allowedHosts: true,
  },
  preview: {
    host: '127.0.0.1',
    port: 4808,
    strictPort: true,
    allowedHosts: true,
  },
  build: {
    target: 'es2022',
    minify: 'esbuild',
  },
});

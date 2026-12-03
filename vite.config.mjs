import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const apiTarget = 'http://localhost:3001';

// Dev and preview must run on port 3000: it is the localhost origin the Express CORS allow-list trusts.
const clientServer = { port: 3000, strictPort: true };

export default defineConfig({
  plugins: [react()],
  // REACT_APP_* is exposed next to VITE_* so existing .env files and hosting settings keep working.
  envPrefix: ['VITE_', 'REACT_APP_'],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  build: {
    outDir: 'build',
  },
  server: {
    ...clientServer,
    proxy: {
      '/api': apiTarget,
      '/socket.io': { target: apiTarget, ws: true },
    },
  },
  preview: clientServer,
  test: {
    environment: 'jsdom',
    globals: false,
    setupFiles: ['./src/test/setup.js'],
    include: ['src/**/*.test.{js,jsx}'],
    clearMocks: true,
    restoreMocks: true,
  },
});

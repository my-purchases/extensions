import { resolve } from 'node:path';
import { crx } from '@crxjs/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import manifest from './manifest.json' with { type: 'json' };

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), crx({ manifest })],
  resolve: {
    alias: {
      '@': resolve(import.meta.dirname, 'src'),
      '@shared': resolve(import.meta.dirname, '../shared/src'),
    },
    dedupe: [
      'i18next',
      'react-i18next',
      'i18next-browser-languagedetector',
      'react',
      'react-dom',
    ],
  },
  build: {
    outDir: 'dist',
    sourcemap: mode === 'development',
  },
}));

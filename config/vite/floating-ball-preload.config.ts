import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    lib: {
      entry: 'src/preload/floating-ball.ts',
      formats: ['cjs'],
      fileName: () => 'floating-ball.js',
    },
  },
});

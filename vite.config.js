import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// `vite build` makes the hosted web app (dist/), with hashed, cacheable assets.
// `vite build --mode artifact` makes one self-contained HTML file (dist-artifact/index.html),
// which is what a Claude artifact needs.
export default defineConfig(({ mode }) => {
  const artifact = mode === 'artifact';
  return {
    base: './',
    plugins: artifact ? [viteSingleFile()] : [],
    build: {
      outDir: artifact ? 'dist-artifact' : 'dist',
      target: 'es2022',
      emptyOutDir: true,
    },
    test: { include: ['tests/unit/**/*.test.js'], environment: 'node' },
  };
});

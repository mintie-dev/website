import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://lemaithi.com',
  trailingSlash: 'ignore',
  // the MuJoCo WebAssembly package finds its .wasm via import.meta.url; pre-bundling breaks that
  vite: { optimizeDeps: { exclude: ['@mujoco/mujoco'] } },
});

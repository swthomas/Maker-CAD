import { defineConfig } from 'vite';
// Isolated spike build: never part of the app bundle.
export default defineConfig({ root: __dirname, build: { outDir: '/tmp/brep-spike-build', emptyOutDir: true, target: 'es2022' }, optimizeDeps: { exclude: ['replicad-opencascadejs', '@salusoft89/planegcs'] } });

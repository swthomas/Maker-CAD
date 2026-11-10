import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from 'vite';
// Isolated spike build: never part of the app bundle.
export default defineConfig({ root: __dirname, build: { outDir: join(tmpdir(), 'brep-spike-build'), emptyOutDir: true, target: 'es2022' }, optimizeDeps: { exclude: ['replicad-opencascadejs', '@salusoft89/planegcs'] } });

# B-rep kernel + 2D solver spike (2026-10-13)

Isolated: nothing in `src/` imports this folder, the app bundle is unchanged, and `tsc`/`npm test` don't touch it.

- `npm run spike:brep` runs `spike-node.mts` (node), prints timings, and writes `out/spike-plate.step|stl|spike-node.json`.
- `npm run spike:brep:web` serves `web/` on :5190 with Vite (an isolated config). `npx vite build -c spikes/brep/web/vite.config.ts` builds it to /tmp.

Libraries (dev-only for now): `replicad` 1.1.0 (MIT), `replicad-opencascadejs` 1.1.0 (OCCT 7.x WASM, **LGPL-2.1**), `@salusoft89/planegcs` 1.3.0 (FreeCAD's solver, **LGPL-2.0+**).

Results: see docs/roadmap.md § "Kernel spike results".

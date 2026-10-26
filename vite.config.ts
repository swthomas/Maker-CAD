import { defineConfig, type Plugin } from 'vite';
import { IMPORT_PROXY_PATH, handleImportProxy } from './scripts/lib/importProxy.ts';
import { SNAP_PATH, handleSnap } from './scripts/lib/snapServer.ts';

/** /__import?url=… — loopback-only fetch for ?import= when the source doesn't send CORS headers (dev + preview). */
function importProxy(): Plugin {
  const mw = (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, next: () => void) => {
    if (!req.url || !(req.url === IMPORT_PROXY_PATH || req.url.startsWith(`${IMPORT_PROXY_PATH}?`))) return next();
    void handleImportProxy(req, res);
  };
  return {
    name: 'maker-cad-import-proxy',
    configureServer(server) { server.middlewares.use(mw); },
    configurePreviewServer(server) { server.middlewares.use(mw); },
  };
}

/** /__render/… — photoreal Blender / Cycles render jobs (scripts/lib/renderServer.ts), dev + preview, loopback only. */
/** Loaded lazily through a Vite module graph (ssrLoadModule) rather than imported here: renderServer pulls in
 * src/render/*, and anything vite.config imports is a config dependency, so editing src/render/materials.ts used to
 * restart the whole dev server instead of hot-reloading. The render queue lives on globalThis (renderServer.ts) so
 * an SSR re-evaluation after an edit keeps running jobs. */
const RENDER_PATH = '/__render';
type RenderMod = typeof import('./scripts/lib/renderServer.ts');
function photorealJobs(): Plugin {
  const mw = (load: () => Promise<RenderMod>) => (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, next: () => void) => {
    if (!req.url || !(req.url === RENDER_PATH || req.url.startsWith(`${RENDER_PATH}/`) || req.url.startsWith(`${RENDER_PATH}?`))) return next();
    load().then((m) => m.handleRender(req, res), (e: Error) => { res.statusCode = 500; res.end(String(e?.message ?? e)); });
  };
  const path = '/scripts/lib/renderServer.ts';
  let preview: Promise<import('vite').ViteDevServer> | null = null;
  return {
    name: 'maker-cad-photoreal-jobs',
    configureServer(server) { server.middlewares.use(mw(() => server.ssrLoadModule(path) as Promise<RenderMod>)); },
    configurePreviewServer(server) {
      // preview has no module graph: a private middleware-mode loader (no HMR, no watcher), created on first use
      server.middlewares.use(mw(async () => {
        preview ??= import('vite').then((v) => v.createServer({ configFile: false, root: server.config.root, logLevel: 'silent', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null } }));
        return (await preview).ssrLoadModule(path) as Promise<RenderMod>;
      }));
    },
  };
}

/** /__snap/… — dev-only live snapshots of the real browser view (scripts/lib/snapServer.ts, scripts/snap.mts). Dev
 * server only: not in preview, and the page side (src/devSnap.ts) is only loaded when import.meta.env.DEV. */
function devSnaps(): Plugin {
  return {
    name: 'maker-cad-dev-snaps',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => { if (!req.url || !(req.url === SNAP_PATH || req.url.startsWith(`${SNAP_PATH}/`))) return next(); handleSnap(req, res); });
    },
  };
}

export default defineConfig({ plugins: [importProxy(), photorealJobs(), devSnaps()], server: { host: '127.0.0.1', port: 5173, strictPort: true }, preview: { host: '127.0.0.1' } });

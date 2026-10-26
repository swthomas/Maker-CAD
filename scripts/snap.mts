/**
 * Ask the open dev tab (?debug=view or ?snap=1 on http://127.0.0.1:5173) for a real-browser snapshot and wait for it.
 *   npm run snap -- --import /examples/foo.json --view default|front|iso… --focus <part> --zoom 2 --orbit 30,10 [--ortho] --name foo
 *   --eye x,y,z --target x,y,z [--fov deg] sets an explicit camera (a fitted customer pose); --orbit / --zoom then apply to it
 *   --import may be a file anywhere on disk (sent inline when outside the root); --hide a,b hides parts for the shot.
 * Saves media-dev/snaps/<name>.png and .txt (request, pose, overlay text). Uses the user's own browser tab (real GPU).
 */
const args = process.argv.slice(2), get = (k: string) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : undefined; };
const base = get('server') ?? 'http://127.0.0.1:5173';
const body: Record<string, unknown> = { name: get('name') ?? `snap-${Date.now()}` };
for (const k of ['view', 'focus']) if (get(k)) body[k] = get(k);
if (get('hide')) body.hide = get('hide')!.split(',').map((x) => x.trim()).filter(Boolean);
// --import: a served URL path (/media-dev/qa/x.json) or a file on disk (absolute or relative; outside the Maker CAD
// root it is sent inline). A flag with no value, or a path that resolves to nothing, is an error — not a snap of
// whatever the tab happens to hold.
if (args.includes('--import')) {
  const v = get('import');
  if (!v || v.startsWith('--')) { console.error('snap: --import needs a path'); process.exit(2); }
  const { existsSync, readFileSync } = await import('node:fs');
  const { resolve, relative, sep } = await import('node:path');
  const root = resolve(import.meta.dirname, '..');
  const asServed = resolve(root, `.${v.startsWith('/') ? v : `/${v}`}`), asFile = resolve(v);
  if (/^https?:/.test(v)) body.import = v;
  else if (existsSync(asFile) && !relative(root, asFile).startsWith('..')) body.import = `/${relative(root, asFile).split(sep).join('/')}`;
  else if (existsSync(asFile)) { body.import = asFile; body.importText = readFileSync(asFile, 'utf8'); }
  else if (existsSync(asServed)) body.import = v.startsWith('/') ? v : `/${v}`;
  else { console.error(`snap: --import ${v}: no such file (looked at ${asFile} and ${asServed})`); process.exit(2); }
}
if (get('zoom')) body.zoom = +get('zoom')!;
if (get('wait')) body.waitMs = +get('wait')!;
if (get('orbit')) body.orbit = get('orbit')!.split(',').map(Number);
// --eye x,y,z --target x,y,z [--fov deg]: an explicit camera (e.g. a fitted customer pose) instead of --view framing
if (get('eye')) body.eye = get('eye')!.split(',').map(Number);
if (get('target')) body.target = get('target')!.split(',').map(Number);
if (get('fov')) body.fov = +get('fov')!;
if (args.includes('--reload')) body.reload = true;
if (args.includes('--ortho')) body.ortho = true;
// a tab that is mid-reload (an HMR page reload or a dev-server restart) stops polling for a few seconds: wait up to 30 s
const clients = async () => (await (await fetch(`${base}/__snap/clients`)).json()) as { lastPollMsAgo: number | null };
let c = await clients();
for (let t = 0; t < 30 && (c.lastPollMsAgo === null || c.lastPollMsAgo > 5000); t++) { await new Promise((r) => setTimeout(r, 1000)); c = await clients(); }
if (c.lastPollMsAgo === null || c.lastPollMsAgo > 5000) { console.error(`no tab is polling (last poll ${c.lastPollMsAgo === null ? 'never' : `${Math.round(c.lastPollMsAgo / 1000)} s ago`}): open ${base}/?debug=view in the box browser`); process.exit(2); }
const { id, name } = await (await fetch(`${base}/__snap/request`, { method: 'POST', body: JSON.stringify(body) })).json() as { id: string; name: string };
const t0 = Date.now(), limit = +(get('timeout') ?? 60) * 1000;
for (;;) {
  const s = await (await fetch(`${base}/__snap/status?id=${id}`)).json() as { state: string; file?: string; error?: string };
  if (s.state === 'done') { console.log(`snap ${name} → ${s.file}`); break; }
  if (s.state === 'error') { console.error(`snap ${name} failed: ${s.error}`); process.exit(1); }
  if (Date.now() - t0 > limit) { console.error(`snap ${name}: timed out (${s.state})`); process.exit(1); }
  await new Promise((r) => setTimeout(r, 300));
}

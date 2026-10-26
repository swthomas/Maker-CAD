/** Phase 1 UX-shell screenshots without a browser: the real app bundle runs in jsdom; the sketch canvas paints
 * through @napi-rs/canvas, and a small painter draws the shell (ribbon, status, palette, menu, cheat sheet,
 * tooltip) from the live DOM's text and state. Layout is approximate (no CSS engine). Writes media-dev/phase1/. */
import * as esbuild from 'esbuild';
import { JSDOM } from 'jsdom';
import { createCanvas, type SKRSContext2D } from '@napi-rs/canvas';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const repo = process.cwd();
const req = createRequire(import.meta.url);
const bundle = await esbuild.build({
  entryPoints: [resolve(repo, 'src/main.ts')], bundle: true, format: 'iife', write: false, loader: { '.css': 'empty' }, logLevel: 'error', external: ['node:*'],
  plugins: [{ name: 'stubs', setup(b) {
    b.onResolve({ filter: /\/extrudeView$/ }, () => ({ path: resolve(repo, 'scripts/lib/stubExtrudeView.ts') }));
    b.onResolve({ filter: /\/manifoldLoader$/ }, () => ({ path: resolve(repo, 'scripts/lib/stubManifoldLoader.ts') }));
    b.onResolve({ filter: /\/solverLoader$/ }, () => ({ path: resolve(repo, 'scripts/lib/stubSolverLoader.ts') }));
  } }],
});
const CW = 1100, CH = 560, TOP = 104, W = CW, H = TOP + CH + 26;
const dom = new JSDOM('<!doctype html><div id="app"></div>', { pretendToBeVisual: true, runScripts: 'outside-only', url: 'http://localhost/?model=rev7' });
const w = dom.window as unknown as Record<string, any>;
w.__manifoldWasm = readFileSync(resolve(repo, 'node_modules/manifold-3d/manifold.wasm'));
w.__planegcsWasm = w.Uint8Array.from(readFileSync(req.resolve('@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm')));
const backing = new WeakMap<object, ReturnType<typeof createCanvas>>();
w.HTMLCanvasElement.prototype.getContext = function (this: object) { if (!backing.has(this)) backing.set(this, createCanvas(CW, CH)); return backing.get(this)!.getContext('2d'); };
w.HTMLElement.prototype.getBoundingClientRect = function () { return { left: 0, top: 0, width: CW, height: CH, right: CW, bottom: CH, x: 0, y: 0 }; };
w.ResizeObserver = class { cb: (x: unknown[]) => void; constructor(cb: (x: unknown[]) => void) { this.cb = cb; } observe() { this.cb([]); } };
w.HTMLCanvasElement.prototype.setPointerCapture = () => {};
w.PointerEvent = class extends w.MouseEvent { pointerId = 1; };
w.structuredClone = structuredClone; w.TextEncoder = TextEncoder; w.Blob = Blob;
w.URL.createObjectURL = () => 'blob:x'; w.URL.revokeObjectURL = () => {};
w.devicePixelRatio = 1;
w.eval(bundle.outputFiles[0].text);
const d = w.document as Document, $ = (s: string) => d.querySelector(s) as HTMLElement, $$ = (s: string) => [...d.querySelectorAll(s)] as HTMLElement[];
const M = w.__maker, S = () => M.sketch();
for (let i = 0; i < 300 && !M.solverReady(); i++) await new Promise((r) => setTimeout(r, 10));
const canvas = $('.sketch-canvas');
const at = (x: number, y: number) => S().toScreen({ x, y });
const ptr = (type: string, p: { x: number; y: number }, button = 0) => canvas.dispatchEvent(new w.PointerEvent(type, { clientX: p.x, clientY: p.y, button, bubbles: true }));
const key = (el: EventTarget, k: string, o: object = {}) => el.dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, ...o }));

const out = 'media-dev/phase1';
mkdirSync(out, { recursive: true });
const FONT = 'sans-serif';
function btn(g: SKRSContext2D, x: number, y: number, label: string, on = false, h = 24): number {
  g.font = `12px ${FONT}`;
  const tw = g.measureText(label).width + 16;
  g.fillStyle = on ? '#2c4a66' : '#1f252e'; g.strokeStyle = on ? '#5fb3ff' : '#353e4a';
  g.beginPath(); g.roundRect(x, y, tw, h, 5); g.fill(); g.stroke();
  g.fillStyle = '#e6edf3'; g.textAlign = 'left'; g.fillText(label, x + 8, y + h / 2 + 4);
  return tw;
}
function kbd(g: SKRSContext2D, x: number, y: number, k: string): number {
  g.font = `11px monospace`; const tw = g.measureText(k).width + 10;
  g.fillStyle = '#232a33'; g.strokeStyle = '#4a5563'; g.beginPath(); g.roundRect(x, y - 12, tw, 16, 3); g.fill(); g.stroke();
  g.fillStyle = '#dfe6ee'; g.fillText(k, x + 5, y); return tw;
}
function paintShell(name: string, caption: string): void {
  const c = createCanvas(W, H); const g = c.getContext('2d');
  g.fillStyle = '#0d1014'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#161b22'; g.fillRect(0, 0, W, TOP);
  g.font = `bold 13px ${FONT}`; g.fillStyle = '#e6edf3'; g.fillText('MAKER', 12, 22); g.fillStyle = '#f2b45a'; g.fillText('CAD', 64, 22);
  let x = 104;
  for (const b of $$('#toolbar > button[data-x]')) x += btn(g, x, 8, b.textContent!.trim()) + 4;
  x += 10;
  for (const t of $$('.ribbon-tab')) {
    g.font = `12px ${FONT}`; const tw = g.measureText(t.textContent!).width + 18;
    const on = t.classList.contains('active');
    if (on) { g.fillStyle = '#1f252e'; g.fillRect(x, 6, tw, 24); g.fillStyle = '#f2b45a'; g.fillRect(x, 28, tw, 2); }
    g.fillStyle = on ? '#e6edf3' : '#8a96a3'; g.fillText(t.textContent!, x + 9, 22); x += tw + 2;
  }
  // Active panel sections.
  x = 12;
  const panel = $('.ribbon-panel.active');
  for (const sec of [...panel.querySelectorAll('.rb-section')] as HTMLElement[]) {
    const x0 = x;
    for (const n of [...sec.querySelector('.rb-body')!.children] as HTMLElement[]) {
      if (n.tagName === 'BUTTON') x += btn(g, x, 40, n.textContent!.trim(), n.classList.contains('active')) + 4;
      else if (n.tagName === 'LABEL' || n.tagName === 'SELECT') { const sel = n.tagName === 'SELECT' ? (n as HTMLSelectElement) : null; const inp = n.querySelector('input,select') as HTMLInputElement | null; x += btn(g, x, 40, sel ? sel.selectedOptions[0]?.text ?? '' : `${n.firstChild?.textContent?.trim()} ${inp?.value ?? ''}`) + 4; }
    }
    g.font = `10px ${FONT}`; g.fillStyle = '#7d8896'; g.textAlign = 'center'; g.fillText(sec.dataset.section!.toUpperCase(), (x0 + x) / 2, 80); g.textAlign = 'left';
    g.fillStyle = '#2a323c'; g.fillRect(x + 4, 40, 1, 44); x += 12;
  }
  g.fillStyle = '#0f1318'; g.fillRect(0, 86, W, 18);
  g.font = `11px ${FONT}`; g.fillStyle = '#c9d4df'; g.fillText($('#hint').textContent!.slice(0, 170), 10, 99);
  g.drawImage(backing.get(canvas)! as never, 0, TOP);
  const opt = $('.tool-options');
  if (!opt.classList.contains('hidden')) { g.fillStyle = 'rgba(22,27,34,0.95)'; g.fillRect(10, TOP + 34, 190, 26); g.fillStyle = '#dfe6ee'; g.font = `12px ${FONT}`; g.fillText(`${opt.textContent!.trim()} → ${(opt.querySelector('input') as HTMLInputElement).value}`, 18, TOP + 51); }
  const de = $('.dim-edit');
  if (!de.classList.contains('hidden')) { const l = parseFloat(de.style.left), t = parseFloat(de.style.top); g.fillStyle = '#10141a'; g.strokeStyle = '#9fe0b0'; g.fillRect(l, TOP + t, 80, 20); g.strokeRect(l, TOP + t, 80, 20); g.fillStyle = '#9fe0b0'; g.font = '12px monospace'; g.fillText((de as HTMLInputElement).value, l + 5, TOP + t + 14); }
  // Status bar.
  g.fillStyle = '#161b22'; g.fillRect(0, H - 26, W, 26); g.font = `11px ${FONT}`; g.fillStyle = '#9aa6b4';
  g.fillText($$('footer.status > div').map((e) => e.textContent!.replace(/\s+/g, ' ').trim()).join('    '), 10, H - 9);
  // Overlays.
  const tip = $('.tip');
  if (!tip.classList.contains('hidden')) { const tx = 300, ty = 70; g.fillStyle = '#1b2028'; g.strokeStyle = '#4a5563'; g.beginPath(); g.roundRect(tx, ty, 260, 44, 6); g.fill(); g.stroke(); g.fillStyle = '#e6edf3'; g.font = `bold 12px ${FONT}`; g.fillText($('.tip-head').firstChild!.textContent!, tx + 9, ty + 17); const k = $('.tip-head kbd'); if (k) kbd(g, tx + 220, ty + 17, k.textContent!); g.font = `12px ${FONT}`; g.fillStyle = '#aab5c2'; g.fillText($('.tip-body').textContent!, tx + 9, ty + 35); }
  if (!$('.palette').classList.contains('hidden')) {
    g.fillStyle = 'rgba(5,7,10,0.55)'; g.fillRect(0, 0, W, H);
    const px = W / 2 - 290, py = 130; const lis = $$('.palette-list li');
    g.fillStyle = '#161b22'; g.strokeStyle = '#4a5563'; g.beginPath(); g.roundRect(px, py, 580, 44 + lis.length * 28, 8); g.fill(); g.stroke();
    g.font = `15px ${FONT}`; g.fillStyle = '#e6edf3'; g.fillText(($('.palette-input') as HTMLInputElement).value + '▏', px + 12, py + 27);
    lis.forEach((li, i) => { const y = py + 44 + i * 28; if (li.classList.contains('on')) { g.fillStyle = '#22303f'; g.fillRect(px + 1, y, 578, 28); } g.font = `13px ${FONT}`; g.fillStyle = '#e6edf3'; g.fillText(li.querySelector('.pl-label')?.textContent ?? li.textContent!, px + 12, y + 18); g.fillStyle = '#7d8896'; g.font = `11px ${FONT}`; g.fillText(li.querySelector('.pl-group')?.textContent ?? '', px + 150, y + 18); g.fillStyle = '#9aa6b4'; g.fillText((li.querySelector('.pl-hint')?.textContent ?? '').slice(0, 52), px + 230, y + 18); const k = li.querySelector('kbd'); if (k) kbd(g, px + 530, y + 18, k.textContent!); });
  }
  if (!$('.ctx-menu').classList.contains('hidden')) {
    const m = $('.ctx-menu'); const mx = parseFloat(m.style.left), my = parseFloat(m.style.top) + TOP; const lis = $$('.ctx-menu li');
    const hgt = lis.reduce((a, li) => a + (li.classList.contains('sep') ? 9 : 24), 8);
    g.fillStyle = '#1b2028'; g.strokeStyle = '#4a5563'; g.beginPath(); g.roundRect(mx, my, 210, hgt, 6); g.fill(); g.stroke();
    let y = my + 4;
    for (const li of lis) { if (li.classList.contains('sep')) { g.fillStyle = '#39424e'; g.fillRect(mx + 6, y + 4, 198, 1); y += 9; continue; } g.font = `13px ${FONT}`; g.fillStyle = li.classList.contains('disabled') ? '#5d6875' : '#dfe6ee'; g.fillText(li.firstChild!.textContent!, mx + 12, y + 16); const k = li.querySelector('kbd'); if (k) kbd(g, mx + 150, y + 16, k.textContent!); y += 24; }
  }
  if (!$('.cheatsheet').classList.contains('hidden')) {
    g.fillStyle = 'rgba(5,7,10,0.6)'; g.fillRect(0, 0, W, H);
    const bx = 60, by = 60; g.fillStyle = '#161b22'; g.strokeStyle = '#4a5563'; g.beginPath(); g.roundRect(bx, by, W - 120, H - 120, 10); g.fill(); g.stroke();
    g.font = `bold 15px ${FONT}`; g.fillStyle = '#e6edf3'; g.fillText('Keyboard shortcuts', bx + 20, by + 30);
    $$('.cs-col').forEach((col, i) => { const cx = bx + 20 + (i % 4) * 245, cy = by + 60 + Math.floor(i / 4) * 250; g.font = `bold 11px ${FONT}`; g.fillStyle = '#f2b45a'; g.fillText(col.querySelector('h4')!.textContent!.toUpperCase(), cx, cy); [...col.querySelectorAll('.cs-row')].forEach((r, j) => { kbd(g, cx, cy + 22 + j * 20, r.querySelector('kbd')!.textContent!); g.font = `12px ${FONT}`; g.fillStyle = '#dfe6ee'; g.fillText(r.querySelector('span')!.textContent!, cx + 92, cy + 22 + j * 20); }); });
    g.font = `12px ${FONT}`; g.fillStyle = '#7d8896'; g.fillText($('.cs-foot').textContent!, bx + 20, H - 80);
  }
  g.fillStyle = 'rgba(242,180,90,0.92)'; g.font = `bold 12px ${FONT}`; const cw = g.measureText(caption).width; g.fillRect(W - cw - 24, H - 50, cw + 16, 20); g.fillStyle = '#111'; g.fillText(caption, W - cw - 16, H - 36);
  writeFileSync(`${out}/${name}.png`, c.encodeSync('png'));
  console.log(`wrote ${out}/${name}.png`);
}

// Content: a constrained bracket outline, a polygon and a slot drawn with typed sizes.
const L = (id: string, ax: number, ay: number, bx: number, by: number) => ({ id, kind: 'line', a: { x: ax, y: ay }, b: { x: bx, y: by } });
S().loadShapes([L('a', 0, 0, 160, 0), L('b', 160, 0, 160, 90), L('c', 160, 90, 0, 90), L('d', 0, 90, 0, 0)]);
const C = (c: object) => S().doc.addConstraint({ cid: Math.random().toString(36).slice(2), ...c });
for (const [p, q] of [['a', 'b'], ['b', 'c'], ['c', 'd'], ['d', 'a']]) C({ type: 'coincident', p1: { id: p, pt: 'b' }, p2: { id: q, pt: 'a' } });
C({ type: 'horizontal', l: { id: 'a' } }); C({ type: 'horizontal', l: { id: 'c' } }); C({ type: 'vertical', l: { id: 'b' } }); C({ type: 'vertical', l: { id: 'd' } });
C({ type: 'fix', p: { id: 'a', pt: 'a' }, x: 0, y: 0 }); C({ type: 'length', l: { id: 'a' }, value: 160 }); C({ type: 'length', l: { id: 'b' }, value: 90 });
M.runCommand('polygon'); ptr('pointermove', at(240, 45)); key(canvas, '4');
let ins = $$('.dim-hud input') as HTMLInputElement[]; ins[0].value = '40'; ins[1].value = '6'; key(ins[0], 'Enter');
M.runCommand('slot'); ptr('pointermove', at(320, 20)); ptr('pointerdown', at(320, 20)); ptr('pointerup', at(320, 20));
ins = $$('.dim-hud input') as HTMLInputElement[]; ins[0].value = '90'; ins[1].value = '0'; key(ins[0], 'Enter');
ins = $$('.dim-hud input') as HTMLInputElement[]; ins[0].value = '24'; key(ins[0], 'Enter');
key(d.body, 'Escape'); M.runCommand('select'); S().doc.select(null); S().fit(); S().refresh();
paintShell('08-ribbon-sketch', 'Sketch tab · polygon R40 and slot 90 × 24 typed → driving dimensions');
$('[data-tool="polygon"]').dispatchEvent(new w.MouseEvent('mouseover', { bubbles: true }));
await new Promise((r) => setTimeout(r, 400));
paintShell('09-tooltip', 'Tooltip: name, shortcut and a one-line hint');
$('[data-tool="polygon"]').dispatchEvent(new w.MouseEvent('mouseout', { bubbles: true }));
($('.ribbon-tab[data-group="Modify"]')).click(); M.runCommand('fillet');
paintShell('10-ribbon-modify', 'Modify tab · Fillet active with its Radius option');
M.runCommand('select'); ($('.ribbon-tab[data-group="Sketch"]')).click();
key(d.body, '/'); const pin = $('.palette-input') as HTMLInputElement; pin.value = 'dim'; pin.dispatchEvent(new w.Event('input'));
paintShell('11-command-search', 'Command search (/ or Ctrl+K): type "dim"');
key(pin, 'Escape');
const mid = at(80, 90); ptr('pointerdown', mid, 2); ptr('pointerup', mid, 2);
paintShell('12-context-menu', 'Right-click a line: constraints, construction, modify');
key(d, 'Escape');
key(d.body, '?');
paintShell('13-cheatsheet', 'Shortcut sheet (?)');
key(d.body, 'Escape');
process.exit(0);

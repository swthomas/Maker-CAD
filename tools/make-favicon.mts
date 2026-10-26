/** public/favicon.svg → public/favicon.ico (16/32/48 px PNG entries). Writes only to public/. */
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { readFileSync, writeFileSync } from 'node:fs';
const img = await loadImage(readFileSync('public/favicon.svg'));
const pngs = [16, 32, 48].map((n) => { const c = createCanvas(n, n); c.getContext('2d').drawImage(img, 0, 0, n, n); return { n, buf: c.encodeSync('png') }; });
const head = Buffer.alloc(6); head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
let off = 6 + 16 * pngs.length;
const dir = pngs.map(({ n, buf }) => { const e = Buffer.alloc(16); e[0] = n; e[1] = n; e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6); e.writeUInt32LE(buf.length, 8); e.writeUInt32LE(off, 12); off += buf.length; return e; });
writeFileSync('public/favicon.ico', Buffer.concat([head, ...dir, ...pngs.map((p) => p.buf)]));
console.log('wrote public/favicon.ico', off, 'bytes');

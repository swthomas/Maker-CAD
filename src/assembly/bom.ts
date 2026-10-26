/** Live bill of materials: one row per component with its instance count, size and volume. */
import type { Assembly } from './types';

export interface BodyInfo { id: string; name: string; volume: number; bbox: number[] }
export interface BomRow { item: number; partNo: string; name: string; qty: number; material: string; size: string; volumeCm3: number; instances: string[] }

const r1 = (x: number) => Math.round(x * 10) / 10;
export function bomRows(a: Assembly, bodies: BodyInfo[]): BomRow[] {
  const rows: BomRow[] = [];
  a.components.forEach((c) => {
    const inst = a.instances.filter((i) => i.component === c.id);
    if (!inst.length) return;
    const b = bodies.find((x) => x.id === c.body);
    const size = b ? [b.bbox[3] - b.bbox[0], b.bbox[4] - b.bbox[1], b.bbox[5] - b.bbox[2]].map(r1).join(' × ') : '—';
    rows.push({ item: rows.length + 1, partNo: c.partNo ?? `P-${String(rows.length + 1).padStart(3, '0')}`, name: c.name, qty: inst.length, material: c.material ?? '', size, volumeCm3: b ? Math.round(b.volume / 10) / 100 : 0, instances: inst.map((i) => i.name) });
  });
  return rows;
}
const cell = (v: string | number) => { const s = String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function bomCsv(rows: BomRow[]): string {
  const head = ['Item', 'Part number', 'Name', 'Qty', 'Material', 'Size (mm)', 'Volume each (cm³)', 'Total volume (cm³)', 'Instances'];
  const lines = rows.map((r) => [r.item, r.partNo, r.name, r.qty, r.material, r.size, r.volumeCm3, Math.round(r.volumeCm3 * r.qty * 100) / 100, r.instances.join('; ')].map(cell).join(','));
  return [head.map(cell).join(','), ...lines].join('\r\n') + '\r\n';
}

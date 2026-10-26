/** Phase 7: local version history — named snapshots of the whole project kept in browser storage, with restore and
 * compare. Persists in IndexedDB (large quota) with a localStorage fallback; the backend is passed in so node tests run it. */
import type { DocumentState } from './types';

export interface VersionEntry { id: string; name: string; savedAt: string; /** serialized project (maker-cad-project JSON) */ project: string; bytes: number }
/** The old (Phase 7) localStorage key; its versions move into IndexedDB on first load. */
export const VERSIONS_KEY = 'maker-cad.versions.v1';
export const VERSIONS_DB = 'maker-cad';
export const VERSIONS_STORE = 'versions';
type Store = Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>>;

/** Where versions persist. All async, so IndexedDB (large quota) can back it. */
export interface VersionBackend { kind: string; load(): Promise<VersionEntry[]>; put(e: VersionEntry): Promise<void>; del(id: string): Promise<void> }

const FULL = 'Browser storage is full — delete some older versions (or save the project to a file) and try again.';
const isQuota = (e: unknown) => /quota/i.test(String((e as Error)?.name ?? '') + String((e as Error)?.message ?? e));

/** localStorage-style backend (fallback when IndexedDB is unavailable, and for the node tests). */
export function storageBackend(st: Store, key = VERSIONS_KEY): VersionBackend {
  const read = (): VersionEntry[] => { try { const v = JSON.parse(st.getItem(key) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  const write = (l: VersionEntry[]) => { try { st.setItem(key, JSON.stringify(l)); } catch { throw new Error(FULL); } };
  return { kind: 'localStorage', load: async () => read(), put: async (e) => write([e, ...read().filter((x) => x.id !== e.id)]), del: async (id) => write(read().filter((x) => x.id !== id)) };
}
export function memoryBackend(): VersionBackend {
  const m = new Map<string, VersionEntry>();
  return { kind: 'memory', load: async () => [...m.values()], put: async (e) => void m.set(e.id, e), del: async (id) => void m.delete(id) };
}

const req = <T>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
/** IndexedDB backend: one object store keyed by id. Versions left in localStorage by the first Phase 7 build are
 * copied in once and the old key is removed only after the copy committed. */
export function idbBackend(idb: IDBFactory, legacy?: Store | null, dbName = VERSIONS_DB): VersionBackend {
  let db: Promise<IDBDatabase> | null = null;
  const open = () => (db ??= new Promise<IDBDatabase>((res, rej) => {
    const r = idb.open(dbName, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(VERSIONS_STORE)) r.result.createObjectStore(VERSIONS_STORE, { keyPath: 'id' }); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error('Version history is open in another tab that blocks the upgrade.'));
  }));
  const tx = async (mode: IDBTransactionMode, fn: (s: IDBObjectStore) => void) => {
    const d = await open();
    await new Promise<void>((res, rej) => {
      const t = d.transaction(VERSIONS_STORE, mode); fn(t.objectStore(VERSIONS_STORE));
      t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error ?? new Error('aborted'));
    }).catch((e) => { throw isQuota(e) ? new Error(FULL) : e; });
  };
  return {
    kind: 'indexedDB',
    async load() {
      const old = legacy ? (() => { try { const v = JSON.parse(legacy.getItem(VERSIONS_KEY) ?? 'null'); return Array.isArray(v) ? v as VersionEntry[] : null; } catch { return null; } })() : null;
      if (old?.length) { await tx('readwrite', (s) => { for (const e of old) s.put(e); }); legacy?.removeItem?.(VERSIONS_KEY); }
      const d = await open();
      return req(d.transaction(VERSIONS_STORE, 'readonly').objectStore(VERSIONS_STORE).getAll() as IDBRequest<VersionEntry[]>);
    },
    put: (e) => tx('readwrite', (s) => void s.put(e)),
    del: (id) => tx('readwrite', (s) => void s.delete(id)),
  };
}

/** Version history. list()/get() read an in-memory copy (newest first) so the UI stays synchronous; save / remove /
 * rename update it at once and persist in the background. A failed write (e.g. storage full) is rolled back and
 * reported through onError; flush() waits for pending writes. */
export class VersionStore {
  readonly backend: VersionBackend;
  readonly ready: Promise<void>;
  onError: (msg: string) => void = () => {};
  onLoad: () => void = () => {};
  private cache: VersionEntry[] = [];
  private pending: Promise<unknown> = Promise.resolve();
  constructor(backend: VersionBackend | Store | null) {
    this.backend = !backend ? memoryBackend() : 'load' in backend ? backend : storageBackend(backend);
    this.ready = this.backend.load().then((l) => { this.cache = this.sort([...l, ...this.cache.filter((c) => !l.some((x) => x.id === c.id))]); this.onLoad(); }, (e) => this.onError(`Couldn't read version history: ${(e as Error).message}`));
  }
  private sort(l: VersionEntry[]): VersionEntry[] { return l.sort((a, b) => (a.savedAt < b.savedAt ? 1 : a.savedAt > b.savedAt ? -1 : 0)); }
  private persist(op: () => Promise<void>, undo: () => void): Promise<void> {
    const p = this.pending.then(() => this.ready).then(op).catch((e) => { undo(); this.onError((e as Error).message || FULL); throw e; });
    this.pending = p.catch(() => undefined);
    return p;
  }
  /** Wait for every pending write (rejects with the first failure since the last flush, if any). */
  async flush(): Promise<void> { await this.ready; await this.pending; }
  list(): VersionEntry[] { return this.cache.slice(); }
  get(id: string): VersionEntry | undefined { return this.cache.find((v) => v.id === id); }
  save(name: string, project: string, now = new Date()): VersionEntry {
    const nm = name.trim();
    if (!nm) throw new Error('Give the version a name, e.g. “before fillets”.');
    const e: VersionEntry = { id: `v${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 5)}`, name: nm.slice(0, 80), savedAt: now.toISOString(), project, bytes: project.length };
    this.cache = this.sort([e, ...this.cache]);
    void this.persist(() => this.backend.put(e), () => { this.cache = this.cache.filter((x) => x.id !== e.id); }).catch(() => undefined);
    return e;
  }
  remove(id: string): void {
    const old = this.get(id); if (!old) return;
    this.cache = this.cache.filter((v) => v.id !== id);
    void this.persist(() => this.backend.del(id), () => { this.cache = this.sort([old, ...this.cache]); }).catch(() => undefined);
  }
  rename(id: string, name: string): void {
    if (!name.trim()) throw new Error('A version needs a name.');
    const old = this.get(id); if (!old) return;
    const next = { ...old, name: name.trim().slice(0, 80) };
    this.cache = this.cache.map((v) => (v.id === id ? next : v));
    void this.persist(() => this.backend.put(next), () => { this.cache = this.cache.map((v) => (v.id === id ? old : v)); }).catch(() => undefined);
  }
}

export interface DiffLine { area: string; change: 'added' | 'removed' | 'changed'; text: string }
/** What changed going from `a` (older) to `b` (newer), in plain words, grouped by area. */
export function compareDocs(a: DocumentState, b: DocumentState): DiffLine[] {
  const out: DiffLine[] = [];
  const byId = <T extends { id: string }>(area: string, A: T[], B: T[], label: (x: T) => string) => {
    const am = new Map(A.map((x) => [x.id, x])), bm = new Map(B.map((x) => [x.id, x]));
    for (const x of B) if (!am.has(x.id)) out.push({ area, change: 'added', text: label(x) });
    for (const x of A) if (!bm.has(x.id)) out.push({ area, change: 'removed', text: label(x) });
    for (const x of B) { const o = am.get(x.id); if (o && JSON.stringify(o) !== JSON.stringify(x)) out.push({ area, change: 'changed', text: label(o) === label(x) ? label(x) : `${label(o)} → ${label(x)}` }); }
  };
  byId('Sketch', a.shapes, b.shapes, (s) => `${s.kind} ${s.id}`);
  const ca = a.constraints?.length ?? 0, cb = b.constraints?.length ?? 0;
  if (ca !== cb) out.push({ area: 'Sketch', change: cb > ca ? 'added' : 'removed', text: `${Math.abs(cb - ca)} constraint${Math.abs(cb - ca) === 1 ? '' : 's'} (${ca} → ${cb})` });
  byId('Timeline', a.timeline?.features ?? [], b.timeline?.features ?? [], (f) => `${f.name} (${f.type})`);
  const pa = a.timeline?.params ?? {}, pb = b.timeline?.params ?? {};
  for (const k of new Set([...Object.keys(pa), ...Object.keys(pb)])) if (pa[k] !== pb[k]) out.push({ area: 'Parameters', change: !(k in pa) ? 'added' : !(k in pb) ? 'removed' : 'changed', text: `${k}: ${pa[k] ?? '—'} → ${pb[k] ?? '—'}` });
  byId('Assembly', a.assembly?.components ?? [], b.assembly?.components ?? [], (c) => `component ${c.name}`);
  byId('Assembly', a.assembly?.instances ?? [], b.assembly?.instances ?? [], (i) => `instance ${i.name}`);
  byId('Assembly', a.assembly?.joints ?? [], b.assembly?.joints ?? [], (j) => `joint ${j.name}`);
  byId('Drawings', a.drawing?.sheets ?? [], b.drawing?.sheets ?? [], (s) => `sheet ${s.title ?? s.id} (${s.size})`);
  byId('Sheet metal', a.sheetMetal ?? [], b.sheetMetal ?? [], (p) => `${p.name} (${p.flanges.length} flange${p.flanges.length === 1 ? '' : 's'}, ${p.bends.length} bend${p.bends.length === 1 ? '' : 's'})`);
  byId('Meshes', a.meshes ?? [], b.meshes ?? [], (m) => `${m.name} (${m.tris} triangles)`);
  byId('3D parts', a.parts ?? [], b.parts ?? [], (p) => `${p.name ?? p.id}`);
  const ma = a.materials ?? {}, mb = b.materials ?? {};
  for (const k of new Set([...Object.keys(ma), ...Object.keys(mb)])) if (ma[k] !== mb[k]) out.push({ area: 'Materials', change: !(k in ma) ? 'added' : !(k in mb) ? 'removed' : 'changed', text: `${k}: ${ma[k] ?? '—'} → ${mb[k] ?? '—'}` });
  if (JSON.stringify(a.inspect ?? null) !== JSON.stringify(b.inspect ?? null)) out.push({ area: 'Inspect', change: 'changed', text: 'section / overlay settings' });
  return out;
}

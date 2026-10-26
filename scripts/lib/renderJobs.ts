/**
 * Photoreal render jobs (node side): one Blender / Cycles process at a time, queued, with progress parsed from its
 * output, a per-job folder and a render-time log. Used by the dev-server plugin (/__render/…) and tools/photoreal.mts.
 * Job folders live under media-dev/render-jobs/ (never media/).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSettings, frameCount, jobSpec, parseProgress, type RenderSettings } from '../../src/render/job.ts';
import { readGLB } from '../../src/render/gltf.ts';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const JOBS_DIR = process.env.MAKER_RENDER_JOBS ?? join(repo, 'media-dev/render-jobs');
export const HDRI_DIR = process.env.MAKER_HDRI_DIR ?? '/workspace/tools/hdri';
export const SCRIPT = join(repo, 'tools/blender/photoreal.py');
export function findBlender(): string | null {
  if (process.env.MAKER_BLENDER) return process.env.MAKER_BLENDER;
  const base = '/workspace/tools';
  if (!existsSync(base)) return null;
  const d = readdirSync(base).filter((x) => /^blender-\d/.test(x)).sort().reverse()[0];
  return d && existsSync(join(base, d, 'blender')) ? join(base, d, 'blender') : null;
}

export type JobState = 'queued' | 'running' | 'encoding' | 'done' | 'error' | 'cancelled';
export interface JobStatus {
  id: string; name: string; state: JobState; settings: RenderSettings;
  createdAt: string; startedAt?: string; finishedAt?: string;
  /** 0–1 overall */
  progress: number; frame: number; frames: number; sample: number; samples: number; phase: string;
  elapsedMs: number; etaMs?: number;
  outputs: string[]; error?: string; log: string[];
  /** process that runs it (a CLI render and the dev server share the jobs folder) */
  owner?: number;
  timing?: { seconds: number; frameSeconds: number[]; samples: number; width: number; height: number; frames: number; blender: string; threads: number };
}

const LIVE: JobState[] = ['queued', 'running', 'encoding'];
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; } };

export class RenderQueue {
  private jobs = new Map<string, JobStatus>();
  private procs = new Map<string, ChildProcess>();
  private queue: string[] = [];
  private running: string | null = null;
  readonly dir: string;
  private blender: () => string | null;
  private onUpdate: (j: JobStatus) => void;
  constructor(opts: { dir?: string; blender?: () => string | null; onUpdate?: (j: JobStatus) => void } = {}) {
    this.dir = opts.dir ?? JOBS_DIR; this.blender = opts.blender ?? findBlender; this.onUpdate = opts.onUpdate ?? (() => {});
    mkdirSync(this.dir, { recursive: true });
    this.scan();
  }
  /** Jobs on disk: after a restart, and jobs started by another process (tools/photoreal.mts). A live job whose
   * owner process is gone is reported as interrupted; one whose owner is still running is followed from its file. */
  private scan(): void {
    for (const id of readdirSync(this.dir)) {
      const mine = this.jobs.get(id);
      if (mine && (mine.owner === process.pid || !LIVE.includes(mine.state))) continue;
      const f = join(this.dir, id, 'status.json');
      if (!existsSync(f)) continue;
      try {
        const j = JSON.parse(readFileSync(f, 'utf8')) as JobStatus;
        if (LIVE.includes(j.state) && !(j.owner && j.owner !== process.pid && alive(j.owner))) { j.state = 'error'; j.error = 'Interrupted (the server restarted). Re-run it: finished frames are kept.'; }
        this.jobs.set(id, j);
      } catch { /* skip (partly written) */ }
    }
  }
  list(): JobStatus[] { this.scan(); return [...this.jobs.values()].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)); }
  get(id: string): JobStatus | undefined { const j = this.jobs.get(id); if (!j || (j.owner !== process.pid && LIVE.includes(j.state))) this.scan(); return this.jobs.get(id); }
  jobDir(id: string): string { if (!/^[a-z0-9-]+$/i.test(id)) throw new Error('bad job id'); return join(this.dir, id); }
  /** Submit a scene (.glb bytes) with settings. Returns the job (queued, or running if idle). */
  submit(glb: Uint8Array, settings: Partial<RenderSettings>, id = `${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}-${Math.random().toString(36).slice(2, 6)}`): JobStatus {
    const s = checkSettings(settings);
    readGLB(glb); // throws on a bad upload
    const dir = this.jobDir(id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'scene.glb'), glb);
    writeFileSync(join(dir, 'job.json'), JSON.stringify(jobSpec(s, HDRI_DIR), null, 1));
    const j: JobStatus = { id, name: s.name, state: 'queued', settings: s, createdAt: new Date().toISOString(), progress: 0, frame: 0, frames: frameCount(s), sample: 0, samples: s.samples, phase: 'queued', elapsedMs: 0, outputs: [], log: [], owner: process.pid };
    this.jobs.set(id, j); this.save(j);
    this.queue.push(id);
    this.pump();
    return j;
  }
  cancel(id: string): boolean {
    const j = this.jobs.get(id); if (!j) return false;
    if (j.state === 'queued') { this.queue = this.queue.filter((q) => q !== id); j.state = 'cancelled'; this.save(j); return true; }
    const p = this.procs.get(id);
    if (p && (j.state === 'running' || j.state === 'encoding')) { j.state = 'cancelled'; p.kill('SIGTERM'); this.save(j); return true; }
    return false;
  }
  /** Resolves when the job ends (CLI / tests). */
  wait(id: string, pollMs = 500): Promise<JobStatus> {
    return new Promise((res) => { const t = setInterval(() => { const j = this.jobs.get(id)!; if (['done', 'error', 'cancelled'].includes(j.state)) { clearInterval(t); res(j); } }, pollMs); });
  }
  private save(j: JobStatus): void {
    try { writeFileSync(join(this.jobDir(j.id), 'status.json'), JSON.stringify(j, null, 1)); } catch { /* dir gone */ }
    this.onUpdate(j);
  }
  private pump(): void {
    if (this.running || !this.queue.length) return;
    const id = this.queue.shift()!;
    this.start(id);
  }
  private start(id: string): void {
    const j = this.jobs.get(id)!, dir = this.jobDir(id);
    const bl = this.blender();
    if (!bl) { j.state = 'error'; j.error = 'Blender is not installed on this machine (see docs/photoreal.md).'; this.save(j); return this.pump(); }
    this.running = id;
    j.state = 'running'; j.startedAt = new Date().toISOString(); j.phase = 'starting Blender';
    const t0 = Date.now();
    const args = ['-b', '--factory-startup', '-noaudio', '-P', SCRIPT, '--', '--glb', join(dir, 'scene.glb'), '--spec', join(dir, 'job.json'), '--out', dir];
    const p = spawn(bl, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    this.procs.set(id, p);
    const logf = join(dir, 'blender.log');
    let buf = '', lastSave = 0, doneFrames = 0;
    const tail: string[] = [];
    const onLine = (line: string) => {
      appendFileSync(logf, line + '\n');
      if (line.trim()) { tail.push(line); if (tail.length > 40) tail.shift(); }
      const pr = parseProgress(line);
      if (!pr) return;
      if (pr.sample !== undefined) { j.sample = pr.sample; j.samples = pr.samples!; }
      if (pr.phase) j.phase = pr.phase;
      if (/^MAKER frame-done/.test(line)) doneFrames++;
      if (/^MAKER skip-existing/.test(line)) doneFrames++;
      if (/^MAKER render-start/.test(line)) { const m = /render-start (\d+) (\d+)/.exec(line); if (m) j.frames = +m[2] - +m[1] + 1; }
      j.frame = Math.min(j.frames, doneFrames + 1);
      const within = j.samples ? j.sample / j.samples : 0;
      j.progress = Math.min(0.99, (doneFrames + within) / j.frames);
      j.elapsedMs = Date.now() - t0;
      if (j.progress > 0.02) j.etaMs = (j.elapsedMs / j.progress) * (1 - j.progress);
      j.log = [...j.log, line].slice(-12);
      if (Date.now() - lastSave > 700) { lastSave = Date.now(); this.save(j); }
    };
    const feed = (d: Buffer) => { buf += d.toString(); let i; while ((i = buf.indexOf('\n')) >= 0) { onLine(buf.slice(0, i).replace(/\r/g, '')); buf = buf.slice(i + 1); } };
    p.stdout!.on('data', feed); p.stderr!.on('data', feed);
    p.on('close', async (code) => {
      this.procs.delete(id);
      j.elapsedMs = Date.now() - t0;
      if (j.state === 'cancelled') { this.finish(j, t0); return; }
      if (code !== 0) { j.state = 'error'; j.error = `Blender exited with code ${code}: ${tail.filter((l) => /Error|Traceback|error/.test(l)).slice(-3).join(' · ') || tail.slice(-2).join(' · ')}`; this.finish(j, t0); return; }
      try { j.timing = JSON.parse(readFileSync(join(dir, 'timing.json'), 'utf8')); } catch { /* old script */ }
      if (j.settings.mode === 'still') j.outputs = [`${j.settings.name}.png`];
      else {
        j.state = 'encoding'; j.phase = 'encoding video'; this.save(j);
        try { j.outputs = await encode(dir, j.settings.name, j.settings.fps); } catch (e) { j.state = 'error'; j.error = `ffmpeg: ${(e as Error).message}`; this.finish(j, t0); return; }
      }
      j.state = 'done'; j.progress = 1; j.phase = 'done'; this.finish(j, t0);
    });
  }
  private finish(j: JobStatus, t0: number): void {
    j.finishedAt = new Date().toISOString(); j.elapsedMs = Date.now() - t0; j.etaMs = 0;
    this.save(j);
    const fs = j.timing?.frameSeconds ?? [];
    appendFileSync(join(this.dir, 'render-log.jsonl'), JSON.stringify({ id: j.id, name: j.name, state: j.state, mode: j.settings.mode, camera: j.settings.camera, lighting: j.settings.lighting, width: j.settings.width, height: j.settings.height, samples: j.settings.samples, denoise: j.settings.denoise, frames: j.frames, totalSeconds: +(j.elapsedMs / 1000).toFixed(1), secondsPerFrame: fs.length ? +(fs.reduce((a, b) => a + b, 0) / fs.length).toFixed(1) : null, machine: machine(), at: j.finishedAt }) + '\n');
    this.running = null;
    this.pump();
  }
}
export const machine = () => `${cpus().length}× ${cpus()[0]?.model ?? 'CPU'} · ${(totalmem() / 2 ** 30).toFixed(0)} GB`;

/** Frames → MP4 (H.264, yuv420p, faststart) with ffmpeg; returns output names. */
export function encode(dir: string, name: string, fps: number): Promise<string[]> {
  return new Promise((res, rej) => {
    const frames = readdirSync(join(dir, 'frames')).filter((f) => f.endsWith('.png')).sort();
    if (!frames.length) return rej(new Error('no frames rendered'));
    const first = +frames[0].slice(0, 4);
    const p = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-start_number', String(first), '-i', join(dir, 'frames/%04d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'slow', '-movflags', '+faststart', join(dir, `${name}.mp4`)], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = ''; p.stderr!.on('data', (d) => { err += d; });
    p.on('error', rej);
    p.on('close', (c) => (c === 0 ? res([`${name}.mp4`, `frames/${frames[Math.floor(frames.length / 2)]}`]) : rej(new Error(err.trim() || `exit ${c}`))));
  });
}
/** Safe path of a job output for the HTTP server (no escaping the job folder). */
export function outputPath(q: RenderQueue, id: string, file: string): string | null {
  if (!/^[\w./-]+$/.test(file) || file.includes('..')) return null;
  const p = join(q.jobDir(id), file);
  return existsSync(p) && statSync(p).isFile() ? p : null;
}

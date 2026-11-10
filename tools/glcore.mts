/**
 * Minimal headless WebGL1 renderer (headless-gl) for stills/video — three.js r186 needs WebGL2, which headless-gl lacks,
 * so three is used only for geometry + matrices. Supersampled 2×, downscaled by ffmpeg.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as THREE from 'three';

/** gl native addon: RENDER_DEPS, else /tmp/render-deps (Gauge/QA), else tmpdir()/render-deps */
const renderDepsPkg = (() => {
  const cands = [
    process.env.RENDER_DEPS && join(process.env.RENDER_DEPS, 'package.json'),
    '/tmp/render-deps/package.json',
    join(tmpdir(), 'render-deps/package.json'),
  ].filter(Boolean) as string[];
  const hit = cands.find((p) => existsSync(p));
  return hit ?? cands[cands.length - 1];
})();
const require = createRequire(renderDepsPkg);
const createGL = require('gl') as (w: number, h: number, o?: object) => WebGLRenderingContext & { getExtension(n: string): unknown; destroy?: () => void };

export type Mat = 'oak' | 'dark' | 'steel' | 'pad' | 'leather' | 'plain' | 'stl';
export const MAT_ID: Record<Mat, number> = { oak: 0, dark: 1, steel: 2, pad: 3, leather: 4, plain: 5, stl: 6 };
const MAT_COLOR: Record<Mat, [number, number, number]> = {
  oak: [0.62, 0.42, 0.2],
  dark: [0.25, 0.13, 0.06],
  steel: [0.24, 0.26, 0.28],
  pad: [0.28, 0.1, 0.07],
  leather: [0.16, 0.07, 0.035],
  plain: [0.36, 0.52, 0.4],
  stl: [0.3, 0.34, 0.4],
};

export interface MeshIn {
  geometry: THREE.BufferGeometry;
  matrix: THREE.Matrix4;
  mat: Mat;
  color?: [number, number, number];
  edges?: boolean;
}

const VS = `
attribute vec3 aPos; attribute vec3 aNormal; attribute vec3 aColor; attribute vec2 aGrain; attribute float aMat;
uniform mat4 uVP; uniform float uShadow;
varying vec3 vN; varying vec3 vW; varying vec3 vC; varying vec2 vG; varying float vM;
void main(){ vN=aNormal; vW=aPos; vC=aColor; vG=aGrain; vM=aMat; gl_Position=uVP*vec4(aPos,1.0); }`;
const FS = `
precision highp float;
varying vec3 vN; varying vec3 vW; varying vec3 vC; varying vec2 vG; varying float vM;
uniform vec3 uEye; uniform vec3 uL1; uniform vec3 uL2; uniform float uMode; uniform vec4 uFlat;
void main(){
  if (uMode > 0.5) { gl_FragColor = uFlat; return; }
  vec3 n = normalize(vN);
  vec3 base = vC;
  if (vM < 1.5) { // wood grain: ray-fleck stripes along the part's long axis
    float g = sin(vG.y*0.9 + 2.2*sin(vG.x*0.011 + vG.y*0.07));
    float fine = sin(vG.y*3.7 + vG.x*0.004);
    base *= 0.86 + 0.11*g + 0.05*fine;
  }
  vec3 V = normalize(uEye - vW);
  float hemi = 0.5 + 0.5*n.y;
  vec3 amb = mix(vec3(0.16,0.14,0.12), vec3(0.46,0.47,0.5), hemi);
  float d1 = max(dot(n, uL1), 0.0), d2 = max(dot(n, uL2), 0.0);
  vec3 col = base*(amb + vec3(1.05,0.98,0.9)*d1 + vec3(0.32,0.38,0.46)*d2);
  float shin = (vM > 1.5 && vM < 2.5) ? 48.0 : (vM > 5.5 ? 32.0 : 14.0);
  float ks = (vM > 1.5 && vM < 2.5) ? 0.55 : (vM > 5.5 ? 0.25 : 0.07);
  vec3 H = normalize(uL1 + V);
  col += ks*pow(max(dot(n,H),0.0), shin)*vec3(1.0);
  gl_FragColor = vec4(pow(col, vec3(1.0/2.2)), 1.0);
}`;

export interface Camera {
  eye: THREE.Vector3;
  target: THREE.Vector3;
  fov: number;
  up?: THREE.Vector3;
}

export class GLRenderer {
  readonly W: number;
  readonly H: number;
  readonly ss: number;
  private gl: ReturnType<typeof createGL>;
  private prog: WebGLProgram;
  private buf: Record<string, WebGLBuffer> = {};
  private nTris = 0;
  private edgeBuf: WebGLBuffer | null = null;
  private nEdge = 0;
  private shadowBuf: WebGLBuffer | null = null;
  private nShadow = 0;
  private gridBuf: WebGLBuffer;
  private nGrid = 0;
  private floorBuf: WebGLBuffer;
  readonly L1 = new THREE.Vector3(0.45, 1.0, 0.55).normalize();
  readonly L2 = new THREE.Vector3(-0.8, 0.4, -0.35).normalize();
  bg: [number, number, number] = [0.07, 0.08, 0.1];
  showFloor = true;
  vp = new THREE.Matrix4();

  constructor(W: number, H: number, ss = 2) {
    this.W = W;
    this.H = H;
    this.ss = ss;
    const gl = createGL(W * ss, H * ss, { antialias: false, preserveDrawingBuffer: true, stencil: true });
    if (!gl) throw new Error('headless-gl context failed');
    this.gl = gl;
    if (!gl.getExtension('OES_element_index_uint')) console.warn('no uint index ext (not needed)');
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
    this.prog = p;
    gl.useProgram(p);
    for (const k of ['pos', 'nrm', 'col', 'grn', 'mat']) this.buf[k] = gl.createBuffer()!;
    // Floor grid (100 mm), 2400 square.
    const g: number[] = [];
    for (let i = -12; i <= 12; i++) {
      const v = i * 100;
      g.push(v, 0.3, -1200, v, 0.3, 1200, -1200, 0.3, v, 1200, 0.3, v);
    }
    this.nGrid = g.length / 3;
    this.gridBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.gridBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(g), gl.STATIC_DRAW);
    this.floorBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.floorBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1200, 0, -1200, 1200, 0, -1200, 1200, 0, 1200, -1200, 0, -1200, 1200, 0, 1200, -1200, 0, 1200]), gl.STATIC_DRAW);
  }

  /** Upload a scene (world-space triangles with per-vertex attributes, box edges, projected shadow). */
  setScene(meshes: MeshIn[]): void {
    const P: number[] = [], N: number[] = [], C: number[] = [], G: number[] = [], M: number[] = [], E: number[] = [], S: number[] = [];
    const a = new THREE.Vector3(), nrm = new THREE.Vector3(), la = new THREE.Vector3();
    const L = this.L1;
    for (const m of meshes) {
      const geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry;
      if (!geo.getAttribute('normal')) geo.computeVertexNormals();
      const pos = geo.getAttribute('position'), nor = geo.getAttribute('normal');
      const nm = new THREE.Matrix3().getNormalMatrix(m.matrix);
      geo.computeBoundingBox();
      const size = geo.boundingBox!.getSize(new THREE.Vector3());
      const axes = [size.x, size.y, size.z];
      const long = axes.indexOf(Math.max(...axes));
      const col = m.color ?? MAT_COLOR[m.mat];
      for (let i = 0; i < pos.count; i++) {
        la.fromBufferAttribute(pos, i);
        a.copy(la).applyMatrix4(m.matrix);
        nrm.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
        P.push(a.x, a.y, a.z);
        N.push(nrm.x, nrm.y, nrm.z);
        C.push(...col);
        const lv = [la.x, la.y, la.z];
        const o = [0, 1, 2].filter((k) => k !== long);
        G.push(lv[long], lv[o[0]] * 0.7 + lv[o[1]] * 0.45);
        M.push(MAT_ID[m.mat]);
        // planar shadow onto y=0.2 along the key light
        S.push(a.x - (L.x * a.y) / L.y, 0.2, a.z - (L.z * a.y) / L.y);
      }
      if (m.edges !== false) {
        const eg = new THREE.EdgesGeometry(m.geometry, 30);
        const ep = eg.getAttribute('position');
        for (let i = 0; i < ep.count; i++) {
          a.fromBufferAttribute(ep, i).applyMatrix4(m.matrix);
          E.push(a.x, a.y, a.z);
        }
      }
    }
    const gl = this.gl;
    const up = (k: string, arr: number[]) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buf[k]);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.DYNAMIC_DRAW);
    };
    up('pos', P); up('nrm', N); up('col', C); up('grn', G); up('mat', M);
    this.nTris = P.length / 9;
    this.edgeBuf ??= gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(E), gl.DYNAMIC_DRAW);
    this.nEdge = E.length / 3;
    this.shadowBuf ??= gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.shadowBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(S), gl.DYNAMIC_DRAW);
    this.nShadow = S.length / 3;
  }

  get triangleCount(): number {
    return this.nTris;
  }

  private attr(name: string, buf: WebGLBuffer | null, size: number): void {
    const gl = this.gl;
    const loc = gl.getAttribLocation(this.prog, name);
    if (loc < 0) return;
    if (!buf) {
      gl.disableVertexAttribArray(loc);
      return;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
  }
  private flat(rgba: [number, number, number, number]): void {
    const gl = this.gl;
    gl.uniform1f(gl.getUniformLocation(this.prog, 'uMode'), 1);
    gl.uniform4fv(gl.getUniformLocation(this.prog, 'uFlat'), rgba);
    for (const n of ['aNormal', 'aColor', 'aGrain', 'aMat']) this.attr(n, null, 1);
  }

  /** Render one frame; returns RGBA (top row first) at supersampled size. */
  render(cam: Camera): Uint8Array {
    const gl = this.gl;
    const w = this.W * this.ss, h = this.H * this.ss;
    const camera = new THREE.PerspectiveCamera(cam.fov, this.W / this.H, 20, 20000);
    camera.position.copy(cam.eye);
    if (cam.up) camera.up.copy(cam.up);
    camera.lookAt(cam.target);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    gl.viewport(0, 0, w, h);
    gl.clearColor(...this.bg, 1);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.useProgram(this.prog);
    gl.uniformMatrix4fv(gl.getUniformLocation(this.prog, 'uVP'), false, this.vp.elements as unknown as Float32Array);
    gl.uniform3f(gl.getUniformLocation(this.prog, 'uEye'), cam.eye.x, cam.eye.y, cam.eye.z);
    gl.uniform3f(gl.getUniformLocation(this.prog, 'uL1'), this.L1.x, this.L1.y, this.L1.z);
    gl.uniform3f(gl.getUniformLocation(this.prog, 'uL2'), this.L2.x, this.L2.y, this.L2.z);

    if (this.showFloor) {
      this.flat([0.095, 0.108, 0.13, 1]);
      this.attr('aPos', this.floorBuf, 3);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      // shadow: stencil so overlapping triangles darken once
      gl.enable(gl.STENCIL_TEST);
      gl.stencilFunc(gl.EQUAL, 0, 0xff);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      this.flat([0.0, 0.0, 0.0, 0.42]);
      this.attr('aPos', this.shadowBuf, 3);
      gl.drawArrays(gl.TRIANGLES, 0, this.nShadow);
      gl.disable(gl.STENCIL_TEST);
      this.flat([0.25, 0.3, 0.38, 0.55]);
      this.attr('aPos', this.gridBuf, 3);
      gl.drawArrays(gl.LINES, 0, this.nGrid);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    gl.uniform1f(gl.getUniformLocation(this.prog, 'uMode'), 0);
    this.attr('aPos', this.buf.pos, 3);
    this.attr('aNormal', this.buf.nrm, 3);
    this.attr('aColor', this.buf.col, 3);
    this.attr('aGrain', this.buf.grn, 2);
    this.attr('aMat', this.buf.mat, 1);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1, 1);
    gl.drawArrays(gl.TRIANGLES, 0, this.nTris * 3);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    if (this.nEdge) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      this.flat([0.05, 0.035, 0.02, 0.55]);
      this.attr('aPos', this.edgeBuf, 3);
      gl.drawArrays(gl.LINES, 0, this.nEdge);
      gl.disable(gl.BLEND);
    }
    const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const out = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) out.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    return out;
  }

  /** Project a world point to output-pixel coordinates (after downscale). */
  project(p: THREE.Vector3): { x: number; y: number } {
    const v = p.clone().applyMatrix4(this.vp);
    return { x: ((v.x + 1) / 2) * this.W, y: ((1 - v.y) / 2) * this.H };
  }
}

/** Downscale a supersampled RGBA frame to PNG via ffmpeg, optionally overlaying an SVG (output-sized). */
export function writePNG(r: GLRenderer, rgba: Uint8Array, out: string, svgOverlay?: string): void {
  const args = ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${r.W * r.ss}x${r.H * r.ss}`, '-i', 'pipe:0'];
  let filter = `[0:v]scale=${r.W}:${r.H}:flags=lanczos[b]`;
  if (svgOverlay) {
    const svgPath = `${out}.overlay.svg`;
    require('node:fs').writeFileSync(svgPath, svgOverlay);
    args.push('-i', svgPath);
    filter += `;[1:v]scale=${r.W}:${r.H}[o];[b][o]overlay=0:0[c]`;
    args.push('-filter_complex', filter, '-map', '[c]');
  } else args.push('-filter_complex', filter, '-map', '[b]');
  args.push('-frames:v', '1', out);
  const res = spawnSync('ffmpeg', args, { input: Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength), maxBuffer: 1 << 30 });
  if (res.status !== 0) throw new Error(`ffmpeg: ${res.stderr}`);
  if (svgOverlay) require('node:fs').unlinkSync(`${out}.overlay.svg`);
}

/** Streams supersampled frames into an H.264 mp4 (yuv420p). */
export function videoWriter(r: GLRenderer, out: string, fps = 30, extraVf = '') {
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${r.W * r.ss}x${r.H * r.ss}`, '-r', String(fps), '-i', 'pipe:0',
    '-vf', `scale=${r.W}:${r.H}:flags=lanczos${extraVf ? `,${extraVf}` : ''}`, '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  return {
    async frame(rgba: Uint8Array) {
      if (!ff.stdin.write(Buffer.from(rgba.buffer, rgba.byteOffset, rgba.byteLength))) await new Promise((res) => ff.stdin.once('drain', res));
    },
    close: () => new Promise<void>((res, rej) => { ff.on('close', (c) => (c === 0 ? res() : rej(new Error(`ffmpeg exit ${c}`)))); ff.stdin.end(); }),
  };
}

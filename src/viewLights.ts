/** Light rig of the 3D view (three.js world, Y up). Faces seen from below must still read: the hemisphere's ground
 * colour is a warm mid-grey (not near-black) and a soft fill comes from underneath, so a bottom view is lit. */
import * as THREE from 'three';

export interface LightSpec { kind: 'hemi' | 'dir'; sky?: number; ground?: number; color?: number; intensity: number; pos?: [number, number, number] }
export const LIGHTS: LightSpec[] = [
  { kind: 'hemi', sky: 0xf4f0e6, ground: 0x8a8378, intensity: 0.72 },
  { kind: 'dir', color: 0xfff4e5, intensity: 1.35, pos: [700, 1600, 900] },
  { kind: 'dir', color: 0x9eb0c4, intensity: 0.55, pos: [-900, 500, -400] },
  { kind: 'dir', color: 0xe8e2d8, intensity: 0.45, pos: [300, -1400, 600] }, // under-fill: bottom faces
];
export function addLights(scene: THREE.Scene): void {
  for (const l of LIGHTS) {
    if (l.kind === 'hemi') { scene.add(new THREE.HemisphereLight(l.sky, l.ground, l.intensity)); continue; }
    const d = new THREE.DirectionalLight(l.color, l.intensity);
    d.position.set(...l.pos!);
    scene.add(d);
  }
}
/** Diffuse (Lambert) irradiance of the rig on a surface with unit normal n — luminance-weighted, for tests. */
export function irradiance(n: [number, number, number]): number {
  const lum = (c: number) => (0.2126 * ((c >> 16) & 255) + 0.7152 * ((c >> 8) & 255) + 0.0722 * (c & 255)) / 255;
  let e = 0;
  for (const l of LIGHTS) {
    if (l.kind === 'hemi') { const t = (n[1] + 1) / 2; e += l.intensity * (t * lum(l.sky!) + (1 - t) * lum(l.ground!)); continue; }
    const p = l.pos!, len = Math.hypot(...p), c = (n[0] * p[0] + n[1] * p[1] + n[2] * p[2]) / len;
    e += l.intensity * lum(l.color!) * Math.max(0, c);
  }
  return e;
}

/**
 * Which rasteriser headless-gl's ANGLE draws with. Default: the `gl` package as installed (ANGLE's default back end on
 * this box). GL_BACKEND=swiftshader: ANGLE's Vulkan back end on SwiftShader, the CPU rasteriser Chrome uses for WebGL
 * without a GPU (what Gauge's headless runs draw with). ANGLE loads libvulkan.so.1 and vk_swiftshader_icd.json from its
 * own directory, so this makes a copy of the gl package under node_modules/.cache/gl-swiftshader with those two files
 * (plus libvk_swiftshader.so) taken from an installed Chrome / Chromium, and selects it with ANGLE_DEFAULT_PLATFORM.
 * Nothing outside node_modules/.cache is written; with no Chrome / Chromium on the machine, swiftShaderAvailable() is false.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const CHROMES = [process.env.SWIFTSHADER_DIR, '/opt/google/chrome', '/opt/ungoogled-chromium', '/usr/lib/chromium', '/usr/lib/chromium-browser'].filter(Boolean) as string[];
function chromeDir(): string | null {
  for (const d of CHROMES) if (fs.existsSync(path.join(d, 'libvk_swiftshader.so')) && fs.existsSync(path.join(d, 'libvulkan.so.1'))) return d;
  return null;
}
export function swiftShaderAvailable(): boolean { return chromeDir() !== null; }
export type Backend = 'default' | 'swiftshader';
export function backend(): Backend { return process.env.GL_BACKEND === 'swiftshader' ? 'swiftshader' : 'default'; }

type CreateGL = (w: number, h: number, o?: Record<string, unknown>) => unknown;
let cached: CreateGL | null = null;
export function createGLFn(): CreateGL {
  if (cached) return cached;
  if (backend() === 'default') return (cached = require('gl') as CreateGL);
  const src = chromeDir();
  if (!src) throw new Error('GL_BACKEND=swiftshader: no Chrome / Chromium with libvk_swiftshader.so found (set SWIFTSHADER_DIR)');
  const glDir = path.dirname(require.resolve('gl/package.json'));
  const dst = path.join(ROOT, 'node_modules/.cache/gl-swiftshader/node_modules/gl'), rel = path.join(dst, 'build/Release');
  const stamp = path.join(dst, '.from');
  const want = `${glDir}|${src}|${fs.statSync(path.join(glDir, 'build/Release/libGLESv2.so')).mtimeMs}`;
  if (!fs.existsSync(stamp) || fs.readFileSync(stamp, 'utf8') !== want) {
    fs.rmSync(dst, { recursive: true, force: true });
    fs.cpSync(glDir, dst, { recursive: true, dereference: true });
    fs.copyFileSync(path.join(src, 'libvk_swiftshader.so'), path.join(rel, 'libvk_swiftshader.so'));
    fs.copyFileSync(path.join(src, 'libvulkan.so.1'), path.join(rel, 'libvulkan.so.1'));
    // Chrome's own ICD file says api 1.0.5, which ANGLE refuses; SwiftShader itself implements Vulkan 1.3
    fs.writeFileSync(path.join(rel, 'vk_swiftshader_icd.json'), JSON.stringify({ file_format_version: '1.0.0', ICD: { library_path: './libvk_swiftshader.so', api_version: '1.3.0' } }));
    fs.writeFileSync(stamp, want);
  }
  process.env.ANGLE_DEFAULT_PLATFORM = 'swiftshader';
  return (cached = require(dst) as CreateGL);
}

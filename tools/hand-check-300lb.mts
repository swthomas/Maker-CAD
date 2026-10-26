/** 300 lb (136 kg, 1334 N) sitter: rerun the rev 6 pin, lock and member checks with scaled loads. */
import { LOADS, LOCK_MAT, jointPinChecks, lockSizing, statics, memberChecks, gasTorque, gravityReturn, chairMassKg } from './hand-check.mts';
import { LEVER_MAX_DEG } from '../src/recliner';
const W = 1334, k = 136 / 100;
const base = { ...LOADS };
LOADS.serviceFoot = Math.round(base.serviceFoot * k); LOADS.serviceBack = Math.round(base.serviceBack * k); LOADS.abuseFoot = W;
const r = (x: number, n = 1) => Math.round(x * 10 ** n) / 10 ** n;
console.log(`# loads: base ${JSON.stringify(base)} → 300 lb ${JSON.stringify(LOADS)}`);
console.log('## pins'); for (const p of jointPinChecks() as any[]) console.log(JSON.stringify(p, (_k, v) => (typeof v === 'number' ? r(v) : v)));
const L = lockSizing();
console.log('## lock', JSON.stringify({ t: L.t, R: r(L.R), Ts: r(L.service.T), Fs: r(L.service.F), Ta: r(L.abuse.T), Fa: r(L.abuse.F), buckling: r(L.pawlBucklingFoS), springTipN: r(L.springTipN) }));
console.log('fosService', JSON.stringify(L.fosService, (_k, v) => (typeof v === 'number' ? r(v, 2) : v)));
console.log('fosAbuse', JSON.stringify(L.fosAbuse, (_k, v) => (typeof v === 'number' ? r(v, 2) : v)));
console.log('rev 7: sector + pawl are .313" A36 (Fy 250) in the model itself; pins derated to McMaster 140 ksi (yield 869 MPa).');
console.log('## member forces (max over travel, both sides summed; per-side = half)');
let mx: Record<string, number> = {}, Tmax = 0;
for (let i = 0; i <= 40; i++) { const d = (LEVER_MAX_DEG * i) / 40; for (const [f, b] of [[LOADS.serviceFoot, LOADS.serviceBack], [LOADS.abuseFoot, LOADS.serviceBack], [LOADS.abuseFoot, 0]]) { const s = statics(d, f, b); for (const [n, v] of Object.entries(s.T)) mx[n] = Math.max(mx[n] ?? 0, Math.abs(v)); for (const [n, v] of Object.entries(s.pin)) mx['pin ' + n] = Math.max(mx['pin ' + n] ?? 0, v); Tmax = Math.max(Tmax, Math.abs(s.shaftTorqueNm)); } }
console.log(JSON.stringify(mx, (_k, v) => (typeof v === 'number' ? r(v, 0) : v)), 'shaft torque max', r(Tmax));
for (const [n, len] of [['drive', 180], ['R', 270], ['fold', 205], ['backLink', 320]] as const) { const c = memberChecks(mx[n] / 2, len, true); console.log(n, 'per side', r(mx[n] / 2, 0), 'N; net stress', r(c.netStress), 'MPa; Euler buckling SF', r(c.bucklingSF, 2)); }
console.log('chair mass kg', r(chairMassKg()), 'return torque upright', r(gasTorque(0) + gravityReturn(0)));

export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export const wrapA = a => { a = (a + Math.PI) % (Math.PI * 2); return (a < 0 ? a + Math.PI * 2 : a) - Math.PI; };
export const dampA = (a, b, k, dt) => a + wrapA(b - a) * (1 - Math.exp(-k * dt));
export function rng(s) { s = (s * 2654435761) >>> 0 || 1; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export const hash = (x, y) => { let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
// tileable value noise, period p
export function tnoise(x, y, p, s = 0, q = p) { const xi = Math.floor(x), yi = Math.floor(y), a = x - xi, b = y - yi, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b), m = i => ((i % p) + p) % p, n = i => ((i % q) + q) % q; const x0 = m(xi), x1 = m(xi + 1), y0 = n(yi) + s * 131, y1 = n(yi + 1) + s * 131; return lerp(lerp(hash(x0, y0), hash(x1, y0), u), lerp(hash(x0, y1), hash(x1, y1), u), v); }
export function tfbm(u, v, p, oct, s = 0) { let a = .5, r = 0, t = 0; for (let i = 0; i < oct; i++) { r += a * tnoise(u * p, v * p, p, s + i); t += a; a *= .55; p *= 2; } return r / t; }
export const MAP = window.MAP;
export const W = MAP.w;
// unpack decimetre int lists into metres
// campus ground from photos: Corson is a wide paved boulevard with plazas at Studenthuset, Zenit and Kårallen
for (const r of MAP.r) if (r.nm === 'Corson') { r.w = 110; r.cy = 0; r.c = 14; r.s = 'paving_stones'; }
for (const [x0, z0, x1, z1, s] of [[-736, 812, -697, 946, 'paving_stones'], [-736, 895, -632, 946, 'paving_stones'], [-726, 424, -701, 506, 'sett'], [-726, 398, -640, 426, 'paving_stones']]) MAP.a.push({ k: 'ped', s, o: [[x0 * 10, z0 * 10, x1 * 10, z0 * 10, x1 * 10, z1 * 10, x0 * 10, z1 * 10]] });
MAP.a.push({ k: 'ped', s: 'paving_stones', o: [[7100, -7365, 7369, -7499, 7314, -7589, 7045, -7450]] }); // yard outside Flamman
const un = p => { const o = new Float32Array(p.length); for (let i = 0; i < p.length; i++) o[i] = p[i] / 10; return o; };
for (const r of MAP.r) { r.p = un(r.p); r.w /= 10; r.bb = bbox(r.p); }
for (const a of MAP.a) { a.o = a.o.map(un); if (a.h) a.h = a.h.map(un); a.bb = a.o.map(bbox).reduce((A, B) => [Math.min(A[0], B[0]), Math.min(A[1], B[1]), Math.max(A[2], B[2]), Math.max(A[3], B[3])]); }
for (const b of MAP.b) { b.p = un(b.p); if (b.h) b.h = b.h.map(un); b.bb = bbox(b.p); }
for (const l of MAP.l) { l.p = un(l.p); l.bb = bbox(l.p); }
for (const l of MAP.rail) { l.p = un(l.p); l.bb = bbox(l.p); }
export function bbox(p) { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); c = Math.max(c, p[i]); b = Math.min(b, p[i + 1]); d = Math.max(d, p[i + 1]); } return [a, b, c, d]; }
export function area(p) { let s = 0; for (let i = 0, n = p.length; i < n; i += 2) { const j = (i + 2) % n; s += p[i] * p[j + 1] - p[j] * p[i + 1]; } return s / 2; }
export function inPoly(p, x, y) { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if ((p[i + 1] > y) !== (p[j + 1] > y) && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; return c; }
export function segDist(px, py, ax, ay, bx, by) { const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? clamp(((px - ax) * dx + (py - ay) * dy) / l) : 0; const x = ax + dx * t, y = ay + dy * t; return { d: Math.hypot(px - x, py - y), t, x, y }; }
export class Grid { // spatial hash of bbox items
  constructor(s) { this.s = s; this.m = new Map(); }
  add(bb, it) { const s = this.s; for (let i = Math.floor(bb[0] / s); i <= Math.floor(bb[2] / s); i++) for (let j = Math.floor(bb[1] / s); j <= Math.floor(bb[3] / s); j++) { const k = i * 73856 + j; let a = this.m.get(k); if (!a) this.m.set(k, a = []); a.push(it); } }
  q(x0, z0, x1, z1, fn) { const s = this.s; { const i = Math.floor(x0 / s), j = Math.floor(z0 / s); if (i === Math.floor(x1 / s) && j === Math.floor(z1 / s)) { const a = this.m.get(i * 73856 + j); if (a) for (const it of a) fn(it); return; } } const seen = new Set(); for (let i = Math.floor(x0 / s); i <= Math.floor(x1 / s); i++) for (let j = Math.floor(z0 / s); j <= Math.floor(z1 / s); j++) { const a = this.m.get(i * 73856 + j); if (a) for (const it of a) if (!seen.has(it)) { seen.add(it); fn(it); } } }
}
export const tick = () => new Promise(r => setTimeout(r, 0));

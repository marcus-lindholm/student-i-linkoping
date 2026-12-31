import * as THREE from 'three';
import { MAP, W, clamp, lerp, smooth, Grid, inPoly, segDist, area, bbox, hash, tnoise } from './util.js';
import { U } from './textures.js'; import { FX, NOISE, liteMat } from './gfx.js'; import { Q } from './quality.js'; import { simplify, setLevels, use } from './lod.js'; import { RW } from './water.js';

// ---------------------------------------------------------------- heightfield (2 m grid from the laser scan)
const S = MAP.dem.s, NX = MAP.dem.nx, NZ = MAP.dem.nz; export const HS = S;
const H = new Float32Array(NX * NZ);
export const waters = []; // {o,h,level,bb}
export const decks = [];
export async function loadHeights() { // deflated differences to the neighbours, low bytes first, then high bytes
  const D = MAP.dem, b = atob(D.d), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); D.d = null;
  const r = new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()), n = NX * NZ, q = new Int32Array(n);
  for (let j = 0, o = 0; j < NZ; j++) for (let i = 0; i < NX; i++, o++) { const z = r[o] | r[o + n] << 8, d = z & 1 ? -(z + 1 >> 1) : z >> 1; q[o] = d + (!i ? (j ? q[o - NX] : 0) : !j ? q[o - 1] : q[o - 1] + q[o - NX] - q[o - NX - 1]); H[o] = q[o] * D.q + D.min; }
}
export function heightAt(x, z) {
  const fx = clamp((x - W.x0) / S, 0, NX - 1.001), fz = clamp((z - W.z0) / S, 0, NZ - 1.001), i = Math.floor(fx), j = Math.floor(fz), a = fx - i, b = fz - j, o = j * NX + i;
  return (H[o] * (1 - a) + H[o + 1] * a) * (1 - b) + (H[o + NX] * (1 - a) + H[o + NX + 1] * a) * b;
}
const deckGrid = new Grid(64);
export function deckAt(x, z, below = 1e9) { // height of the bridge deck here, or null. Each deck counts once, by its nearest stretch, and ends square like the model
  let r = null; deckGrid.q(x, z, x, z, d => { let b = null; const n = d.p.length; for (let i = 0; i + 3 < n; i += 2) { const s = segDist(x, z, d.p[i], d.p[i + 1], d.p[i + 2], d.p[i + 3]); if (s.d < d.w / 2 + .15 && (!b || s.d < b.d)) { b = s; b.i = i; } } if (!b) return; const i = b.i; if (!i && b.t === 0 || i + 4 === n && b.t === 1) { const l = Math.hypot(d.p[i + 2] - d.p[i], d.p[i + 3] - d.p[i + 1]), k = ((x - d.p[i]) * (d.p[i + 2] - d.p[i]) + (z - d.p[i + 1]) * (d.p[i + 3] - d.p[i + 1])) / l; if (k < -.15 || k > l + .15) return; }
    const y = d.y((d.L[i / 2] + b.t * (d.L[i / 2 + 1] - d.L[i / 2])) / d.len); if (y <= below && (r === null || y > r)) r = y; }); return r;
}
// ---- underpasses: the terrain keeps the road on top, the tunnel lies underneath and its mouths are cut out of the ground
export const tunnels = (MAP.tun || []).map((t, id) => { const p = Float32Array.from(t.p, v => v / 10), L = [0]; for (let i = 2; i < p.length; i += 2) L.push(L[L.length - 1] + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1])); const len = L[L.length - 1]; return { id, p, L, len, hw: t.w / 20, e: t.e, f: t.f.map(v => v / 100), c: t.c, bb: bbox(p) }; });
const tunGrid = new Grid(64); for (const t of tunnels) tunGrid.add([t.bb[0] - 6, t.bb[1] - 6, t.bb[2] + 6, t.bb[3] + 6], t);
export const tunFloor = (t, s) => { const n = t.f.length - 1, f = clamp(s / t.len, 0, .99999) * n, i = Math.floor(f); return lerp(t.f[i], t.f[i + 1], f - i); };
export function tunAt(x, z, m = 0) { let r = null; tunGrid.q(x, z, x, z, t => { for (let i = 0; i + 3 < t.p.length; i += 2) { const ax = t.p[i], az = t.p[i + 1], l = t.L[i / 2 + 1] - t.L[i / 2], dx = (t.p[i + 2] - ax) / l, dz = (t.p[i + 3] - az) / l, k = (x - ax) * dx + (z - az) * dz, u = -(x - ax) * dz + (z - az) * dx; if (k < 0 && !(i > 0 && k > -t.hw) || k > l && !(i + 5 < t.p.length && k < l + t.hw) || Math.abs(u) > t.hw + m) continue; const s = t.L[i / 2] + clamp(k, 0, l); const q = Math.abs(u) + Math.max(0, -k, k - l) * 20; if (!r || q < r.q) r = { q, t, s, u, y: tunFloor(t, s), lid: s >= t.e && s <= t.len - t.e }; } }); return r; }
// ground under (x, z). With y: the surface someone at height y stands on, so you can be under a road or on it
export function groundAt(x, z, y) {
  const h = heightAt(x, z), t = tunAt(x, z); let g = t && !t.lid ? t.y : h; if (y === undefined) { const d = deckAt(x, z); return d !== null && d > g ? d : g; }
  if (t && t.lid && y < h - 1.3) return t.y; const d = deckAt(x, z, y + 1.1); return d !== null && d > g ? d : g;
}
export function tunRoof(t, s) { // straight ceiling, everywhere below the road
  if (!t.rf) { const at = (s, u) => { let k = 0; while (k < t.L.length - 2 && s > t.L[k + 1]) k++; const l = t.L[k + 1] - t.L[k], dx = (t.p[k * 2 + 2] - t.p[k * 2]) / l, dz = (t.p[k * 2 + 3] - t.p[k * 2 + 1]) / l, d = s - t.L[k]; return heightAt(t.p[k * 2] + dx * d - dz * u, t.p[k * 2 + 1] + dz * d + dx * u); }; const r = s => Math.min(at(s, 0), at(s, -t.hw), at(s, t.hw)) - .42, a = t.e, b = t.len - t.e, A = r(a), B = r(b); let m = 0; for (let i = 0; i <= 20; i++) m = Math.min(m, r(lerp(a, b, i / 20)) - lerp(A, B, i / 20)); t.rf = [Math.max(A + m, tunFloor(t, a) + 2.15), Math.max(B + m, tunFloor(t, b) + 2.15)]; }
  return lerp(t.rf[0], t.rf[1], clamp((s - t.e) / (t.len - 2 * t.e)));
}
export function ceilAt(x, z, y) { const t = tunAt(x, z); if (t && t.lid && y < heightAt(x, z) - 1.3) return tunRoof(t.t, t.s); const d = deckAt(x, z); return d !== null && d > y + 1.4 && deckAt(x, z, y + 1.1) === null ? d - .65 : 1e9; }
export function waterAt(x, z) { for (const w of waters) if (x > w.bb[0] && x < w.bb[2] && z > w.bb[1] && z < w.bb[3] && inPoly(w.o, x, z) && !(w.h || []).some(h => inPoly(h, x, z))) return w.level; return null; }

export function initHeights() {
  const setD = new Float32Array(NX * NZ).fill(1e9);
  for (const a of MAP.a) if (a.k === 'water') for (const o of a.o) { // the scan sees the water surface: use it as the level
    const bb = bbox(o), A = Math.abs(area(o)), big = A > 8000, B = 6, i0 = clamp(Math.floor((bb[0] - B - W.x0) / S), 0, NX - 1), i1 = clamp(Math.ceil((bb[2] + B - W.x0) / S), 0, NX - 1), j0 = clamp(Math.floor((bb[1] - B - W.z0) / S), 0, NZ - 1), j1 = clamp(Math.ceil((bb[3] + B - W.z0) / S), 0, NZ - 1); if (i0 === i1 || j0 === j1) continue;
    const rings = [o, ...(a.h || [])], g = new Grid(32), ins = [], hs = []; for (const r of rings) for (let i = 0; i < r.length; i += 2) { const k = (i + 2) % r.length, s = [r[i], r[i + 1], r[k], r[k + 1]]; g.add([Math.min(s[0], s[2]), Math.min(s[1], s[3]), Math.max(s[0], s[2]), Math.max(s[1], s[3])], s); }
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = W.x0 + i * S, z = W.z0 + j * S; if (inPoly(o, x, z) && !(a.h || []).some(h => inPoly(h, x, z))) { ins.push(j * NX + i); hs.push(H[j * NX + i]); } }
    if (!hs.length) for (let i = 0; i < o.length; i += 2) hs.push(heightAt(o[i], o[i + 1])); const so = [...hs].sort((p, q) => p - q), level = so[Math.floor(so.length * (hs.length > 40 ? .4 : .2))], vary = ins.length > 40 && so[Math.floor(so.length * .93)] - so[Math.floor(so.length * .07)] > 1.5; // canal with locks: follows the ground
    const w = { o, h: a.h, bb, level, big, vary: vary ? rings.map(r => { const y = []; for (let i = 0; i < r.length; i += 2) { let m = 1e9; for (let q = 0; q < 8; q++) m = Math.min(m, heightAt(r[i] + Math.cos(q * .785) * 3, r[i + 1] + Math.sin(q * .785) * 3)); y.push(m + .05); } return y; }) : null }; waters.push(w);
    const deep = (x, z) => { let d = B; g.q(x - B, z - B, x + B, z + B, s => { d = Math.min(d, segDist(x, z, ...s).d); }); return d; };
    for (const q of ins) { const x = W.x0 + q % NX * S, z = W.z0 + Math.floor(q / NX) * S; H[q] = (vary ? H[q] : level) - .3 - Math.min(1.5, deep(x, z) * .3); setD[q] = -1; }
    if (!vary) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const q = j * NX + i; if (setD[q] < 0) continue; if (H[q] < level + .15 && deep(W.x0 + i * S, W.z0 + j * S) < B) H[q] = level + .15; }
  }
  carveStreams(); gradeRoads();
  // bridges: decks between the banks. Ways that continue each other become one bridge
  const ways = [...MAP.r.filter(r => r.br).map(r => ({ p: Array.from(r.p), w: Math.max(1.6, r.w + (r.c < 14 ? 1 : .5)), k: r.c < 14 ? 0 : 1, r, all: [r] })), ...MAP.rail.filter(r => r.br).map(r => ({ p: Array.from(r.p), w: 4.2, k: 2, r, all: [r] }))]; const same = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < .35, st = w => [w.p[0], w.p[1]], en = w => w.p.slice(-2), flip = w => { const q = []; for (let i = w.p.length - 2; i >= 0; i -= 2) q.push(w.p[i], w.p[i + 1]); w.p = q; };
  for (let again = true; again;) { again = false; for (const a of ways) { if (again) break; const e = en(a), m = ways.filter(b => b !== a && b.k === a.k && (same(st(b), e) || same(en(b), e))); if (m.length !== 1) continue; const b = m[0]; if (!same(st(b), e)) flip(b); const n = b.p.length, u = [e[0] - a.p[a.p.length - 4], e[1] - a.p[a.p.length - 3]], v = [b.p[2] - b.p[0], b.p[3] - b.p[1]]; if ((u[0] * v[0] + u[1] * v[1]) / Math.hypot(...u) / Math.hypot(...v) < .6 || n < 4) continue; a.p.push(...b.p.slice(2)); a.all.push(...b.all); a.w = Math.max(a.w, b.w); ways.splice(ways.indexOf(b), 1); again = true; } }
  for (const wy of ways) {
    const p = wy.p, n = p.length / 2, L = [0]; for (let i = 1; i < n; i++) L.push(L[i - 1] + Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1])); const len = L[n - 1]; if (len < 1.8) continue;
    const ext = len > 14 ? 6 : 3, e = Float32Array.from(p); let dx = p[0] - p[2], dz = p[1] - p[3], q = Math.hypot(dx, dz); e[0] += dx / q * ext; e[1] += dz / q * ext; const m = p.length; dx = p[m - 2] - p[m - 4]; dz = p[m - 1] - p[m - 3]; q = Math.hypot(dx, dz); e[m - 2] += dx / q * ext; e[m - 1] += dz / q * ext;
    const y0 = heightAt(e[0], e[1]), y1 = heightAt(e[m - 2], e[m - 1]); let sag = 0; for (let i = 0; i <= 14; i++) { const t = i / 14 * len; let k = 0; while (k < n - 2 && L[k + 1] < t) k++; const f = (t - L[k]) / (L[k + 1] - L[k]); const x = lerp(p[k * 2], p[k * 2 + 2], f), z = lerp(p[k * 2 + 1], p[k * 2 + 3], f); sag = Math.max(sag, lerp(y0, y1, i / 14) - heightAt(x, z)); }
    if (sag < .5) { // the scan sees a small bridge as solid ground. Leave out the ones inside buildings; open the ground below the others down to what lies beside them
      const c = Math.floor(n / 2) * 2, mx = n > 2 ? p[c] : (p[0] + p[2]) / 2, mz = n > 2 ? p[c + 1] : (p[1] + p[3]) / 2; if (wy.k === 2 || MAP.b.some(b => mx > b.bb[0] && mx < b.bb[2] && mz > b.bb[1] && mz < b.bb[3] && inPoly(b.p, mx, mz))) continue; hollow(p, L, len, wy.w, Math.min(y0, y1)); }
    const L2 = L.map(v => v + ext); L2[0] = 0; L2[n - 1] = len + 2 * ext; const arch = wy.k === 2 ? 0 : Math.min(.6, len * .008); const tot = len + 2 * ext, y = t => lerp(y0, y1, t) + .05 + arch * 4 * t * (1 - t); let lift = 0; // never let the ground come up through the deck
    if (wy.k !== 2) for (let i = 1; i < 24; i++) { const s = i / 24 * tot; let k = 0; while (k < n - 2 && L2[k + 1] < s) k++; const f = (s - L2[k]) / (L2[k + 1] - L2[k]), x = lerp(e[k * 2], e[k * 2 + 2], f), z = lerp(e[k * 2 + 1], e[k * 2 + 3], f), l = L2[k + 1] - L2[k], ox = -(e[k * 2 + 3] - e[k * 2 + 1]) / l * wy.w * .42, oz = (e[k * 2 + 2] - e[k * 2]) / l * wy.w * .42; if (s > ext && s < tot - ext) lift = Math.max(lift, Math.max(heightAt(x, z), heightAt(x + ox, z + oz), heightAt(x - ox, z - oz)) + .06 - y(s / tot)); } lift = Math.min(lift, .8);
    const d = { p: e, w: wy.w, L: L2, len: tot, y: lift > 0 ? t => y(t) + lift * smooth(0, Math.max(ext, 3) / tot, Math.min(t, 1 - t)) : y, r: wy.r, rail: wy.k === 2 };
    for (const r of wy.all) r.dk = 1; decks.push(d); const bb = d.bb = bbox(e); deckGrid.add([bb[0] - 12, bb[1] - 12, bb[2] + 12, bb[3] + 12], d);
  }
  for (const d of decks) if (!d.rail) approach(d);
}
// ---- streams, ditches and the ground around roads and bridges
const nodes = (x0, z0, x1, z1, fn) => { const i0 = clamp(Math.ceil((x0 - W.x0) / S), 0, NX - 1), i1 = clamp(Math.floor((x1 - W.x0) / S), 0, NX - 1), j0 = clamp(Math.ceil((z0 - W.z0) / S), 0, NZ - 1), j1 = clamp(Math.floor((z1 - W.z0) / S), 0, NZ - 1); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * NX + i, W.x0 + i * S, W.z0 + j * S); };
const wayG = new Grid(48), solid = (x, z, m = 0, not) => { let h = false; wayG.q(x, z, x, z, r => { if (h || r.br || r === not) return; const w = r.w / 2 + (r.c < 14 ? 1.4 : .7) + m; for (let k = 0; k + 3 < r.p.length && !h; k += 2) if (segDist(x, z, r.p[k], r.p[k + 1], r.p[k + 2], r.p[k + 3]).d < w) h = true; }); return h; }; // ground that carries a road or path
export const streams = []; const strG = new Grid(48); // { p, y: water level per point, hw: half width }
export const nearStream = (x, z, m = 1) => { let h = false; strG.q(x, z, x, z, s => { if (!h) for (let k = 0; k + 3 < s.p.length && !h; k += 2) if (segDist(x, z, s.p[k], s.p[k + 1], s.p[k + 2], s.p[k + 3]).d < s.hw + m) h = true; }); return h; };
const crossing = (ax, az, bx, bz, p) => { for (let i = 0; i + 3 < p.length; i += 2) { const cx = p[i], cz = p[i + 1], ex = p[i + 2] - cx, ez = p[i + 3] - cz, D = (bx - ax) * ez - (bz - az) * ex; if (Math.abs(D) < 1e-9) continue; const t = ((cx - ax) * ez - (cz - az) * ex) / D, u = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / D; if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return true; } return false; };
function carveStreams() {
  for (const r of MAP.r) if (r.tu !== 1 && r.c < 20) wayG.add([r.bb[0] - r.w / 2 - 3, r.bb[1] - r.w / 2 - 3, r.bb[2] + r.w / 2 + 3, r.bb[3] + r.w / 2 + 3], r);
  const raw = MAP.l.filter(l => l.k === 'stream'), ends = [], lake = (x, z) => { for (const [a, b] of [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2], [4, 0], [-4, 0], [0, 4], [0, -4]]) for (const w of waters) if (!w.vary && x + a > w.bb[0] && x + a < w.bb[2] && z + b > w.bb[1] && z + b < w.bb[3] && inPoly(w.o, x + a, z + b)) return w.level; return null; }; // a river with locks has no single level: the ground tells there
  const make = (q, hw, lv) => { // a point every 2 m, with a water level that never runs uphill
    const p = [q[0], q[1]]; for (let i = 2; i < q.length; i += 2) { const l = Math.hypot(q[i] - q[i - 2], q[i + 1] - q[i - 1]), n = Math.max(1, Math.round(l / 2)); for (let k = 1; k <= n; k++) p.push(lerp(q[i - 2], q[i], k / n), lerp(q[i - 1], q[i + 1], k / n)); } const n = p.length / 2; let y = [];
    if (lv) for (let i = 0; i < n; i++) y.push(lerp(lv[0], lv[1], i / (n - 1))); else { for (let i = 0; i < n; i++) { const x = p[i * 2], z = p[i * 2 + 1], w = lake(x, z); if (w !== null) { y.push(w); continue; } if (solid(x, z, 1)) { y.push(null); continue; } let m = 1e9; for (const [a, b] of [[0, 0], [2.5, 0], [-2.5, 0], [0, 2.5], [0, -2.5]]) m = Math.min(m, heightAt(x + a, z + b)); y.push(m); }
      y = y.map(v => v === null ? v : v - .12); const known = y.map((v, i) => v === null ? -1 : i).filter(i => i >= 0); if (!known.length) y = Array.from({ length: n }, (_, i) => heightAt(p[i * 2], p[i * 2 + 1]) - .8); else y = y.map((v, i) => { if (v !== null) return v; const a = known.filter(k => k < i).pop(), b = known.find(k => k > i); return a === undefined ? y[b] : b === undefined ? y[a] : lerp(y[a], y[b], (i - a) / (b - a)); });
      const g = y.slice(); y = y.map((_, i) => { let s = 0, c = 0; for (let k = Math.max(0, i - 3); k <= Math.min(n - 1, i + 3); k++) { s += g[k]; c++; } return s / c; }); const down = y[0] >= y[n - 1]; for (let q = 1; q < n; q++) { const i = down ? q : n - 1 - q, j = down ? i - 1 : i + 1; y[i] = Math.max(Math.min(y[i], y[j]), g[i] - .9); } }
    const s = { p, y, hw, bb: bbox(p) }; streams.push(s); strG.add([s.bb[0] - 6, s.bb[1] - 6, s.bb[2] + 6, s.bb[3] + 6], s); return s; };
  for (const l of raw) { const s = make(l.p, .8), n = s.p.length; ends.push({ x: s.p[0], z: s.p[1], y: s.y[0], s }, { x: s.p[n - 2], z: s.p[n - 1], y: s.y[s.y.length - 1], s }); }
  // the map breaks a stream where it runs under a bridge in a pipe: join the two ends and give the water its room back
  const done = new Set(); for (const r of MAP.r) if (r.br) { if (raw.some(l => { for (let i = 0; i + 3 < l.p.length; i += 2) if (crossing(l.p[i], l.p[i + 1], l.p[i + 2], l.p[i + 3], r.p)) return true; return false; })) continue; const near = ends.filter(e => e.x > r.bb[0] - 32 && e.x < r.bb[2] + 32 && e.z > r.bb[1] - 32 && e.z < r.bb[3] + 32); let best = null; for (const a of near) for (const b of near) { if (a.s === b.s) continue; const d = Math.hypot(a.x - b.x, a.z - b.z); if (d > 2 && d < 40 && (!best || d < best.d) && crossing(a.x, a.z, b.x, b.z, r.p)) best = { d, a, b }; } if (!best) continue; const key = [best.a.x, best.a.z, best.b.x, best.b.z].map(Math.round).sort().join(); if (done.has(key)) continue; done.add(key); const A = best.a, B = best.b, ux = (B.x - A.x) / best.d, uz = (B.z - A.z) / best.d; make([A.x - ux * 3, A.z - uz * 3, B.x + ux * 3, B.z + uz * 3], 1.9, [lake(A.x, A.z) ?? A.y, lake(B.x, B.z) ?? B.y]); }
  // dig the bed, then make sure both banks stand above the water, so its edge is always the ground
  const near = new Map(); for (const s of streams) { const R = s.hw + 3.6; for (let i = 0; i + 3 < s.p.length; i += 2) { const ax = s.p[i], az = s.p[i + 1], bx = s.p[i + 2], bz = s.p[i + 3]; nodes(Math.min(ax, bx) - R, Math.min(az, bz) - R, Math.max(ax, bx) + R, Math.max(az, bz) + R, (o, x, z) => { const q = segDist(x, z, ax, az, bx, bz), e = q.d - s.hw, g = near.get(o); if (q.d < R && (!g || e < g[0])) near.set(o, [e, lerp(s.y[i / 2], s.y[i / 2 + 1], q.t), x, z]); }); } }
  for (const [o, [e, y, x, z]] of near) { if (solid(x, z) || waterAt(x, z) !== null) continue; const bed = y - .45, bank = y + .16; H[o] = e < .2 ? Math.min(H[o], bed) : e < 1.3 ? Math.min(H[o], lerp(bed, H[o], (e - .2) / 1.1)) : Math.max(H[o], Math.min(bank, H[o] + .45)); }
}
// a car road never drops off a ledge: where the scan has a step or a ditch across it, the road is evened out to at most 13 percent
function gradeRoads() {
  for (let pass = 0; pass < 2; pass++) for (const r of MAP.r) { if (r.c > 13 || r.br || r.tu) continue; const P = []; for (let i = 0; i + 3 < r.p.length; i += 2) { const l = Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]), n = Math.max(1, Math.round(l / 1.5)); for (let k = i ? 1 : 0; k <= n; k++) P.push([lerp(r.p[i], r.p[i + 2], k / n), lerp(r.p[i + 1], r.p[i + 3], k / n)]); }
    const n = P.length, h = P.map(q => heightAt(...q)), D = [0]; for (let i = 1; i < n; i++) D.push(D[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])); let steep = false; for (let i = 1; i < n; i++) if (Math.abs(h[i] - h[i - 1]) > .15 * (D[i] - D[i - 1]) + .02) steep = true; if (!steep) continue; const t = h.map((_, i) => { let u = -1e9, v = 1e9; for (let k = i; k >= 0 && D[i] - D[k] < 26; k--) { u = Math.max(u, h[k] - .13 * (D[i] - D[k])); v = Math.min(v, h[k] + .13 * (D[i] - D[k])); } for (let k = i; k < n && D[k] - D[i] < 26; k++) { u = Math.max(u, h[k] - .13 * (D[k] - D[i])); v = Math.min(v, h[k] + .13 * (D[k] - D[i])); } return (u + v) / 2; }); for (let i = 0; i < n; i++) if (tunnels.some(q => { const m = q.p.length; return Math.hypot(P[i][0] - q.p[0], P[i][1] - q.p[1]) < 18 || Math.hypot(P[i][0] - q.p[m - 2], P[i][1] - q.p[m - 1]) < 18; })) t[i] = h[i]; // underpasses keep their own ramps
    const a = r.w / 2 + .9, R = a + 3.6, W1 = new Map(); for (let i = 0; i + 1 < n; i++) { if (Math.abs(t[i] - h[i]) < .05 && Math.abs(t[i + 1] - h[i + 1]) < .05) continue; const [ax, az] = P[i], [bx, bz] = P[i + 1]; nodes(Math.min(ax, bx) - R, Math.min(az, bz) - R, Math.max(ax, bx) + R, Math.max(az, bz) + R, (o, x, z) => { const q = segDist(x, z, ax, az, bx, bz), g = W1.get(o); if (q.d > R || g && g[0] <= q.d || tunAt(x, z, 1) || waterAt(x, z) !== null) return; W1.set(o, [q.d, lerp(t[i], t[i + 1], q.t)]); }); }
    for (const [o, [d, y]] of W1) H[o] = lerp(y, H[o], smooth(a, R, d)); }
}
// what a small bridge spans when no stream is mapped: the dip on either side of it, continued underneath
function hollow(p, L, len, w, top) { const at = s => { let k = 0; while (k < L.length - 2 && L[k + 1] < s) k++; const l = L[k + 1] - L[k], f = (s - L[k]) / l; return [lerp(p[k * 2], p[k * 2 + 2], f), lerp(p[k * 2 + 1], p[k * 2 + 3], f), (p[k * 2 + 2] - p[k * 2]) / l, (p[k * 2 + 3] - p[k * 2 + 1]) / l]; }; let lo = 1e9; for (let i = 1; i < 8; i++) { const [x, z, dx, dz] = at(i / 8 * len); for (const u of [w / 2 + 2, w / 2 + 3.5, -w / 2 - 2, -w / 2 - 3.5]) lo = Math.min(lo, heightAt(x - dz * u, z + dx * u)); } if (lo > top - .3) return; lo = Math.max(lo, top - 2.2);
  const R = w / 2 + 2.5, b = bbox(p); nodes(b[0] - R, b[1] - R, b[2] + R, b[3] + R, (o, x, z) => { let g = null; for (let i = 0; i + 3 < p.length; i += 2) { const q = segDist(x, z, p[i], p[i + 1], p[i + 2], p[i + 3]); if (!g || q.d < g.d) g = { d: q.d, s: L[i / 2] + q.t * (L[i / 2 + 1] - L[i / 2]) }; } if (g.d > R || solid(x, z)) return; const e = smooth(.2, .45, Math.min(g.s, len - g.s) / len); H[o] = Math.min(H[o], lerp(H[o], lo, e)); });
}
// the ground meets both ends of a deck: the scan often has the gap a little too wide
function approach(d) { const n = d.p.length, ext = d.len > 26 ? 6 : 3; for (const [x0, z0, ix, iz, y] of [[d.p[0], d.p[1], d.p[2], d.p[3], d.y(0)], [d.p[n - 2], d.p[n - 1], d.p[n - 4], d.p[n - 3], d.y(1)]]) { const l = Math.hypot(x0 - ix, z0 - iz), ux = (x0 - ix) / l, uz = (z0 - iz) / l, hw = d.w / 2 + .4, R = 16; nodes(x0 - R, z0 - R, x0 + R, z0 + R, (o, x, z) => { const k = (x - x0) * ux + (z - z0) * uz, u = Math.abs(-(x - x0) * uz + (z - z0) * ux); if (k < -ext + .8 || k > 10 || u > hw + 3 || y - H[o] > 1.9 || H[o] > y || tunAt(x, z, 1) || waterAt(x, z) !== null || nearStream(x, z, 1.5)) return; let other = false; wayG.q(x, z, x, z, r => { if (other || r.br) return; for (const [px, pz] of [[r.p[0], r.p[1]], [r.p[r.p.length - 2], r.p[r.p.length - 1]]]) if (Math.hypot(px - x0, pz - z0) < ext + 1.5) return; for (let q = 0; q + 3 < r.p.length && !other; q += 2) if (segDist(x, z, r.p[q], r.p[q + 1], r.p[q + 2], r.p[q + 3]).d < r.w / 2 + .5) other = true; }); if (other && y - H[o] > .9) return; /* something passes below here */ H[o] = Math.max(H[o], lerp(H[o], y - .07, (k < 0 ? 1 : smooth(10, 0, k)) * smooth(hw + 3, hw, u))); }); } }
export const slopeAt = (x, z, dx, dz, y) => { const e = 1.2; return (groundAt(x + dx * e, z + dz * e, y) - groundAt(x - dx * e, z - dz * e, y)) / (2 * e); };

// ---------------------------------------------------------------- ground painter
const K = { asphalt: '#f00', paving: '#0f0', gravel: '#00f', sett: '#0ff', sand: '#f0f', kerb: '#ff0', mark: '#fff', grass: '#000' };
const surf = (s, d) => !s ? d : /sett|cobble/.test(s) ? 'sett' : /paving|paved|concrete|stone|metal|wood$/.test(s) ? 'paving' : /asphalt/.test(s) ? 'asphalt' : /gravel|compact|pebble|unpaved|dirt|ground|earth|mud|rock/.test(s) ? 'gravel' : /sand/.test(s) ? 'sand' : /^grass/.test(s) ? 'grass' : /chips|rubber/.test(s) ? 'gravel' : d;
export const CENTER = [1950, -690];
const aGrid = new Grid(128), rGrid = new Grid(128), bGrid = new Grid(128), railGrid = new Grid(128), xGrid = new Grid(128);
const aOrder = ['resid', 'indus', 'comm', 'field', 'meadow', 'allot', 'dirt', 'parkland', 'forest', 'scrub', 'grass', 'pitch', 'square', 'ahw', 'flower', 'play', 'sand', 'court', 'park', 'ped', 'rock'];
export { rGrid, aGrid, bGrid };
export function initPainter() {
  MAP.a.forEach((a, i) => { a.z = aOrder.indexOf(a.k); a.i = i; if (a.z >= 0) aGrid.add(a.bb, a); });
  MAP.r.forEach((r, i) => { r.i = i; const w = r.w + 2.5; rGrid.add([r.bb[0] - w, r.bb[1] - w, r.bb[2] + w, r.bb[3] + w], r); });
  MAP.b.forEach(b => bGrid.add(b.bb, b));
  MAP.rail.forEach(r => railGrid.add([r.bb[0] - 3, r.bb[1] - 3, r.bb[2] + 3, r.bb[3] + 3], r));
  for (let i = 0; i < MAP.cross.length; i += 5) { const x = MAP.cross[i] / 10, z = MAP.cross[i + 1] / 10; xGrid.add([x - 9, z - 9, x + 9, z + 9], { x, z, a: MAP.cross[i + 2] / 100, w: MAP.cross[i + 3] / 10, k: MAP.cross[i + 4] }); }
}
const poly = (c, a) => { c.beginPath(); for (const o of [...a.o, ...(a.h || [])]) { c.moveTo(o[0], o[1]); for (let i = 2; i < o.length; i += 2) c.lineTo(o[i], o[i + 1]); c.closePath(); } };
const line = (c, p) => { c.beginPath(); c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); };
const areaMat = a => ({ indus: 'gravel', comm: 'asphalt', dirt: 'gravel', square: surf(a.s, 'paving'), ahw: surf(a.s, 'asphalt'), play: surf(a.s, 'sand'), sand: 'sand', court: surf(a.s, 'asphalt'), park: surf(a.s, 'asphalt'), ped: surf(a.s, 'paving'), rock: 'kerb' }[a.k]);
export function paint(c, x0, z0, x1, z1, px) { // px = pixels per metre
  c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = K.grass; c.fillRect(0, 0, c.canvas.width, c.canvas.height); c.setTransform(px, 0, 0, px, -x0 * px, -z0 * px); c.lineJoin = 'round'; c.lineCap = 'round';
  // the inner city is paved wherever nothing green is mapped
  if (Math.hypot(clamp(CENTER[0], x0, x1) - CENTER[0], clamp(CENTER[1], z0, z1) - CENTER[1]) < 560) { c.fillStyle = K.paving; c.beginPath(); c.ellipse(CENTER[0], CENTER[1], 520, 430, 0, 0, 7); c.fill(); }
  const as = []; aGrid.q(x0, z0, x1, z1, a => as.push(a)); as.sort((p, q) => p.z - q.z || p.i - q.i);
  for (const a of as) { const m = areaMat(a); if (a.k === 'resid') continue; poly(c, a); c.fillStyle = K[m || 'grass']; c.fill('evenodd'); if (a.k === 'park' && px > 3) { c.strokeStyle = K.kerb; c.lineWidth = .22; c.stroke(); } }
  c.strokeStyle = K.gravel; for (const d of decks) { if (d.bb[2] < x0 - 8 || d.bb[0] > x1 + 8 || d.bb[3] < z0 - 8 || d.bb[1] > z1 + 8) continue; line(c, d.p); c.lineCap = 'butt'; c.lineWidth = d.w + .3; c.stroke(); c.lineCap = 'round'; } for (const s of streams) { if (s.bb[2] < x0 - 6 || s.bb[0] > x1 + 6 || s.bb[3] < z0 - 6 || s.bb[1] > z1 + 6) continue; line(c, s.p); c.lineWidth = s.hw * 2 + 1.4; c.stroke(); }
  const rs = []; rGrid.q(x0, z0, x1, z1, r => { if (r.tu !== 1 && !r.dk) rs.push(r); }); rs.sort((p, q) => q.c - p.c || p.i - q.i);
  // plinth apron around buildings
  if (px > 1) { c.strokeStyle = K.gravel; c.lineWidth = .9; bGrid.q(x0, z0, x1, z1, b => { if (b.k === 'part' || b.k === 'roof') return; line(c, b.p); c.closePath(); c.stroke(); }); }
  for (const r of rs) if (r.c < 14 && r.sw) { line(c, r.p); c.strokeStyle = K.paving; c.lineWidth = r.w + 4.4; c.stroke(); }
  for (const r of rs) if (r.c >= 14) { const m = surf(r.s, r.c >= 17 && !r.cy ? 'gravel' : r.c === 14 ? 'paving' : 'asphalt'); if (m === 'grass') continue; line(c, r.p); c.strokeStyle = K[m]; c.lineWidth = r.w; c.stroke(); }
  railGrid.q(x0, z0, x1, z1, r => { line(c, r.p); c.strokeStyle = K.gravel; c.lineWidth = 4.2; c.stroke(); });
  if (px > 3) for (const r of rs) if (r.c < 12 && surf(r.s, 'asphalt') === 'asphalt') { line(c, r.p); c.strokeStyle = K.kerb; c.lineWidth = r.w + .34; c.stroke(); }
  for (const r of rs) if (r.c < 14) { const m = surf(r.s, 'asphalt'); if (m === 'grass') continue; line(c, r.p); c.strokeStyle = K[m]; c.lineWidth = r.w; c.stroke(); }
  if (px > 2) {
    c.lineCap = 'butt';
    for (const r of rs) if (r.sh) for (const [col, w, d] of [[K.mark, r.w - 2.9, [1, 2]], [K.asphalt, r.w - 3.14, []]]) { line(c, r.p); c.strokeStyle = col; c.lineWidth = w; c.setLineDash(d); c.stroke(); } // dashed edge lines inside the shoulders
    c.setLineDash([]); c.strokeStyle = K.mark;
    for (const r of rs) { // lane markings
      if (r.c <= 9 && !r.o && surf(r.s, 'asphalt') === 'asphalt') { line(c, r.p); c.lineWidth = .11; c.setLineDash([3, 3]); c.stroke(); }
      else if (r.c <= 9 && r.o && r.n >= 2) { line(c, r.p); c.lineWidth = .11; c.setLineDash([3, 6]); c.stroke(); }
      else if (r.cy && r.w >= 2.8 && r.c >= 15 && surf(r.s, 'asphalt') === 'asphalt' && !r.x) { line(c, r.p); c.lineWidth = .1; c.setLineDash([1, 3]); c.stroke(); }
    }
    c.setLineDash([]); c.fillStyle = K.mark;
    xGrid.q(x0, z0, x1, z1, k => { if (k.k !== 1 || k.w < 4.5) return; c.save(); c.translate(k.x, k.z); c.rotate(k.a); for (let q = -k.w / 2 + .3; q < k.w / 2 - .3; q += 1) c.fillRect(-1.5, q, 3, .5); c.restore(); });
    if (px > 3) for (const t of tunnels) { if (t.bb[2] < x0 - 8 || t.bb[0] > x1 + 8 || t.bb[3] < z0 - 8 || t.bb[1] > z1 + 8) continue; const n = t.p.length; c.globalCompositeOperation = 'destination-out'; c.lineWidth = (t.hw + .3) * 2; for (const [a, b] of [[0, 2], [n - 2, n - 4]]) { const dx = t.p[b] - t.p[a], dz = t.p[b + 1] - t.p[a + 1], l = Math.hypot(dx, dz), k = Math.min(1, t.e / l); c.beginPath(); c.moveTo(t.p[a], t.p[a + 1]); c.lineTo(t.p[a] + dx * k, t.p[a + 1] + dz * k); c.stroke(); } c.globalCompositeOperation = 'source-over'; }
    // parking bays
    for (const a of as) if (a.k === 'park' && a.bays) for (const b of a.bays) { c.save(); c.translate(b[0], b[1]); c.rotate(b[2]); for (const q of [-b[4] / 2, b[4] / 2 - .09]) c.fillRect(-b[3] / 2, q, b[3], .09); c.restore(); }
  }
}
// low-res land cover for grass length / forest floor / occupancy
export let land, landCv, occ; const LW = 2048, LH = Math.round(LW * (W.z1 - W.z0) / (W.x1 - W.x0)), LP = LW / (W.x1 - W.x0);
export const landAt = (x, z) => { const i = clamp(Math.floor((x - W.x0) * LP), 0, LW - 1), j = clamp(Math.floor((z - W.z0) * LP), 0, LH - 1); return (j * LW + i) * 4; };
export let gmask, gmData; const GW = 4096, GH = Math.round(GW * (W.z1 - W.z0) / (W.x1 - W.x0)), GP = GW / (W.x1 - W.x0);
export const gmAt = (x, z) => { const i = clamp(Math.floor((x - W.x0) * GP), 0, GW - 1), j = clamp(Math.floor((z - W.z0) * GP), 0, GH - 1); return (j * GW + i) * 4; };
export const isFree = (x, z) => { const o = gmAt(x, z); return gmData[o] + gmData[o + 1] + gmData[o + 2] < 40 && land[landAt(x, z) + 2] < 40; }; // unpaved & unbuilt
export function initGlobal() {
  let c = document.createElement('canvas'); c.width = LW; c.height = LH; let g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#000'; g.fillRect(0, 0, LW, LH); g.setTransform(LP, 0, 0, LP, -W.x0 * LP, -W.z0 * LP);
  const as = MAP.a.filter(a => a.z >= 0 || a.k === 'water').sort((p, q) => p.z - q.z);
  for (const a of as) { const col = { forest: '#ff0000', scrub: '#c00000', field: '#00ff00', meadow: '#00b000', allot: '#005000', grass: '#000000', pitch: '#000000', parkland: null, water: '#0000ff' }[a.k]; if (!col) continue; poly(g, a); g.fillStyle = col; g.fill('evenodd'); }
  g.fillStyle = '#0000ff'; g.strokeStyle = '#0000ff'; g.lineWidth = 1.2; for (const b of MAP.b) { line(g, b.p); g.closePath(); g.fill(); g.stroke(); }
  land = g.getImageData(0, 0, LW, LH).data; landCv = new THREE.CanvasTexture(c); landCv.flipY = false; landCv.minFilter = THREE.LinearMipmapLinearFilter;
  c = document.createElement('canvas'); c.width = GW; c.height = GH; g = c.getContext('2d', { willReadFrequently: true }); paint(g, W.x0, W.z0, W.x1, W.z1, GP);
  gmData = g.getImageData(0, 0, GW, GH).data; { let k = c; if (Q.mask < GW) { k = document.createElement('canvas'); k.width = Q.mask; k.height = Math.round(GH * Q.mask / GW); k.getContext('2d').drawImage(c, 0, 0, k.width, k.height); c.width = c.height = 1; } gmask = new THREE.CanvasTexture(k); gmask.onUpdate = () => { k.width = k.height = 1; gmask.onUpdate = null; }; } gmask.flipY = false; gmask.anisotropy = Q.aniso; gmask.minFilter = THREE.LinearMipmapLinearFilter;
}

// ---------------------------------------------------------------- ground material
let arrays;
function groundMat(mask, near) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  const un = { tM: { value: mask }, tL: { value: landCv }, tA: { value: arrays.alb }, tN: { value: arrays.nrm }, tNo: U.noise, uWet: U.wetV, uSn: FX.snow, uFn: FX.noise, uNear: U.near, uO: { value: new THREE.Vector4() }, uW: { value: new THREE.Vector4(W.x0, W.z0, 1 / (W.x1 - W.x0), 1 / (W.z1 - W.z0)) } };
  m.userData.un = un;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, un);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vW; uniform sampler2D tM,tL,tNo; uniform mediump sampler2DArray tA,tN; uniform float uWet,uFn,uSn; uniform vec4 uNear,uO,uW;
${NOISE}
float gSn; vec4 gA; vec4 gN; float gRough; float gPud;
void addL(float w,float l,vec2 p,float sc){ if(w<.012) return; vec2 q=p*sc; vec2 dx=dFdx(p)*sc,dy=dFdy(p)*sc; vec4 a=textureGrad(tA,vec3(q,l),dx,dy); vec4 n=textureGrad(tN,vec3(q,l),dx,dy); gA+=a*w; gN+=vec4(n.xy*2.-1.,n.zw)*w; }
`).replace('#include <map_fragment>', `
 vec2 P=vW.xz; ${near ? '' : 'if(P.x>uNear.x&&P.x<uNear.z&&P.y>uNear.y&&P.y<uNear.w) discard;'}
 vec2 uvG=(P-uW.xy)*uW.zw; vec4 mk4=texture2D(tM,${near ? '(P-uO.xy)*uO.z' : 'uvG'}); ${near ? 'if(mk4.a<.5) discard;' : ''} vec3 mk=mk4.rgb; vec4 ld=texture2D(tL,uvG);
 float outside=step(.0,max(max(-uvG.x,uvG.x-1.),max(-uvG.y,uvG.y-1.))); if(outside>.5){ mk=vec3(0.); ld=vec4(smoothstep(.45,.55,texture2D(tNo,P*.0003).r),1.,0.,1.);} 
 float mr=min(min(mk.r,mk.g),mk.b); vec3 w=mk-mr; float st=min(w.g,w.b); w.g-=st; w.b-=st; float sa=min(w.r,w.b); w.r-=sa; w.b-=sa; float cu=min(w.r,w.g); w.r-=cu; w.g-=cu;
 float gr=clamp(1.-(w.r+w.g+w.b+st+sa+cu+mr),0.,1.);
 vec4 no=texture2D(tNo,P*.021), nl=texture2D(tNo,P*.0043);
 float ff=gr*smoothstep(.25,.7,ld.r+(no.g-.5)*.5); float gg=gr-ff;
 gA=vec4(0.); gN=vec4(0.);
 addL(w.r+mr,0.,P,.31); addL(w.g,1.,P,.357); addL(w.b,2.,P,.45); addL(st,3.,P,.62); addL(gg,4.,P,.38); float fdF=smoothstep(35.,120.,length(vW-cameraPosition)); addL(ff*(1.-fdF),5.,P,.33); gA+=vec4(.185,.19,.07,.5)*(.7+.6*no.g)*ff*fdF; gN+=vec4(0.,0.,.95,.9)*ff*fdF; addL(sa,6.,P,.4); addL(cu,7.,P,.8);
 float dist=length(vW-cameraPosition);
 vec3 c=gA.rgb;
 c=mix(c,mix(vec3(dot(c,vec3(.33))),c,.82)*vec3(1.08,1.,.95),gg);
 float hard=w.r+mr+w.g+st+cu; c*=mix(1.,.8+.4*nl.r,.7)*mix(1.,.86+.28*no.r,.8);
 c=mix(c,c*vec3(1.35,1.18,.62)*(.9+.5*nl.g),gg*smoothstep(.3,1.,ld.g)); // dry meadow / field
 c=mix(c,c*vec3(1.22,1.1,.8),gg*smoothstep(.5,.72,nl.b+.2*no.g)*.6);
 c*=mix(1.,.72+.28*smoothstep(.35,.6,texture2D(tNo,P*.11).g),w.r*.45);
 c=mix(c,vec3(.74,.74,.71)*(.75+.3*no.b),mr*smoothstep(.22,.42,gA.a+.12*no.g)*.92);
 
#ifndef LITE
 if(uFn>.5){ float nf=1.-smoothstep(25.,130.,dist); float a1=fbm5(P*.035), a2=fbm3(P*.27+a1*2.), a3=fbm3(P*2.6);
  c*=(.55+.9*a1)*(.76+.48*a2)*mix(1.,.8+.4*a3,nf);
  vec2 sp=P*vec2(.357*8.); float sr=floor(sp.y); sp.x+=mod(sr,2.)*.5; float sid=gh1(floor(sp)+11.); c*=mix(1.,.8+.38*sid,w.g*nf); c=mix(c,c*vec3(1.1,.98,.86),w.g*nf*step(.8,fract(sid*7.7)));
  vec2 sq=P*(.62*16.); float qr=floor(sq.y); sq.x+=mod(qr,2.)*.5; float qid=gh1(floor(sq)+31.); c*=mix(1.,.78+.44*qid,st*nf*(1.-smoothstep(12.,40.,dist))); c=mix(c,c*vec3(1.16,.96,.86),st*nf*step(.72,fract(qid*5.3)));
  float joint=(1.-smoothstep(.12,.42,gA.a))*(w.g+st); float moss=smoothstep(.5,.68,a2*.6+a1*.4)*joint; c=mix(c,vec3(.085,.115,.035)*(.6+.8*a3),moss*.8*nf);
  float oil=smoothstep(.66,.8,fbm3(P*.62+40.))*w.r; c*=1.-.32*oil; float dust=smoothstep(.5,.75,fbm3(P*.16+90.))*(w.r+w.g); c=mix(c,c*vec3(1.2,1.12,.98)+.012,dust*.55);
  c=mix(c,mix(vec3(.17,.12,.07),c,.35),gg*smoothstep(.54,.7,fbm3(P*.42+17.)*.7+a3*.3)*.8); c=mix(c,c*vec3(.78,.98,.72),gg*smoothstep(.45,.7,a2)*.5); }
#endif
 float pud=uWet*hard*smoothstep(.52,.66,texture2D(tNo,P*.047).g+.22*(nl.r-.5)-gA.a*.12); gPud=pud;
 c*=mix(1.,.52,uWet*(hard+.6*(1.-hard))); c=mix(c,c*.6,pud);
 gSn=0.; if(uSn>.01){ float sv=fbm3(P*.55)*.55+fbm3(P*.07+5.)*.45; float road=max(w.r+mr,.35*(w.g+st)); gSn=smoothstep(.62-uSn*.62,.86-uSn*.5,sv-road*.34*smoothstep(.2,.7,sv)+gA.a*.12); c=mix(c,vec3(.80,.845,.92)*(.9+.12*sv),gSn*.95); }
 diffuseColor.rgb=c; float aoG=mix(1.,gN.a,.8*(1.-smoothstep(20.,90.,dist)));
 diffuseColor.rgb*=aoG;
`).replace('#include <roughnessmap_fragment>', `float roughnessFactor=clamp(gN.z,.05,1.); roughnessFactor=mix(roughnessFactor,mix(roughnessFactor*.55,.36,.5),uWet*hard); roughnessFactor=mix(roughnessFactor,.04,pud); roughnessFactor=mix(roughnessFactor,.7,gSn);`)
      .replace('#include <normal_fragment_maps>', `{ vec3 wn=inverseTransformDirection(normal,viewMatrix); vec2 nn=gN.xy*mix(1.,.45,gg)*(1.-smoothstep(8.,55.,dist))*(1.-pud*.95)*mix(1.,.6,uWet*hard)*(1.-gSn*.75); wn=normalize(vec3(wn.x+nn.x,wn.y,wn.z+nn.y)); normal=normalize((viewMatrix*vec4(wn,0.)).xyz); }`);
  };
  m.customProgramCacheKey = () => 'ground' + near;
  return liteMat(m);
}

// ---------------------------------------------------------------- streaming near chunks
const CH = 128, CR = 1024, R = 2, NV = 64;
export const ATL = 1536; // toroidal cpu/gpu surface atlas, 2 texels per metre, repeats every 768 m
export const atlas = new Uint8Array(ATL * ATL * 4);
export let atlasTex, heightTex;
export function surfaceAt(x, z, y) { if (y !== undefined) { const t = tunAt(x, z); if (t && Math.abs(y - t.y) < 1.2) return 1; const d = deckAt(x, z, y + .8); if (d !== null && Math.abs(d - y) < .8) return 1; } const i = ((Math.floor(x * 2) % ATL) + ATL) % ATL, j = ((Math.floor(z * 2) % ATL) + ATL) % ATL, o = (j * ATL + i) * 4; return atlas[o + 1]; } // 0 grass 1 asphalt 2 paving 3 gravel 4 sett 5 sand 6 kerb
export class Terrain {
  constructor(scene, arr, renderer, onChunk) {
    this.r = renderer; { const c = document.createElement('canvas'); c.width = c.height = CR; this.ctx = c.getContext('2d'); this.half = document.createElement('canvas').getContext('2d'); }
    arrays = arr; this.group = new THREE.Group(); scene.add(this.group); this.onChunk = onChunk;
    atlasTex = new THREE.DataTexture(atlas, ATL, ATL); atlasTex.wrapS = atlasTex.wrapT = THREE.RepeatWrapping; atlasTex.magFilter = THREE.LinearFilter; atlasTex.minFilter = THREE.LinearFilter; atlasTex.needsUpdate = true;
    heightTex = new THREE.DataTexture(H, NX, NZ, THREE.RedFormat, THREE.FloatType); heightTex.needsUpdate = true;
    this.slots = []; for (let i = 0; i < (2 * R + 1) ** 2; i++) this.slots.push(this.slot());
    const small = document.createElement('canvas'); small.width = small.height = 256; this.sm = small.getContext('2d', { willReadFrequently: true });
    this.far(); this.waterMeshes(); this.streamMesh(); this.deckMeshes(); this.cx = 1e9; this.queue = [];
  }
  slot() {
    const tex = new THREE.Texture(); tex.flipY = false; tex.anisotropy = Q.aniso; tex.minFilter = THREE.LinearMipmapLinearFilter;
    const mat = groundMat(tex, true), g = new THREE.BufferGeometry(), n = NV + 3; // +skirt ring
    const pos = new Float32Array(n * n * 3), nor = new Float32Array(n * n * 3), lv = [1, 2, 4].map(st => { const r = [0]; for (let i = 1; i <= NV + 1; i += st) r.push(i); r.push(NV + 2); const I = []; for (let j = 0; j + 1 < r.length; j++) for (let i = 0; i + 1 < r.length; i++) { const a = r[j] * n + r[i], b = r[j] * n + r[i + 1], c = r[j + 1] * n + r[i], d = r[j + 1] * n + r[i + 1]; I.push(a, c, b, b, c, d); } return I; }); // every point, every 2nd, every 4th; the skirt hides the seams
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); setLevels(g, lv); g.userData.keep = true;
    const mesh = new THREE.Mesh(g, mat); mesh.receiveShadow = true; mesh.visible = false; mesh.matrixAutoUpdate = false; mesh.onBeforeRender = (_, s, cam) => { const c = g.boundingSphere.center, d = Math.max(Math.abs(c.x - cam.position.x), Math.abs(c.z - cam.position.z)) - CH / 2; use(g, cam.position.y - c.y > 25 ? 0 : d < 24 ? 0 : d < 130 * Q.lod ? 1 : 2); }; this.group.add(mesh); return { tex, mat, mesh, key: null };
  }
  // builds one chunk in small steps, so riding into a new block never costs more than a few milliseconds per frame
  *fill(s, cx, cz) {
    s.key = cx + ',' + cz; s.mesh.visible = false; const x0 = cx * CH, z0 = cz * CH, n = NV + 3, p = s.mesh.geometry.attributes.position.array, no = s.mesh.geometry.attributes.normal.array;
    for (let j = 0; j < n; j++) { for (let i = 0; i < n; i++) {
      const ii = clamp(i - 1, 0, NV), jj = clamp(j - 1, 0, NV), sk = ii !== i - 1 || jj !== j - 1, x = x0 + ii * CH / NV, z = z0 + jj * CH / NV, o = (j * n + i) * 3;
      p[o] = x; p[o + 1] = heightAt(x, z) - (sk ? (tunAt(x, z, 2) ? .3 : 2) : 0); p[o + 2] = z; const e = 3, dx = heightAt(x + e, z) - heightAt(x - e, z), dz = heightAt(x, z + e) - heightAt(x, z - e), q = 1 / Math.hypot(dx, 2 * e, dz); no[o] = -dx * q; no[o + 1] = 2 * e * q; no[o + 2] = -dz * q;
    } if (j % 12 === 11) yield; }
    s.mesh.geometry.attributes.position.needsUpdate = s.mesh.geometry.attributes.normal.needsUpdate = true; s.mesh.geometry.computeBoundingSphere(); yield;
    const ctx = this.ctx; paint(ctx, x0, z0, x0 + CH, z0 + CH, CR / CH); s.mat.userData.un.uO.value.set(x0, z0, 1 / CH, 0); yield;
    this.sm.setTransform(1, 0, 0, 1, 0, 0); this.sm.clearRect(0, 0, 256, 256); this.sm.drawImage(ctx.canvas, 0, 0, 256, 256); const d = this.sm.getImageData(0, 0, 256, 256).data;
    { let cv = ctx.canvas; const S = Q.chunk; if (S < CR) { const h = this.half; if (h.canvas.width !== S) h.canvas.width = h.canvas.height = S; h.clearRect(0, 0, S, S); h.drawImage(cv, 0, 0, S, S); cv = h.canvas; } if (s.size !== S) { if (s.size) s.tex.dispose(); s.size = S; } s.tex.image = cv; s.tex.needsUpdate = true; this.r.initTexture(s.tex); } yield;
    // cpu + gpu surface atlas
    const ax = (((cx * 256) % ATL) + ATL) % ATL, az = (((cz * 256) % ATL) + ATL) % ATL;
    const tuns = tunnels.some(t => t.bb[2] > x0 - 3 && t.bb[0] < x0 + CH + 3 && t.bb[3] > z0 - 3 && t.bb[1] < z0 + CH + 3);
    for (let j = 0; j < 256; j++) { for (let i = 0; i < 256; i++) {
      const o = (j * 256 + i) * 4, r = d[o], g = d[o + 1], b = d[o + 2], mx = Math.max(r, g, b), t = ((az + j) * ATL + ax + i) * 4; const L = landAt(x0 + i / 2, z0 + j / 2);
      const gr = d[o + 3] < 200 || tuns && tunAt(x0 + i / 2, z0 + j / 2, 1)?.lid === false || land[L + 2] > 100 ? 0 : clamp(255 - mx * 2.2, 0, 255); atlas[t] = gr; const R1 = r > 100, G1 = g > 100, B1 = b > 100;
      atlas[t + 1] = R1 && G1 && B1 ? 1 : G1 && B1 ? 4 : R1 && B1 ? 5 : R1 && G1 ? 6 : R1 ? 1 : G1 ? 2 : B1 ? 3 : 0; atlas[t + 2] = land[L + 1]; atlas[t + 3] = land[L];
    } if (j % 48 === 47) yield; }
    s.mesh.visible = true; this.stale = true; this.onChunk?.(x0, z0);
  }
  refresh() { this.cx = 1e9; for (const s of this.slots) s.key = null; } // after a change of texture size
  update(x, z, sync) {
    const cx = Math.floor(x / CH), cz = Math.floor(z / CH);
    if (cx !== this.cx || cz !== this.cz) {
      if (this.job) { this.job.s.key = null; this.job = null; } this.cx = cx; this.cz = cz; const need = []; for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) need.push([cx + i, cz + j, i * i + j * j]);
      const keys = new Set(need.map(q => q[0] + ',' + q[1])); this.free = this.slots.filter(s => !keys.has(s.key)); const have = new Set(this.slots.map(s => s.key)); this.queue = need.filter(q => !have.has(q[0] + ',' + q[1])).sort((a, b) => a[2] - b[2]);
    }
    const end = performance.now() + 2.5; while ((this.job || this.queue.length) && (sync || performance.now() < end)) { if (!this.job) { const q = this.queue.shift(), s = this.free.pop(); if (!s) break; this.job = { s, it: this.fill(s, q[0], q[1]) }; } if (this.job.it.next().done) this.job = null; }
    if (this.stale && (sync || !this.job)) { atlasTex.needsUpdate = true; this.stale = false; }
    if (this.queue.length || this.job) U.near.value.set((this.cx - R + 1) * CH, (this.cz - R + 1) * CH, (this.cx + R) * CH, (this.cz + R) * CH); // while streaming only hide far terrain under the block that is certainly loaded
    else U.near.value.set((this.cx - R) * CH, (this.cz - R) * CH, (this.cx + R + 1) * CH, (this.cz + R + 1) * CH);
  }
  far() {
    const xs = [], zs = []; for (const d of [4200, 2600, 1500, 800, 400, 180, 60]) xs.push(W.x0 - d); for (let x = W.x0; x < W.x1; x += 16) xs.push(x); xs.push(W.x1); for (const d of [60, 180, 400, 800, 1500, 2600, 4200]) xs.push(W.x1 + d);
    for (const d of [4200, 2600, 1500, 800, 400, 180, 60]) zs.push(W.z0 - d); for (let z = W.z0; z < W.z1; z += 16) zs.push(z); zs.push(W.z1); for (const d of [60, 180, 400, 800, 1500, 2600, 4200]) zs.push(W.z1 + d);
    const nx = xs.length, nz = zs.length, p = new Float32Array(nx * nz * 3); let o = 0;
    for (const z of zs) for (const x of xs) { const out = Math.max(W.x0 - x, x - W.x1, W.z0 - z, z - W.z1, 0); p[o++] = x; p[o++] = heightAt(x, z) - (out ? 0 : .12) + smooth(100, 3000, out) * (20 + 45 * tnoise(x / 900 + 50, z / 900 + 50, 1000)); p[o++] = z; }
    const N = new Float32Array(p.length); for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = Math.max(i - 1, 0), b = Math.min(i + 1, nx - 1), c = Math.max(j - 1, 0), d = Math.min(j + 1, nz - 1), Y = (i, j) => p[(j * nx + i) * 3 + 1], dx = (Y(b, j) - Y(a, j)) / (xs[b] - xs[a]), dz = (Y(i, d) - Y(i, c)) / (zs[d] - zs[c]), q = 1 / Math.hypot(dx, 1, dz), k = (j * nx + i) * 3; N[k] = -dx * q; N[k + 1] = q; N[k + 2] = -dz * q; }
    const mat = groundMat(gmask, false), CN = 40; this.cells = []; for (let J = 0; J < nz - 1; J += CN) for (let I = 0; I < nx - 1; I += CN) { const w = Math.min(CN, nx - 1 - I), h = Math.min(CN, nz - 1 - J), P = new Float32Array((w + 1) * (h + 1) * 3), M = new Float32Array(P.length), ix = []; let k = 0; for (let j = 0; j <= h; j++) for (let i = 0; i <= w; i++) { const a = ((J + j) * nx + I + i) * 3; for (let c = 0; c < 3; c++) { P[k] = p[a + c]; M[k++] = N[a + c]; } if (i < w && j < h) { const a = j * (w + 1) + i, b = a + w + 1; ix.push(a, b, a + 1, a + 1, b, b + 1); } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(M, 3)); g.setIndex(ix); g.computeBoundingSphere(); const c = g.boundingSphere, m = new THREE.Mesh(setLevels(g, [ix, simplify(ix, g, ix.length * .16, .004, ['LockBorder']), simplify(ix, g, ix.length * .05, .012, ['LockBorder'])]), mat); m.receiveShadow = true; m.matrixAutoUpdate = false; m.onBeforeRender = (_, s, cam) => { const d = Math.hypot(c.center.x - cam.position.x, c.center.z - cam.position.z) - c.radius, l = g.userData.lod[d < 500 * Q.lod ? 0 : d < 1500 * Q.lod ? 1 : 2]; g.drawRange.start = l.start; g.drawRange.count = l.count; }; this.group.add(m); this.cells.push({ m, x0: P[0], z0: P[2], x1: P[P.length - 3], z1: P[P.length - 1] }); }
  }
  cullFar() { const n = U.near.value; for (const c of this.cells) c.m.visible = !(c.x0 >= n.x && c.x1 <= n.z && c.z0 >= n.y && c.z1 <= n.w); } // completely under the detailed chunks
  waterMeshes() {
    const mat = new THREE.MeshStandardMaterial({ color: 0x1a2a26, roughness: .06, metalness: .0, envMapIntensity: 1.25 }); this.waterMat = mat; this.waterM = [];
    mat.onBeforeCompile = s => { s.uniforms.tNo = U.noise; s.uniforms.uT = U.time; s.uniforms.uWet = U.wet; Object.assign(s.uniforms, { tR: RW.tex, uRM: RW.m, uRL: RW.level, tH: { value: heightTex }, uH: { value: new THREE.Vector4(W.x0, W.z0, NX, NZ) }, uRain: U.rain });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW; uniform sampler2D tNo,tR,tH; uniform float uT,uWet,uRL,uRain; uniform vec4 uH; uniform mat4 uRM; vec3 gWn; ${NOISE}
float hAt(vec2 p){ vec2 f=clamp((p-uH.xy)/${HS.toFixed(1)},vec2(0.),uH.zw-1.001); ivec2 i=ivec2(f); vec2 a=f-vec2(i); return mix(mix(texelFetch(tH,i,0).r,texelFetch(tH,i+ivec2(1,0),0).r,a.x),mix(texelFetch(tH,i+ivec2(0,1),0).r,texelFetch(tH,i+ivec2(1,1),0).r,a.x),a.y); }
vec2 drops(vec2 p){ vec2 s=vec2(0.); for(int k=0;k<2;k++){ p=p*1.37+float(k)*3.1; vec2 c=floor(p); float h=gh1(c+float(k)*17.),t=fract(uT*1.3+h*7.); vec2 q=fract(p)-.5-(vec2(gh1(c+3.),gh1(c+9.))-.5)*.5; float d=length(q),r=t*.42; s+=q/max(d,.01)*sin((d-r)*60.)*smoothstep(.07,0.,abs(d-r))*(1.-t); } return s; }
float wh(vec2 p){ return texture2D(tNo,p*.045+uT*vec2(.006,.004)).r+.5*texture2D(tNo,p*.13-uT*vec2(.011,.006)).g+(.1+uWet*.35)*texture2D(tNo,p*.4+uT*vec2(-.03,.04)).b; }`)
        .replace('#include <normal_fragment_maps>', `{ vec2 p=vW.xz; float e=.25,h=wh(p); float d=length(vW-cameraPosition); float k=(uRL>-900.?.17:.34)*(1.+uWet*.5)/(1.+d*.012); vec3 wn=normalize(vec3((h-wh(p+vec2(e,0.)))*k/e,1.,(h-wh(p+vec2(0.,e)))*k/e)); if(uRain>.05&&d<45.) wn=normalize(wn+vec3(drops(p*1.6),0.).xzy*vec3(1.,0.,1.)*.32*uRain*smoothstep(45.,8.,d)); gWn=wn; normal=normalize((viewMatrix*vec4(wn,0.)).xyz); }`)
        .replace('#include <opaque_fragment>', `{ vec3 Vw=normalize(cameraPosition-vW); float dw=length(cameraPosition-vW), dep=max(vW.y-hAt(vW.xz),0.), nv=max(dot(normalize(mix(gWn,vec3(0.,1.,0.),.45)),Vw),0.); float F=.02+.98*pow(1.-nv,5.); vec3 body=totalDiffuse*mix(vec3(3.6,3.1,2.1),vec3(1.),1.-exp(-dep*1.5));
 if(abs(vW.y-uRL)<.12){ vec4 q=uRM*vec4(vW,1.); vec2 u=q.xy/q.w+gWn.xz*vec2(.55,.9)/(1.+dw*.035)*.35; float sp=.0035+.02*length(gWn.xz); vec3 r=texture2D(tR,u).rgb*.4+texture2D(tR,u+vec2(0.,sp)).rgb*.3+texture2D(tR,u-vec2(0.,sp)).rgb*.3; outgoingLight=body*(1.-F)+min(r,vec3(30.))*F+reflectedLight.directSpecular; }
 float foam=smoothstep(.16,.02,dep+.06*sin(uT*.9+vW.x*.7+vW.z*.6))*(.35+.65*texture2D(tNo,vW.xz*.6+uT*.01).g); outgoingLight+=totalDiffuse*foam*7.; }
#include <opaque_fragment>`); };
    for (const w of waters) { const sh = new THREE.Shape(); for (let i = 0; i < w.o.length; i += 2) sh[i ? 'lineTo' : 'moveTo'](w.o[i], -w.o[i + 1]); for (const h of w.h || []) { const q = new THREE.Path(); for (let i = 0; i < h.length; i += 2) q[i ? 'lineTo' : 'moveTo'](h[i], -h[i + 1]); sh.holes.push(q); } const g = new THREE.ShapeGeometry(sh); g.rotateX(-Math.PI / 2); if (w.vary) { const P = g.attributes.position, Y = w.vary.flat(), R = [w.o, ...(w.h || [])].flatMap(r => Array.from(r)); for (let i = 0; i < P.count; i++) { let b = 1e9, y = w.level; for (let k = 0; k < R.length; k += 2) { const q = Math.abs(R[k] - P.getX(i)) + Math.abs(R[k + 1] - P.getZ(i)); if (q < b) { b = q; y = Y[k / 2]; } } P.setY(i, y); } g.computeVertexNormals(); } const m = new THREE.Mesh(g, mat); this.waterM.push({ w, m }); m.position.y = w.vary ? 0 : w.level; m.receiveShadow = true; this.group.add(m); }
  }
  streamMesh() { // one ribbon for all of them; the banks hide its edges
    const P = [], I = []; for (const s of streams) { const n = s.p.length / 2, w = s.hw + 2.2; let last = -1; for (let i = 0; i < n; i++) { const x = s.p[i * 2], z = s.p[i * 2 + 1]; if (solid(x, z, -.6) || waterAt(x, z) !== null && i > 1 && i < n - 2) { last = -1; continue; } const a = Math.max(0, i - 1) * 2, b = Math.min(n - 1, i + 1) * 2, dx = s.p[b] - s.p[a], dz = s.p[b + 1] - s.p[a + 1], l = Math.hypot(dx, dz) || 1, o = P.length / 3; for (const u of [-w, 0, w]) P.push(x - dz / l * u, s.y[i] - .02, z + dx / l * u); if (last >= 0) for (const k of [0, 1]) I.push(last + k, last + k + 1, o + k, last + k + 1, o + k + 1, o + k); last = o; } }
    if (!I.length) return; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(P.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(P.length / 3 * 2), 2)); g.setIndex(I); const m = new THREE.Mesh(g, this.waterMat); m.receiveShadow = true; this.waterM.push({ w: { o: [], bb: bbox(P.filter((_, i) => i % 3 !== 1)), level: -999, big: true, vary: true }, m }); this.group.add(m);
  }
  deckMeshes() {
    const top = new THREE.MeshStandardMaterial({ color: 0x646463, roughness: .9, side: THREE.DoubleSide }), side = new THREE.MeshStandardMaterial({ color: 0x8d8a84, roughness: .9 }), mark = new THREE.MeshStandardMaterial({ color: 0xc8c8c2, roughness: .8 }), rail = new THREE.MeshStandardMaterial({ color: 0x3c4448, roughness: .5, metalness: .6 });
    top.onBeforeCompile = s => { s.uniforms.tNo = U.noise; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform sampler2D tNo;').replace('#include <map_fragment>', 'vec4 q=texture2D(tNo,vW.xz*.045), q2=texture2D(tNo,vW.xz*.9), q3=texture2D(tNo,vW.zx*3.1); diffuseColor.rgb*=.66+.42*q.r+.16*q2.g+.14*q3.b;'); }; // the same patchy asphalt as the road
    for (const d of decks) {
      const T = [], Sd = [], Rl = []; const n = Math.max(6, Math.ceil(d.len / 3)), at = t => { const s = t * d.len; let k = 0; const m = d.L.length; while (k < m - 2 && d.L[k + 1] < s) k++; const f = (s - d.L[k]) / (d.L[k + 1] - d.L[k]), x = lerp(d.p[k * 2], d.p[k * 2 + 2], f), z = lerp(d.p[k * 2 + 1], d.p[k * 2 + 3], f); let dx = d.p[k * 2 + 2] - d.p[k * 2], dz = d.p[k * 2 + 3] - d.p[k * 2 + 1]; const q = Math.hypot(dx, dz); return [x, d.y(t), z, -dz / q, dx / q]; };
      const quad = (A, a, b, c, e) => A.push(...a, ...b, ...c, ...a, ...c, ...e); const hw = d.w / 2;
      for (let i = 0; i < n; i++) { const a = at(i / n), b = at((i + 1) / n), pt = (q, s, y) => [q[0] + q[3] * s, q[1] + y, q[2] + q[4] * s]; quad(T, pt(a, -hw, 0), pt(a, hw, 0), pt(b, hw, 0), pt(b, -hw, 0)); quad(Sd, pt(a, hw, -.6), pt(a, -hw, -.6), pt(b, -hw, -.6), pt(b, hw, -.6)); for (const s of [-1, 1]) { const A = [pt(a, s * hw, -.6), pt(a, s * hw, .12), pt(b, s * hw, .12), pt(b, s * hw, -.6)]; quad(Sd, ...(s > 0 ? A.reverse() : A)); if (!d.rail) for (const y of [.35, .7, 1.05]) for (const o of [[0, 0, 0, .05], [-.025, .05, .025, .05]]) { const q = [pt(a, s * hw + o[0], y + o[1]), pt(a, s * hw + o[2], y + o[3]), pt(b, s * hw + o[2], y + o[3]), pt(b, s * hw + o[0], y + o[1])]; quad(Rl, ...q); } const P0 = pt(a, s * hw - .03, 0), P1 = pt(a, s * hw + .03, 0); if (!d.rail) quad(Rl, P0, P1, [P1[0], P1[1] + 1.1, P1[2]], [P0[0], P0[1] + 1.1, P0[2]]); } }
      const Mk = []; if (!d.rail && !d.r.o && (d.r.c <= 9 || d.r.cy)) for (let i = 0; i < d.len / 6 - 1; i++) { const a = at((i * 6 + 1) / d.len), b = at((i * 6 + 4) / d.len), w = .06, q = (p, s) => [p[0] + p[3] * s, p[1] + .012, p[2] + p[4] * s]; quad(Mk, q(a, -w), q(a, w), q(b, w), q(b, -w)); } for (const [A, m] of [[T, top], [Sd, side], [Rl, rail], [Mk, mark]]) { if (!A.length) continue; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(A, 3)); g.computeVertexNormals(); const M = m === top ? top : m.clone(); M.side = THREE.DoubleSide; const me = new THREE.Mesh(g, M); me.castShadow = me.receiveShadow = true; this.group.add(me); }
    }
  }
}

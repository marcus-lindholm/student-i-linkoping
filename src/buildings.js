import * as THREE from 'three';
import { MAP, W, clamp, lerp, rng, area, bbox, Grid, segDist, inPoly, hash } from './util.js';
import { heightAt, deckAt, rGrid, CENTER } from './terrain.js';
import { U, RELIEF, wallArray } from './textures.js'; import { FX, NOISE, liteMat } from './gfx.js'; import { weld } from './lod.js'; import { pack } from './cull.js'; import { CAMPUS } from './campus.js';

// Style: 0 old-town plaster, 1 brick, 2 timber house, 3 concrete/plaster slab block, 4 metal over beige (Kårallen/campus), 5 curtain-wall glass, 6 industrial sheet, 7 cathedral stone, 8 garage/shed, 9 manor
// Roof:  20 clay tile, 21 standing seam metal, 22 flat bitumen, 23 copper
const C = 256;
class Buf { constructor() { this.p = []; this.n = []; this.u = []; this.d = []; this.s = []; this.c = []; }
  v(x, y, z, nx, ny, nz, u, v, dl, dh, st, fl, se, gt, col) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.u.push(u, v); this.d.push(dl, dh); this.s.push(st, fl, se, gt); this.c.push(col[0], col[1], col[2]); }
  geo() { const g = new THREE.BufferGeometry(); const A = (k, n, a) => g.setAttribute(k, new THREE.Float32BufferAttribute(a, n)); A('position', 3, this.p); A('normal', 3, this.n); A('aUv', 2, this.u); A('aDim', 2, this.d); A('aSt', 4, this.s); A('color', 3, this.c); return pack(weld(g)); } }
const chunks = new Map(); const chunk = (x, z) => { const k = Math.floor(x / C) + ',' + Math.floor(z / C); let b = chunks.get(k); if (!b) chunks.set(k, b = new Buf()); return b; };
const lin = h => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
const passG = new Grid(48); for (const r of MAP.r) if (r.tu === 2) passG.add([r.bb[0] - 4, r.bb[1] - 4, r.bb[2] + 4, r.bb[3] + 4], r); // streets and paths through a building
const passW = r => Math.max(r.w, r.c < 14 ? 3.2 : 1.7) / 2 + .25, passH = r => r.c < 14 ? 3.7 : 2.7;
function archways(ax, az, bx, bz, len, y1) { // openings in the wall from a to b: [from, to, height of the arch, way]
  const o = []; passG.q(Math.min(ax, bx) - 1, Math.min(az, bz) - 1, Math.max(ax, bx) + 1, Math.max(az, bz) + 1, r => { const p = r.p, n = p.length; for (let i = 0; i + 3 < n; i += 2) { let cx = p[i], cz = p[i + 1], ex = p[i + 2], ez = p[i + 3]; const l = Math.hypot(ex - cx, ez - cz); if (l < .05) continue; const ux = (ex - cx) / l, uz = (ez - cz) / l; if (!i) { cx -= ux * .9; cz -= uz * .9; } if (i + 5 > n) { ex += ux * .9; ez += uz * .9; } const D = (bx - ax) * (ez - cz) - (bz - az) * (ex - cx), sn = Math.abs(D) / len / Math.hypot(ex - cx, ez - cz); if (sn < .4) continue; const t = ((cx - ax) * (ez - cz) - (cz - az) * (ex - cx)) / D, u = ((cx - ax) * (bz - az) - (cz - az) * (bx - ax)) / D; const h = passW(r) / sn; if (t * len < -h || t * len > len + h || u < 0 || u > 1) continue; const f = clamp(t), top = Math.min(y1 - .35, heightAt(lerp(ax, bx, f), lerp(az, bz, f)) + passH(r)), a0 = Math.max(0, t * len - h), a1 = Math.min(len, t * len + h); if (a1 - a0 > .02) o.push([a0, a1, top, r]); } });
  o.sort((a, b) => a[0] - b[0]); for (let i = 1; i < o.length; i++) if (o[i][0] < o[i - 1][1] + .1) { o[i - 1][1] = Math.max(o[i - 1][1], o[i][1]); o[i - 1][2] = Math.max(o[i - 1][2], o[i][2]); o.splice(i--, 1); } return o;
}
function passage(B, r, p, y1) { // walls and ceiling of the way through
  const q = []; for (let i = 0; i + 3 < r.p.length; i += 2) { const l = Math.hypot(r.p[i + 2] - r.p[i], r.p[i + 3] - r.p[i + 1]), n = Math.max(1, Math.ceil(l)); if (l < .05) continue; const dx = (r.p[i + 2] - r.p[i]) / l, dz = (r.p[i + 3] - r.p[i + 1]) / l; for (let k = i ? 1 : 0; k <= n; k++) q.push([lerp(r.p[i], r.p[i + 2], k / n), lerp(r.p[i + 1], r.p[i + 3], k / n), dx, dz]); } const w = passW(r), C = [.50, .48, .45], D = [.30, .29, .28];
  for (let i = 0; i + 1 < q.length; i++) { const a = q[i], b = q[i + 1]; if (!inPoly(p, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) continue; const ga = heightAt(a[0], a[1]), gb = heightAt(b[0], b[1]), ta = Math.min(y1 - .35, ga + passH(r)), tb = Math.min(y1 - .35, gb + passH(r)), P = (s, u, y) => [s[0] - s[3] * u, y, s[1] + s[2] * u]; const face = (k, l, m, n, x, y, z, c) => { const e = [l[0] - k[0], l[1] - k[1], l[2] - k[2]], f = [m[0] - k[0], m[1] - k[1], m[2] - k[2]], d = (e[1] * f[2] - e[2] * f[1]) * x + (e[2] * f[0] - e[0] * f[2]) * y + (e[0] * f[1] - e[1] * f[0]) * z; if (d > 0) { tri(B, k, l, m, 24, c); tri(B, k, m, n, 24, c); } else { tri(B, k, m, l, 24, c); tri(B, k, n, m, 24, c); } };
    for (const s of [-1, 1]) { face(P(a, s * w, ga - .4), P(b, s * w, gb - .4), P(b, s * w, tb), P(a, s * w, ta), a[3] * s, 0, -a[2] * s, C); const u = P(a, s * w, 0), v = P(b, s * w, 0); addWalls([u[0], u[2], v[0], v[2]], Math.min(ga, gb) - 1, Math.max(ta, tb)); } face(P(a, -w, ta), P(a, w, ta), P(b, w, tb), P(b, -w, tb), 0, -1, 0, D); }
}
export const wallGrid = new Grid(24); // collision segments {a,b,...,y0,y1}
export const infos = new Map(); // osm id -> building info
const TINT = {
  0: ['#d9b36c', '#c98f4e', '#d8c49a', '#e2d3ad', '#c9a77c', '#d7bfa0', '#b98d63', '#e6dcc6', '#c7b9a0', '#cf9f6a'],
  1: ['#8d4a38', '#9a5a42', '#a4654a', '#7c4535', '#b98a5e', '#c2a071', '#95503c'],
  2: ['#8a2f24', '#8a2f24', '#dfc583', '#e8e4da', '#c9cfc9', '#7f8f9a', '#d8c9a4', '#90a08c', '#5b5f60', '#efe9d8'],
  3: ['#cfc8ba', '#d8cdb4', '#b9b6ad', '#dcd6ca', '#c6a987', '#d6bd92', '#bfae98', '#a9adac'],
  4: ['#8fa0ad'], 5: ['#7d8c94'], 6: ['#a7abab', '#8a9296', '#b8b4a8', '#7d5b48', '#5f6b72'], 7: ['#8d897f'], 8: ['#8a2f24', '#d9d3c4', '#7a6a58', '#a9a59b', '#5e5348'], 9: ['#e9e6dc'],
};
const RTINT = { 20: ['#8e4b35', '#7d3f2d', '#9a5a41', '#3d3a39', '#5b4038'], 21: ['#5a5d5f', '#3f4346', '#7b2e25', '#77807f'], 22: ['#4a4947', '#5b5955', '#3e3e3e'], 23: ['#6fa78d'] };

function classify(b, A, cen) {
  const k = b.k, m = b.mt || '', n = b.n || '';
  if (b.id === 94811818) return 9; if (b.id === 39439589) return 4; if (n === 'Studenthuset') return 5;
  if (k === 'cathedral' || k === 'part' && Math.hypot(cen[0] - 1602, cen[1] + 695) < 90) return 7;
  if (/church|chapel/.test(k)) return b.c || /plaster/.test(m) ? 9 : 7;
  if (/^(garage|garages|shed|carport|hut|service|allotment_house|greenhouse|roof|farm_auxiliary|barn|cabin|transformer_tower|toilets|container|bicycle_shed|kiosk)$/.test(k)) return 8;
  if (/industrial|warehouse|hangar|sports_|stadium|depot|manufacture/.test(k)) return 6;
  if (/university|hospital|school|college/.test(k)) return /brick/.test(m) ? 1 : (b.id % 3 ? 3 : 1);
  if (/office|commercial|retail|parking|train_station|public|civic|government|hotel|supermarket/.test(k)) return /glass/.test(m) ? 5 : /brick/.test(m) ? 1 : Math.hypot(cen[0] - CENTER[0], cen[1] - CENTER[1]) < 700 ? 0 : (b.l >= 4 ? 5 : b.id % 2 ? 3 : 1);
  if (/detached|house|semidetached|bungalow|villa|farm|kindergarten/.test(k)) return /brick|stone/.test(m) ? 1 : /plaster/.test(m) ? 0 : 2;
  if (k === 'terrace') return /brick/.test(m) ? 1 : /plaster/.test(m) ? 0 : b.id % 3 ? 2 : 1;
  if (/brick/.test(m)) return 1; if (/wood/.test(m)) return 2;
  if (/apartments|residential|dormitory/.test(k)) return Math.hypot(cen[0] - CENTER[0], cen[1] - CENTER[1]) < 780 ? 0 : (b.id % 5 < 2 ? 1 : 3);
  return A < 45 ? 8 : A < 260 ? (Math.hypot(cen[0] - CENTER[0], cen[1] - CENTER[1]) < 700 ? 0 : 2) : 3;
}
function obb(p) { // min-area box aligned to an edge
  let best = null; for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length, dx = p[j] - p[i], dz = p[j + 1] - p[i + 1], l = Math.hypot(dx, dz); if (l < 1.5) continue; const c = dx / l, s = dz / l; let a = 1e9, b = -1e9, d = 1e9, e = -1e9; for (let k = 0; k < p.length; k += 2) { const u = p[k] * c + p[k + 1] * s, v = -p[k] * s + p[k + 1] * c; a = Math.min(a, u); b = Math.max(b, u); d = Math.min(d, v); e = Math.max(e, v); } const A = (b - a) * (e - d); if (!best || A < best.A) best = { A, c, s, a, b, d, e }; } return best;
}
const cleanRing = p => { const o = []; const n = p.length / 2; for (let i = 0; i < n; i++) { const q = (i + n - 1) % n, r = (i + 1) % n; const ax = p[i * 2] - p[q * 2], az = p[i * 2 + 1] - p[q * 2 + 1], bx = p[r * 2] - p[i * 2], bz = p[r * 2 + 1] - p[i * 2 + 1]; const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz); if (la < .15) continue; if (Math.abs(ax * bz - az * bx) / (la * lb + 1e-6) < .015 && ax * bx + az * bz > 0) continue; o.push(p[i * 2], p[i * 2 + 1]); } return o.length >= 6 ? o : Array.from(p); };
function inset(p, d) { const n = p.length / 2, o = []; for (let i = 0; i < n; i++) { const q = (i + n - 1) % n, r = (i + 1) % n; let ax = p[i * 2] - p[q * 2], az = p[i * 2 + 1] - p[q * 2 + 1], bx = p[r * 2] - p[i * 2], bz = p[r * 2 + 1] - p[i * 2 + 1]; const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz); ax /= la; az /= la; bx /= lb; bz /= lb; const nx1 = -az, nz1 = ax, nx2 = -bz, nz2 = bx; const k = 1 + nx1 * nx2 + nz1 * nz2; const s = d / Math.max(k, .35); o.push(p[i * 2] + (nx1 + nx2) * s, p[i * 2 + 1] + (nz1 + nz2) * s); } return o; }

export const doors = []; // instanced later {x,z,y,a,main}
export const balconies = [];
export function buildAll(shops, onProgress) {
  const doorG = new Grid(24); const D = MAP.p.door; for (let i = 0; i < D.length; i += 3) doorG.add([D[i] / 10, D[i + 1] / 10, D[i] / 10, D[i + 1] / 10], { x: D[i] / 10, z: D[i + 1] / 10, m: D[i + 2] });
  const shopG = new Grid(24); for (const s of shops) shopG.add([s[0] / 10, s[1] / 10, s[0] / 10, s[1] / 10], s);
  const skipOutline = new Set([28178610]); // cathedral: use its mapped parts instead
  for (const b of MAP.b) {
    if (Math.abs(area(b.p)) < 200 && !(b.l > 0) && (deckAt((b.bb[0] + b.bb[2]) / 2, (b.bb[1] + b.bb[3]) / 2) !== null || Array.from({ length: b.p.length / 2 }, (_, i) => deckAt(b.p[i * 2], b.p[i * 2 + 1])).some(d => d !== null))) continue; // stores under bridges
    if (skipOutline.has(b.id)) { addWalls(b.p, heightAt(1602, -695), 40); continue; }
    if (b.part && !(b.H > 30)) continue;
    let p = cleanRing(b.p); if (area(p) < 0) { const q = []; for (let i = p.length - 2; i >= 0; i -= 2) q.push(p[i], p[i + 1]); p = q; } // now positive area in x,z (z down)
    const A = area(p), bb = bbox(p), cen = [(bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2]; if (A < 4) continue;
    const cv = CAMPUS[b.id], r = rng(b.id % 1e6 + 7), st = cv ? cv.st : classify(b, A, cen), B = chunk(cen[0], cen[1]); let y0 = 1e9, yM = -1e9; for (let i = 0; i < p.length; i += 2) { const h = heightAt(p[i], p[i + 1]); y0 = Math.min(y0, h); yM = Math.max(yM, h); } y0 -= .25; const plinth = yM - y0;
    let fl = b.l || (st === 8 ? 1 : st === 2 ? (r() < .5 ? 1 : 2) : st === 0 ? 3 : A > 1500 ? 2 : st === 3 ? 3 : 2); if (st === 9 && b.id === 94811818) fl = 1; if (st === 5 && !b.l) fl = 4;
    if (cv) fl = cv.fl; const fh = cv ? cv.fh : st === 8 ? 2.5 : st === 2 ? 2.7 : st === 0 ? 3.35 : st === 6 ? 5 : st === 5 || st === 4 ? 3.7 : st === 9 ? 4.4 : 2.95;
    let shape = b.rs || (st === 2 || st === 0 && A < 900 ? 'gabled' : st === 8 ? (A < 60 ? 'gabled' : 'skillion') : st === 9 ? 'hipped' : st === 1 && A < 300 ? 'gabled' : 'flat'); if (/many|saltbox|quad|double|side_/.test(shape)) shape = 'gabled'; if (st === 0 && !b.rs && b.rl === 0 && fl > 3 && r() < .5) shape = 'flat';
    if (cv) shape = cv.shape; let hWall = b.H ? b.H - (b.rh || 0) - (b.m || 0) : fl * fh + (st === 0 ? .5 : .25) + Math.min(plinth, 2.5); if (st === 8 && b.k === 'allotment_house') hWall = 2.4 + plinth; const base = y0 + (b.m || 0);
    const col = lin(cv ? cv.col : b.c && b.c === 0xe0bd6a ? ['#d9b36c', '#d2a765', '#dcc084', '#c99b5c'][b.id % 4] : b.c ? '#' + b.c.toString(16).padStart(6, '0') : (TINT[st] || TINT[1])[Math.floor(r() * (TINT[st] || TINT[1]).length)]); if (b.id === 39439589) { col[0] = .56; col[1] = .61; col[2] = .63; shape = 'flat'; }
    const rs = cv ? cv.rs || (shape === 'flat' ? 22 : 21) : b.rm === 'copper' || b.k === 'cathedral' || st === 7 ? 23 : shape === 'flat' ? 22 : /metal/.test(b.rm || '') || st === 9 ? 21 : st === 0 ? (r() < .6 ? 21 : 20) : st === 8 && r() < .5 ? 21 : 20;
    const rcol = lin(cv ? cv.rc : b.rc ? '#' + b.rc.toString(16).padStart(6, '0') : b.id === 94811818 ? '#3b3f47' : RTINT[rs][Math.floor(r() * RTINT[rs].length)]);
    const seed = r() * 100; const near = Math.hypot(cen[0] - CENTER[0], cen[1] - CENTER[1]) < 760;
    // shopfront edges
    const shopHits = []; if (near || /retail|commercial|supermarket/.test(b.k)) shopG.q(bb[0] - 8, bb[1] - 8, bb[2] + 8, bb[3] + 8, s => { shopHits.push([s[0] / 10, s[1] / 10]); });
    const rings = [p, ...(b.h || []).map(h => { let q = cleanRing(h); if (area(q) > 0) { const t = []; for (let i = q.length - 2; i >= 0; i -= 2) t.push(q[i], q[i + 1]); q = t; } return q; })];
    const y1 = base + hWall; const info = { b, p, st, fl, fh, hWall, y0: base, y1, cen, bb, edges: [] }; infos.set(b.id, info);
    if (cv?.cube) { cube(B, p, base, y1, col, rcol, seed, info); addWalls(inset(p, 3.2), base, y1); continue; }
    if (b.k !== 'roof') rings.forEach((q, ri) => {
      let per = 0; const thru = new Set(); for (let i = 0; i < q.length; i += 2) {
        const j = (i + 2) % q.length, ax = q[i], az = q[i + 1], bx = q[j], bz = q[j + 1], len = Math.hypot(bx - ax, bz - az); if (len < .05) continue; const nx = (bz - az) / len, nz = -(bx - ax) / len;
        let gt = 0; if (st !== 7 && st !== 8 && ri === 0) for (const s of shopHits) { const e = segDist(s[0], s[1], ax, az, bx, bz); if (e.d < 11 && len > 4) { const mx = (ax + bx) / 2 + nx * 5, mz = (az + bz) / 2 + nz * 5; let st2 = false; rGrid.q(mx - 4, mz - 4, mx + 4, mz + 4, r => { for (let k = 0; k + 3 < r.p.length && !st2; k += 2) if (segDist(mx, mz, r.p[k], r.p[k + 1], r.p[k + 2], r.p[k + 3]).d < 5) st2 = true; }); if (st2) gt = 1; } }
        const S = seed + ri + i * .37; const V = (x, y, z, u, v) => B.v(x, y, z, nx, 0, nz, u, v, len, hWall, st, fl, S, gt + (plinth > .1 ? Math.min(plinth, 3) * .1 : 0), col);
        const part = (s0, s1, ya, yb) => { if (s1 - s0 < .01 || yb - ya < .01) return; const X = s => lerp(ax, bx, s / len), Z = s => lerp(az, bz, s / len), v0 = ya - base, v1 = yb - base; V(X(s1), ya, Z(s1), len - s1, v0); V(X(s0), ya, Z(s0), len - s0, v0); V(X(s0), yb, Z(s0), len - s0, v1); V(X(s1), ya, Z(s1), len - s1, v0); V(X(s0), yb, Z(s0), len - s0, v1); V(X(s1), yb, Z(s1), len - s1, v1); if (!(b.m > 3)) addWalls([X(s0), Z(s0), X(s1), Z(s1)], ya, yb); };
        const cut = b.m > 0 ? [] : archways(ax, az, bx, bz, len, y1).filter(c => c[2] > base + 1.8); let s = 0; for (const c of cut) { part(s, c[0], base, y1); part(c[0], c[1], c[2], y1); s = c[1]; thru.add(c[3]); } part(s, len, base, y1);
        if (ri === 0) info.edges.push({ ax, az, bx, bz, len, nx, nz, gt, pass: cut.length });
        per += len;
      }
      for (const r of thru) if (!(r.pb ||= new Set()).has(b.id)) { r.pb.add(b.id); passage(B, r, p, y1); }
    });
    else for (let i = 0; i < p.length; i += 2) { const x = p[i], z = p[i + 1], g = heightAt(x, z), s = .09; for (const [dx, dz, nx, nz] of [[1, 0, 0, 1], [-1, 0, 0, -1], [0, 1, -1, 0], [0, -1, 1, 0]]) { const V = (k, y) => B.v(x + nx * s + dx * s * k, y, z + nz * s + dz * s * k, nx, 0, nz, 0, 0, .1, .1, 8, 1, 0, 0, [.2, .2, .2]); V(-1, g); V(1, g); V(1, y1); V(-1, g); V(1, y1); V(-1, y1); } }
    if (cv?.canopy) { const ov = inset(p, -2.6), t = y1 + .1; flat(B, [ov], t + .55, 22, rcol); slab(B, ov, t, t + .55, [.16, .17, .18]); info.top = t + .55; } else roof(B, p, rings, shape, y1, rs, rcol, col, b, st, A, hWall, seed, r, info); if (cv?.cornice) { const ov = inset(p, -.35); slab(B, ov, y1 - .1, y1 + .75, [.78, .77, .73]); }
    // balconies on slab blocks
    if ((st === 3 || st === 1 && fl > 2) && fl >= 3 && /apartments|residential|dormitory|yes/.test(b.k)) { const E = info.edges.slice().sort((a, c) => c.len - a.len), e = E[0]; if (e && e.len > 12) { const side = E[1] && Math.abs(E[1].len - e.len) < 2 && (E[1].nz > e.nz) ? E[1] : e; const bay = 3.1, nb = Math.max(1, Math.floor(side.len / bay)), bw = side.len / nb; for (let k = 1; k < nb - 1; k += 3) for (let f = 1; f < fl; f++) { const u = (k + 1) * bw / side.len; balconies.push({ x: lerp(side.bx, side.ax, u), z: lerp(side.bz, side.az, u), y: base + (hWall / fl) * f, a: Math.atan2(side.nx, side.nz), c: (b.id >> 2) % 4 }); } } }
    // mapped entrances
    if (st !== 8 && st !== 7) doorG.q(bb[0] - 1, bb[1] - 1, bb[2] + 1, bb[3] + 1, d => { if (d.done) return; for (const e of info.edges) { const s = segDist(d.x, d.z, e.ax, e.az, e.bx, e.bz); if (s.d < .5 && e.len > 1.4) { d.done = 1; doors.push({ x: s.x, z: s.y, y: Math.max(base + .2, heightAt(s.x + e.nx, s.y + e.nz)), a: Math.atan2(e.nx, e.nz), m: d.m, s: st }); break; } } });
  }
  for (const [k, B] of chunks) { const g = B.geo(); g.computeBoundingSphere(); chunks.set(k, g); }
  return chunks;
}
// Studenthuset: a cube of perforated red cassettes hovering over a glazed ground floor
function wallRing(B, q, y0, y1, st, fl, seed, col) { for (let i = 0; i < q.length; i += 2) { const j = (i + 2) % q.length, ax = q[i], az = q[i + 1], bx = q[j], bz = q[j + 1], len = Math.hypot(bx - ax, bz - az); if (len < .05) continue; const nx = (bz - az) / len, nz = -(bx - ax) / len, V = (x, y, z, u, v) => B.v(x, y, z, nx, 0, nz, u, v, len, y1 - y0, st, fl, seed + i * .37, 0, col); V(bx, y0, bz, 0, 0); V(ax, y0, az, len, 0); V(ax, y1, az, len, y1 - y0); V(bx, y0, bz, 0, 0); V(ax, y1, az, len, y1 - y0); V(bx, y1, bz, 0, y1 - y0); } }
function slab(B, q, y0, y1, col) { for (let i = 0; i < q.length; i += 2) { const j = (i + 2) % q.length, a = [q[i], y0, q[i + 1]], b = [q[j], y0, q[j + 1]], c = [b[0], y1, b[2]], d = [a[0], y1, a[2]]; tri(B, b, a, d, 24, col); tri(B, b, d, c, 24, col); } const cs = []; for (let i = 0; i < q.length; i += 2) cs.push(new THREE.Vector2(q[i], q[i + 1])); for (const t of THREE.ShapeUtils.triangulateShape(cs, [])) { const v = t.map(i => [cs[i].x, y0, cs[i].y]); const ny = (v[1][2] - v[0][2]) * (v[2][0] - v[0][0]) - (v[1][0] - v[0][0]) * (v[2][2] - v[0][2]); ny < 0 ? tri(B, ...v, 24, col) : tri(B, v[0], v[2], v[1], 24, col); } }
function cube(B, p, y0, y1, col, rcol, seed, info) { const g = y0 + 7.2, q = inset(p, 3.2); wallRing(B, q, y0, g + .1, 18, 3, seed, [.03, .032, .035]); slab(B, p, g, g + .3, [.12, .05, .05]); wallRing(B, p, g + .3, y1, 12, 1, seed, col); flat(B, [p], y1 - .6, 22, rcol); for (let i = 0; i < q.length; i += 2) { const j = (i + 2) % q.length; info.edges.push((() => { const len = Math.hypot(q[j] - q[i], q[j + 1] - q[i + 1]); return { ax: q[i], az: q[i + 1], bx: q[j], bz: q[j + 1], len, nx: (q[j + 1] - q[i + 1]) / len, nz: -(q[j] - q[i]) / len, gt: 0 }; })()); } const c = info.cen; box(B, [c[0], 0, c[1] - 6], 1, 0, 9, 7, y1 - .6, y1 + 3.4, 24, [.30, .06, .055]); info.top = y1; }
function addWalls(q, y0, y1) { for (let i = 0; i < (q.length === 4 ? 2 : q.length); i += 2) { const j = (i + 2) % q.length, s = { ax: q[i], az: q[i + 1], bx: q[j], bz: q[j + 1], y0, y1 }; wallGrid.add([Math.min(s.ax, s.bx), Math.min(s.az, s.bz), Math.max(s.ax, s.bx), Math.max(s.az, s.bz)], s); } }
export const addWall = (ax, az, bx, bz, y0, y1) => addWalls([ax, az, bx, bz].slice(0, 4), y0, y1);

function tri(B, a, b, c, st, col, uvf) { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l; for (const q of [a, b, c]) { const uv = uvf ? uvf(q) : [q[0], q[2]]; B.v(q[0], q[1], q[2], nx, ny, nz, uv[0], uv[1], 1, 1, st, 1, 0, 0, col); } }
const up = (B, a, b, c, st, col, uvf) => { const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]); ny >= 0 ? tri(B, a, b, c, st, col, uvf) : tri(B, a, c, b, st, col, uvf); };
function flat(B, rings, y, st, col) { const cs = rings.map(r => { const o = []; for (let i = 0; i < r.length; i += 2) o.push(new THREE.Vector2(r[i], r[i + 1])); return o; }); let T; try { T = THREE.ShapeUtils.triangulateShape(cs[0], cs.slice(1)); } catch { return; } const all = cs.flat(); for (const t of T) up(B, ...t.map(i => [all[i].x, y, all[i].y]), st, col); }
function roof(B, p, rings, shape, y, rs, rc, wc, b, st, A, hWall, seed, r, info) {
  const n = p.length / 2, O = obb(p); const wCol = st === 2 || st === 8 ? [.8, .79, .75] : [.42, .41, .39];
  if (/pyramidal|dome/.test(shape) || b.part && b.H > 30 && b.rh && shape !== 'gabled') { const cx = info.cen[0], cz = info.cen[1]; let rh = b.rh || Math.min(8, Math.sqrt(A) * .35); if (b.id === 419831759 || b.id === 419831761) rh = 27; for (let i = 0; i < n; i++) { const j = (i + 1) % n; const a = [p[i * 2], y, p[i * 2 + 1]], c = [p[j * 2], y, p[j * 2 + 1]]; const l = Math.hypot(c[0] - a[0], c[2] - a[2]); up2(B, a, c, [cx, y + rh, cz], rs, rc, [cx, cz], l); } info.top = y + rh; return; }
  const fill = O ? A / O.A : 0;
  if ((shape === 'gabled' || shape === 'gambrel' || shape === 'half-hipped') && O && fill > .78 && rings.length === 1) {
    let { c, s, a, b: bb, d, e } = O; let L = bb - a, Wd = e - d; let swap = Wd > L; if (swap) { [c, s, a, bb, d, e] = [-s, c, d, e, -bb, -a]; L = bb - a; Wd = e - d; }
    const eave = st === 7 ? .3 : .45, pitch = b.rh ? b.rh / (Wd / 2) : shape === 'gambrel' ? .95 : st === 8 ? .42 : Math.min(.75, 4.6 / (Wd / 2)), rh = b.rh || pitch * Wd / 2; const w = (u, v, h) => [u * c - v * s, y + h, u * s + v * c], mid = (d + e) / 2, drop = pitch * eave;
    const uvf = q => { const v = -q[0] * s + q[2] * c; return [q[0] * c + q[2] * s, Math.hypot(Math.abs(v - mid), (q[1] - y))]; }; const prof = shape === 'gambrel' ? [[-eave, -drop], [Wd * .16, rh * .62], [Wd / 2, rh]] : [[-eave, -drop], [Wd / 2, rh]];
    for (const sd of [0, 1]) for (let k = 0; k + 1 < prof.length; k++) { const [o0, h0] = prof[k], [o1, h1] = prof[k + 1], v0 = sd ? e - o0 : d + o0, v1 = sd ? e - o1 : d + o1; const P = w(a - eave, v0, h0), Q = w(bb + eave, v0, h0), R = w(bb + eave, v1, h1), T = w(a - eave, v1, h1); up(B, P, Q, R, rs, rc, uvf); up(B, P, R, T, rs, rc, uvf);
      // fascia boards on gables and along the eave
      if (st !== 7) { const fb = .2; for (const g of [a - eave, bb + eave]) { const X0 = w(g, v0, h0), X1 = w(g, v1, h1), Y0 = [X0[0], X0[1] - fb, X0[2]], Y1 = [X1[0], X1[1] - fb, X1[2]]; tri(B, X0, X1, Y1, 24, wCol); tri(B, X0, Y1, Y0, 24, wCol); tri(B, X1, X0, Y0, 24, wCol); tri(B, X1, Y0, Y1, 24, wCol); } if (!k) { const Y0 = [P[0], P[1] - fb, P[2]], Y1 = [Q[0], Q[1] - fb, Q[2]]; tri(B, P, Q, Y1, 24, wCol); tri(B, P, Y1, Y0, 24, wCol); tri(B, Q, P, Y0, 24, wCol); tri(B, Q, Y0, Y1, 24, wCol); } } }
    for (const g of [a, bb]) { const len = Wd, V = (v, h) => { const q = w(g, v, h); const nx = (g === a ? -1 : 1) * c, nz = (g === a ? -1 : 1) * s; return [q, nx, nz, g === a ? v - d : e - v, hWall + h]; }; const T = shape === 'gambrel' ? [[d, 0], [d + Wd * .16, rh * .62], [mid, rh], [e - Wd * .16, rh * .62], [e, 0]] : [[d, 0], [mid, rh], [e, 0]]; for (let k = 1; k + 1 < T.length; k++) { let tr = [T[0], T[k], T[k + 1]]; if (g === a) tr = [tr[0], tr[2], tr[1]]; for (const [v, h] of tr) { const [q, nx, nz, u, vv] = V(v, h); B.v(q[0], q[1], q[2], nx, 0, nz, u, vv, len, hWall, st, info.fl, seed, 0, wc); } } }
    if (st === 2 || st === 0 || st === 1) { const u = lerp(a, bb, .25 + .5 * r()), v = mid + (r() - .5) * 1.4; box(B, w(u, v, 0), c, s, .38, .32, y + rh - 1.2, y + rh + .85, 24, [.28, .13, .1]); }
    info.top = y + rh; return;
  }
  if (shape !== 'flat' && shape !== 'skillion' && shape !== 'round' && rings.length === 1 || st === 9 || (shape === 'gabled' && A < 4000)) {
    // hipped / complex footprint: slope inward, small ridge deck on top
    const minW = O ? Math.min(O.b - O.a, O.e - O.d) : 8; const est = 2 * A / (perim(p)); let d = Math.min(est * .9, minW * .47, shape === 'mansard' ? 3 : 7), q = inset(p, d), g = 0; const ok = q => { for (let i = 0; i < n; i++) { const j = (i + 1) % n; if ((q[j * 2] - q[i * 2]) * (p[j * 2] - p[i * 2]) + (q[j * 2 + 1] - q[i * 2 + 1]) * (p[j * 2 + 1] - p[i * 2 + 1]) < 0) return false; } return area(q) > 0; }; while (!ok(q) && g++ < 12) { d *= .8; q = inset(p, d); }
    if (g < 12) { const ov = inset(p, -.4), pt = b.id === 94811818 ? .62 : shape === 'mansard' ? 1.3 : .6, rh = b.rh || Math.min(d * pt, 6), dr = .4 * pt; for (let i = 0; i < n; i++) { const j = (i + 1) % n, a = [ov[i * 2], y - dr, ov[i * 2 + 1]], c = [ov[j * 2], y - dr, ov[j * 2 + 1]], e = [q[j * 2], y + rh, q[j * 2 + 1]], f = [q[i * 2], y + rh, q[i * 2 + 1]]; const l = Math.hypot(c[0] - a[0], c[2] - a[2]) || 1, tx = (c[0] - a[0]) / l, tz = (c[2] - a[2]) / l, uvf = v => [(v[0] - a[0]) * tx + (v[2] - a[2]) * tz, Math.hypot((v[0] - a[0]) * -tz + (v[2] - a[2]) * tx, v[1] - a[1])]; up(B, a, c, e, rs, rc, uvf); up(B, a, e, f, rs, rc, uvf); const a2 = [a[0], a[1] - .2, a[2]], c2 = [c[0], c[1] - .2, c[2]]; tri(B, a, c, c2, 24, wCol); tri(B, a, c2, a2, 24, wCol); tri(B, c, a, a2, 24, wCol); tri(B, c, a2, c2, 24, wCol); } flat(B, [q], y + rh, rs === 20 ? 22 : rs, rc); info.top = y + rh; if (rings.length > 1) flat(B, rings, y - .02, 22, rc); if (st === 9 || st === 0) for (let k = 0; k < 2; k++) { const i = Math.floor(r() * n); box(B, [lerp(q[i * 2], info.cen[0], .35), 0, lerp(q[i * 2 + 1], info.cen[1], .35)], 1, 0, .5, .4, y + rh - .8, y + rh + 1.2, 24, [.26, .13, .1]); } return; }
  }
  // flat: parapet + rooftop plant
  flat(B, rings, y, 22, rc); info.top = y; if (st !== 8 && A > 60) { const ov = inset(p, -.06), iv = inset(p, .28), ph = .45, pc = [.3, .3, .3]; for (let i = 0; i < n; i++) { const j = (i + 1) % n; const a = [ov[i * 2], y - .18, ov[i * 2 + 1]], c = [ov[j * 2], y - .18, ov[j * 2 + 1]], a1 = [a[0], y + ph, a[2]], c1 = [c[0], y + ph, c[2]], e = [iv[i * 2], y + ph, iv[i * 2 + 1]], f = [iv[j * 2], y + ph, iv[j * 2 + 1]], e0 = [e[0], y, e[2]], f0 = [f[0], y, f[2]]; tri(B, a, a1, c1, 24, pc); tri(B, a, c1, c, 24, pc); up(B, a1, c1, f, 24, pc); up(B, a1, f, e, 24, pc); tri(B, e0, f, e, 24, pc); tri(B, e0, f0, f, 24, pc); } }
  if (A > 350 && O && st !== 8 && st !== 7) { const k = 1 + Math.floor(r() * 3); for (let i = 0; i < k; i++) { const x = lerp(info.bb[0], info.bb[2], .25 + r() * .5), z = lerp(info.bb[1], info.bb[3], .25 + r() * .5), s = 1.5 + r() * 2.5; if (inPoly(p, x, z) && inPoly(p, x + s, z) && inPoly(p, x - s, z) && inPoly(p, x, z + s) && inPoly(p, x, z - s)) box(B, [x, 0, z], O.c, O.s, s, s * .6, y, y + 1.3 + r() * 1.4, 24, r() < .5 ? [.35, .36, .37] : [.5, .5, .49]); } }
}
const perim = p => { let s = 0; for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; s += Math.hypot(p[j] - p[i], p[j + 1] - p[i + 1]); } return s; };
function up2(B, a, c, t, rs, rc, o, l) { const uvf = q => q === t ? [l / 2, Math.hypot(t[1] - a[1], l / 2)] : q === a ? [0, 0] : [l, 0]; const nx = (c[1] - a[1]) * (t[2] - a[2]) - (c[2] - a[2]) * (t[1] - a[1]), nz = (c[0] - a[0]) * (t[1] - a[1]) - (c[1] - a[1]) * (t[0] - a[0]); const out = (a[0] - o[0]) * nx + (a[2] - o[1]) * nz; out > 0 ? tri(B, a, c, t, rs, rc, uvf) : tri(B, a, t, c, rs, rc, uvf); }
export function box(B, c0, c, s, hx, hz, y0, y1, st, col) { const w = (u, v, y) => [c0[0] + u * c - v * s, y, c0[2] + u * s + v * c]; const P = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]]; for (let i = 0; i < 4; i++) { const a = P[i], b = P[(i + 1) % 4]; tri(B, w(a[0], a[1], y0), w(a[0], a[1], y1), w(b[0], b[1], y1), st, col); tri(B, w(a[0], a[1], y0), w(b[0], b[1], y1), w(b[0], b[1], y0), st, col); } up(B, w(-hx, -hz, y1), w(hx, -hz, y1), w(hx, hz, y1), st, col); up(B, w(-hx, -hz, y1), w(hx, hz, y1), w(-hx, hz, y1), st, col); }

const relief = { value: null }; export const needRelief = () => { relief.value ||= wallArray(); }; // Lite never samples it, so it is not generated there
export function facadeMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .9, metalness: 0 });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uNight: U.night, uWet: U.wetV, uSn: FX.snow, tNo: U.noise, uT: U.time, uFn: FX.noise, uNm: FX.normals, tRl: relief });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
attribute vec2 aUv,aDim; attribute vec4 aSt; varying vec2 vU; flat varying vec2 vD; flat varying vec4 vS; varying vec3 vWP; flat varying vec3 vWN;`).replace('#include <begin_vertex>', `#include <begin_vertex>
 vU=aUv; vD=aDim; vS=aSt; vWP=position; vWN=normal;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec2 vU; flat varying vec2 vD; flat varying vec4 vS; varying vec3 vWP; flat varying vec3 vWN; uniform float uNight,uWet,uT,uFn,uNm,uSn; uniform sampler2D tNo; uniform mediump sampler2DArray tRl;
${NOISE}
float gR,gM,gBump; vec3 gE; vec3 gNt; vec2 gDx,gDy;
void relief(float l,vec2 p,vec2 s,float k,inout vec3 c){ vec4 q=textureGrad(tRl,vec3(p/s,l),gDx/s,gDy/s); gNt.xy=(q.xy*2.-1.)*k; c*=mix(1.,q.a,.75); }
float h11(float p){ return fract(sin(p*127.1)*43758.5453); } float h21(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float box2(vec2 p,vec2 b){ vec2 d=abs(p)-b; return max(d.x,d.y); }
float brick(vec2 p,vec2 s,float g,out float id){ p/=s; float r=floor(p.y); p.x+=.5*mod(r,2.); vec2 c=floor(p); id=h21(c); vec2 f=abs(fract(p)-.5); vec2 e=(.5-f)*s; return smoothstep(0.,g,min(e.x,e.y)); }
vec3 room(vec2 q,vec3 rd,vec2 sz,float seed,float lit,float shop){ // cheap interior mapping; q = position on glass, room is sz wide, 4m deep
 vec3 b=vec3(sz*.5,shop>.5?6.:3.6); vec3 ro=vec3(q,0.); vec3 iv=1./(rd+1e-4); vec3 t=max((-vec3(b.xy,0.)-ro)*iv,(vec3(b.xy,b.z)-ro)*iv); float k=min(t.x,min(t.y,t.z)); vec3 h=ro+rd*k; vec3 wall=mix(vec3(.62,.55,.45),vec3(.5,.56,.58),h11(seed)); wall=mix(wall,vec3(.55,.3,.22),step(.8,h11(seed+3.))); float sh=1.;
 if(k==t.y){ wall=h.y>0.?vec3(.8):vec3(.32,.22,.14); } if(k==t.z&&shop>.5){ vec2 q=vec2(h.x/.16+seed*3.,(h.y+sz.y*.5)/.42); float bk=step(.16,fract(q.y))*step(.12,fract(q.x)); vec2 c=floor(q); float hv=h21(c+seed); float ht=step(fract(q.y),.35+.55*hv); vec3 pc=.35+.5*cos(6.28*(hv*2.+vec3(0.,.33,.67))); float zone=step(.42,h21(vec2(floor(h.x/1.7+seed),seed))); wall=mix(wall*.55,mix(wall*.3,pc,bk*ht),zone); } else if(k==t.z){ float f=step(.0,box2(h.xy-vec2((h11(seed+1.)-.5)*sz.x*.5,.1),vec2(.45,.32))); wall*=mix(vec3(.45,.5,.6),vec3(1.),f); wall*=mix(.45,1.,step(-sz.y*.18+.25*step(.3,sin(h.x*2.+seed)),h.y)); } 
 float fall=1.-h.z/b.z*.55; vec3 warm=mix(vec3(1.,.66,.36),vec3(1.,.86,.66),h11(seed+7.)); if(shop>.5) warm=mix(vec3(1.,.72,.42),vec3(.95,.95,1.),step(.6,h11(seed+7.))); return wall*fall*mix(vec3(.05,.055,.06),warm*(shop>.5?2.6:1.5),lit); }
`).replace('#include <color_fragment>', `
 gDx=dFdx(vU); gDy=dFdy(vU); vec3 base=vColor.rgb; gR=.9; gM=0.; gE=vec3(0.); gNt=vec3(0.); float st=floor(vS.x+.5), fl=vS.y, seed=vS.z, gt=floor(vS.w+.5), pl=fract(vS.w+.0001)*10.; if(vS.w<.0001) pl=0.;
 vec4 nA=texture2D(tNo,(vWP.xz+vWP.y*.7)*.06), nB=texture2D(tNo,vec2(vWP.x+vWP.z,vWP.y)*.35); float dist=length(vWP-cameraPosition); float fw=max(fwidth(vU.x),fwidth(vU.y));
 vec3 T=normalize(cross(vec3(0.,1.,0.),vWN)); vec3 Vw=normalize(cameraPosition-vWP); vec3 vt=vec3(dot(Vw,T),Vw.y,max(dot(Vw,vWN),.08));
 if(st<19.5){
  float L=vD.x,Hh=vD.y; vec2 uv=vU; float v0=uv.y; float body=max(Hh-pl,1.); uv.y-=pl;
  vec2 bay=vec2(3.,body/max(fl,1.)); vec2 win=vec2(1.3,1.35); float sill=.95; float dep=.13; vec3 frameC=vec3(.82,.81,.78); float hasW=1.; float muX=1.,muY=0.;
  float bid; vec3 wall=base;
  if(st==0.||st==9.){ bay.x=2.35; win=vec2(1.05,1.65); sill=.9; dep=.2; muY=.62; wall=base*(.82+.3*nA.r)*(.93+.14*nB.b); if(st==9.){bay.x=2.6; win=vec2(1.2,2.1); sill=1.15; } if(mod(floor(seed*7.),3.)==0.&&st==0.) frameC=vec3(.23,.17,.12); if(mod(floor(seed*7.),5.)==1.) frameC=vec3(.12,.22,.2); }
  else if(st==1.){ float g=brick(uv,vec2(.25,.075),.012,bid); float fd=smoothstep(.035,.008,fw); wall=mix(base*.92,mix(vec3(.5,.47,.43)*.7,base*(.72+.56*bid),g),fd)*(.82+.32*nA.r); gR=.88; win=vec2(1.5,1.35); }
  else if(st==2.){ float bx=fract(uv.x/.16); float g=smoothstep(0.,.1,bx)*smoothstep(1.,.9,bx); float fd=smoothstep(.06,.012,fw); wall=base*mix(.93,mix(.62,1.,g)*(.92+.14*h11(floor(uv.x/.16)+seed)),fd)*(.86+.24*nA.r); win=vec2(1.15,1.25); bay.x=3.2; float cb=min(uv.x,L-uv.x); if(cb<.13&&v0<Hh){ wall=vec3(.8,.79,.75); hasW=0.; } }
  else if(st==3.){ float px=abs(fract(uv.x/3.1+.5)-.5)*3.1, py=abs(fract(uv.y/bay.y+.02)-.02)*bay.y; float j=smoothstep(0.,.02+fw,min(px,abs(py))); wall=base*mix(.7,1.,j)*(.8+.32*nA.r)*(.94+.12*nB.b); bay.x=3.1; win=vec2(1.9,1.35); }
  else if(st==4.){ float f=floor(uv.y/bay.y); vec3 lo=vec3(.62,.55,.42)*(.9+.2*nA.r); float rr=fract(uv.y/.2); vec3 hi=base*mix(1.05,.75+.35*smoothstep(0.,.25,rr),smoothstep(.07,.02,fw)); wall=f<1.?lo:hi; if(f>=1.){ gM=.12; gR=.5;} bay.x=3.6; win=vec2(1.9,1.25); sill=1.1; frameC=vec3(.16,.2,.24); }
  else if(st==5.){ bay.x=1.5; win=vec2(1.42,bay.y-.55); sill=.28; dep=.03; wall=base*.8; frameC=vec3(.2,.22,.24); gM=.6; gR=.4; muX=0.; }
  else if(st==6.){ float rr=fract(uv.x/.3); wall=base*mix(1.,.72+.4*smoothstep(0.,.3,rr)*smoothstep(1.,.7,rr),smoothstep(.1,.03,fw))*(.85+.25*nA.r); gM=.35; gR=.5; bay.x=6.; win=vec2(3.2,.9); sill=bay.y-1.6; hasW=step(1.,floor(uv.y/bay.y)+step(.55,h11(seed))); dep=.08; }
  else if(st==7.){ float g=brick(uv+nB.rg*.06,vec2(.85,.38),.03,bid); wall=base*(.62+.42*bid)*mix(.72,1.,g)*(.75+.5*nA.r); gR=.95; hasW=0.;
    float bw=L/max(1.,floor(L/5.6)); vec2 q=vec2(fract(uv.x/bw)*bw-bw*.5,uv.y-Hh*.5); float hh=Hh*.3; if(L>7.&&Hh<40.){ float ww=1.05; float d=q.y<hh?box2(q-vec2(0.,0.),vec2(ww,hh)):max(length(vec2(abs(q.x)+ww*.9,q.y-hh))-ww*1.9,-(q.y-hh)); if(q.y>hh) d=length(vec2(abs(q.x)+ww*.9,q.y-hh))-ww*1.9; if(d<0.){ float mu=smoothstep(.05,.07,abs(abs(q.x)-.0))*smoothstep(.02,.05,abs(fract(q.y*.8)-.5)*1.2); wall=mix(vec3(.2,.19,.17),vec3(.03,.035,.05),mu); gR=mix(.9,.15,mu); gE=vec3(1.,.6,.25)*.35*uNight*mu*(.6+.6*nB.g); } else if(d<.28) wall*=1.25; } float but=abs(fract(uv.x/bw+.5)-.5)*bw; if(but<.5&&L>7.) wall*=.8+.4*but; }
  else if(st==8.){ float bx=fract(uv.x/.14); wall=base*mix(1.02,.8+.25*smoothstep(0.,.2,bx),smoothstep(.05,.015,fw))*(.85+.25*nA.r); hasW=0.; if(L>2.4&&L<30.){ float nb=max(1.,floor(L/2.8)); float bw=L/nb; vec2 q=vec2(fract(uv.x/bw)*bw-bw*.5,uv.y-1.05); if(h11(floor(seed*3.))>.45&&box2(q,vec2(1.12,1.05))<0.){ wall=mix(vec3(.55,.55,.52),vec3(.2,.17,.14),step(.5,h11(seed)))*(.8+.25*smoothstep(0.,.1,fract(uv.y/.5))); } } }
  else if(st==10.){ float rb=fract(uv.y/.24); float rr=smoothstep(0.,.3,rb)*smoothstep(1.,.78,rb); float fd=smoothstep(.2,.035,fw); wall=base*mix(.84,mix(.42,1.14,rr),fd)*(.86+.24*nA.r); gM=.22; gR=.42; bay.x=1.3; win=vec2(1.3,1.15); sill=1.2; dep=.1; frameC=vec3(.035,.03,.035); muX=0.; }
  else if(st==11.){ float e=h11(seed*1.7); vec4 nI=texture2D(tNo,uv*.021+e), nL=texture2D(tNo,uv*.62), nM=texture2D(tNo,uv*.19); wall=base*(.72+.4*nA.r)*(.9+.2*nB.b); float ph=abs(fract(uv.x/3.6)-.5)*3.6; wall*=mix(.7,1.,smoothstep(0.,.03+fw,ph)); float iv=smoothstep(.40,.50,nI.r*.65+nM.g*.35+(e>.28?.12:-.2)-uv.y/Hh*.12)*step(1.5,L); vec3 lf=mix(vec3(.035,.065,.016),vec3(.2,.27,.055),smoothstep(.25,.8,nL.b*.6+nM.r*.5)); lf=mix(lf,vec3(.3,.13,.05),smoothstep(.62,.8,nI.g)*.5); lf*=.55+.9*nL.g; wall=mix(wall,lf,iv); gR=mix(.92,.75,iv);
    vec2 q=vec2(mod(uv.x,7.)-3.5,uv.y-Hh*.66-1.2*sin(floor(uv.x/7.)*2.3)); float cid=h21(vec2(floor(uv.x/7.),floor(seed*9.))); if(cid>.42&&e>.28&&L>9.){ float dC=length(q); if(dC<.95){ vec3 ec=.5+.5*cos(6.28*(cid*3.1+vec3(0.,.33,.67))); wall=dC>.8?vec3(.85):dC>.42&&abs(q.x+q.y)>.18?ec*.75:vec3(.9,.85,.7); gR=.6; } }
    bay.x=3.6; win=vec2(2.6,1.7); sill=.9; hasW=step(iv,.4)*step(uv.y,bay.y); frameC=vec3(.32,.03,.06); }
  else if(st==12.){ vec2 n=max(vec2(1.),floor(vec2(L,Hh)/1.62)); vec2 cs=vec2(L,Hh)/n; vec2 id=floor(uv/cs); vec2 q=(fract(uv/cs)-.5)*cs; float hh=h21(id+floor(seed*7.)); float gv=smoothstep(.0,.035+fw*.6,.5*min(cs.x,cs.y)-max(abs(q.x)/cs.x*min(cs.x,cs.y),abs(q.y)/cs.y*min(cs.x,cs.y))); float bev=1.+.16*smoothstep(.55,.8,q.y/cs.y*2.)-.2*smoothstep(-.55,-.8,q.y/cs.y*2.); vec2 pf=fract(uv/.07)-.5; float per=smoothstep(.2,.3,length(pf)); wall=base*mix(.35,1.,gv)*bev*(.86+.2*hh)*mix(.93,mix(.62,1.,per),smoothstep(.03,.008,fw)); gM=.18; gR=.5; hasW=0.; vec2 w=q-vec2(-.04,.06); vec2 wg=w-vt.xy*.16/vt.z; float dW=box2(w,vec2(.31)); if(dW<0.){ if(box2(wg,vec2(.31))>0.) wall=base*.42; else { float on=step(1.-.5*smoothstep(.02,.7,uNight),fract(hh*7.7)); wall=vec3(.16,.2,.23); gM=.75; gR=.06; gE=vec3(1.,.8,.55)*on*uNight*.5; } } }
  else if(st==13.){ bay.x=2.5; win=vec2(2.05,1.25); sill=.95; dep=.09; frameC=vec3(.6); float bw=L/max(1.,floor((L-.5)/2.5)); float bi=floor(uv.x/bw); float f0=floor(uv.y/bay.y); float vy=uv.y-f0*bay.y; float band=vy<.95?floor(vy/.475):2.+floor((vy-2.2)/.6); if(vWN.x>.7&&L>30.){ float t=clamp(uv.x/L,0.,1.); float h=h21(vec2(bi,f0*5.+band)); vec3 a=mix(vec3(.62,.07,.27),vec3(.3,.18,.5),smoothstep(.2,.55,t)); a=mix(a,vec3(.04,.33,.5),smoothstep(.6,.95,t)); vec3 b2=mix(vec3(.72,.56,.03),vec3(.3,.5,.08),smoothstep(.35,.85,t)); vec3 c2=mix(vec3(.66,.5,.72),vec3(.2,.42,.6),t); wall=mod(band+bi+f0,2.)<1.?b2:(h>.5?a:c2); gR=.4; } else wall=base*(.8+.3*nA.r)*mix(.82,1.,step(.04,fract(uv.y/.6))); if(abs(fract(uv.x/bw+.5)-.5)*bw<.09) wall=vec3(.62,.63,.63); }
  else if(st==14.||st==15.||st==16.){ float g=brick(uv,vec2(.25,.075),.012,bid); float fd=smoothstep(.035,.008,fw); vec3 bs=base; if(st==16.){ float hi=step(Hh*.62,uv.y); float str=step(.86,fract(uv.y/1.25)); bs=mix(mix(base,vec3(.66,.57,.4),str),vec3(.68,.59,.42),hi); if(hi>.5) fd*=.25; } wall=mix(bs*.92,mix(vec3(.4,.36,.32)*.6,bs*(.74+.5*bid),g),fd)*(.84+.28*nA.r); gR=.88; bay.x=2.75; win=vec2(2.1,1.3); sill=1.; dep=.15; frameC=vec3(.13,.03,.035); if(st==15.){ bay.x=3.7; win=vec2(2.9,2.35); sill=.65; frameC=vec3(.5,.52,.52); muY=.0; } if(st==16.){ frameC=vec3(.75,.72,.65); } }
  else if(st==19.){ float g=brick(uv,vec2(.25,.075),.012,bid); float fd=smoothstep(.035,.008,fw); wall=mix(base*.92,mix(vec3(.3,.27,.24)*.7,base*(.6+.75*bid),g),fd)*(.82+.32*nA.r); gR=.88; bay.x=3.3; win=vec2(1.95,1.45); sill=.85; dep=.1; frameC=vec3(.8,.8,.78); }
  else if(st==17.){ float bx=fract(uv.x/.15); wall=uv.y>2.95?base*mix(1.2,.6+.7*smoothstep(0.,.12,bx)*smoothstep(1.,.88,bx),smoothstep(.05,.015,fw)):vec3(.72,.73,.7); bay=vec2(1.7,Hh); win=vec2(1.7,2.35); sill=.5; dep=.06; frameC=vec3(.76,.78,.75); muX=0.; muY=.35; fl=1.; }
  else if(st==18.){ bay.x=1.55; win=vec2(1.55,bay.y-.1); sill=.05; dep=.04; wall=base; frameC=vec3(.04,.043,.047); muX=0.; gM=.5; gR=.4; }
  // storeys & bays
  float f=floor(uv.y/bay.y); float isG=step(f,.5); float shop=step(.5,gt)*isG;
  if(shop>.5){ bay.x=3.4; win=vec2(3.,bay.y-1.15); sill=.35; dep=.16; muX=0.; muY=0.; frameC=vec3(.09,.09,.1); hasW=1.; wall=mix(wall*.9,vec3(.2,.19,.18),.65); }
  float nb=max(1.,floor((L-.5)/bay.x)); float mg=(L<bay.x+.3)?0.:.25; float bw=(L-2.*mg)/nb; float bx=(uv.x-mg)/bw; float bi=floor(bx); vec2 c=vec2((fract(bx)-.5)*bw,uv.y-f*bay.y-sill-win.y*.5); vec2 hs=win*.5; bool rib=st==5.||st==10.||st==17.||st==18.; if(rib) hs.x=bw*.5-.035; if(shop>.5) hs.x=bw*.5-.2; if(bw<win.x+.35&&!rib) hs.x=max(.25,bw*.5-.3);
  if(L<1.5||f>=fl||uv.y<0.||bx<0.||bx>=nb) hasW=0.; if(st==2.&&isG<.5&&f>=fl) hasW=0.;
  float cell=h21(vec2(bi+floor(seed*13.),f*7.+floor(seed*31.)));
  float cov=1.-smoothstep(.35,1.1,fw); // fade detail in the far distance
  vec3 avg=mix(wall,vec3(.13,.15,.17),clamp(hs.x*hs.y*4./(bw*bay.y),0.,.7)*hasW);
  float dW=box2(c,hs); vec3 col=wall; float ao=1.;
  if(hasW>.5&&dW<.0){
   vec2 cg=c-vt.xy*dep/vt.z; float dG=box2(cg,hs); 
   if(dG>0.){ col=wall*(cg.y>hs.y?.38:cg.y<-hs.y?1.12:.72); }
   else { float fr=.07; float d2=-dG; float fm=step(d2,fr); if(muX>.5) fm=max(fm,step(abs(cg.x),.035+.5*fw*0.)); if(muY>.0) fm=max(fm,step(abs(cg.y-hs.y+hs.y*2.*(1.-muY)),.03)); float shd=.55+.45*smoothstep(0.,.35,hs.y-cg.y);
    if(st==15.&&cg.y>.38&&cg.y<.68){ fm=0.; col=wall*.95; gR=.9; } else if(fm>.5&&fw<.12){ col=frameC*shd; gR=.55; gM=0.; }
    else { float on=step(1.-(shop>.5?.92:(st==18.?.75:(st==5.||st==3.&&gt>.5)?.35:.42))*smoothstep(0.02,.7,uNight+.02),fract(cell*7.31+floor(uT*.004+cell*9.)*.37)); if(shop<.5&&uNight<.05) on=0.; if(shop>.5) on=max(on,.35);
      vec3 rd=normalize(vec3(-vt.xy,vt.z)); 
#ifdef LITE
 vec3 rm=mix(vec3(.62,.55,.45),vec3(.5,.56,.58),fract(cell*9.))*mix(.05,shop>.5?1.7:1.1,on)*(.6+.4*smoothstep(-hs.y,hs.y,cg.y));
#else
 vec3 rm=room(cg,rd,vec2(bw,bay.y),cell*50.+seed,on,shop);
#endif
 float cur=(shop>.5||rib)?0.:step(.45,fract(cell*17.))*step(hs.x*(.45+.4*fract(cell*5.)),abs(cg.x)); if(fract(cell*29.)>.8&&shop<.5&&!rib) cur=1.; vec3 cc=mix(vec3(.7,.66,.58),vec3(.45,.4,.42),fract(cell*11.))*(.75+.25*sin(cg.x*38.)); 
      col=vec3(.16,.2,.23)*shd; gM=.72; gR=.045+.05*nB.b; vec3 inn=mix(rm,cc*mix(vec3(.12),vec3(1.05,.7,.4),on*uNight),cur); gE=inn*mix(.35,shop>.5?.24:.55,uNight)*(.4+.6*vt.z); if(cur>.5){ col=mix(col,cc*.5,.45); } }
   } }
  else if(hasW>.5&&!rib&&st!=6.&&st!=13.){ float tr=st==2.?.11:st==0.||st==9.?.1:0.; if(tr>0.&&dW<tr){ col=st==2.?vec3(.8,.79,.75):mix(wall*1.12,vec3(.75,.72,.65),.3); } else if(c.y<-hs.y&&c.y>-hs.y-.07&&abs(c.x)<hs.x+.06) col=vec3(.42,.42,.42); else { float streak=smoothstep(hs.x+.1,hs.x-.1,abs(c.x))*smoothstep(-hs.y-1.1,-hs.y,c.y)*step(c.y,-hs.y); col*=1.-.13*streak*nB.g*1.6; } }
  if(st==19.&&hasW>.5&&abs(c.y)<hs.y+.02&&c.x>hs.x&&c.x<hs.x+.62){ float bd=fract(c.x/.1); col=vec3(.055,.032,.03)*(.55+.7*smoothstep(0.,.2,bd)); } if(st==19.&&abs(abs(bx-floor(bx+.5))*bw-.0)<.05&&mod(floor(bx+.5),2.)<.5&&hasW>.0) col=vec3(.62,.62,.6);
  if(shop>.5&&uv.y>bay.y-.75&&uv.y<bay.y-.12) col=vec3(.07,.07,.075)*(1.+.4*nB.r);
  col=mix(avg,col,cov); gE=mix(vec3(1.,.62,.32)*uNight*.16*hasW*(cell>.6?1.:.0),gE,cov); gM*=cov>.5?1.:.3; 
  if(st==0.||st==9.){ if(v0>Hh-.38&&v0<Hh) col=mix(base*1.1,vec3(.8,.77,.7),.4); if(abs(uv.y-bay.y)<.09&&fl>1.) col=base*1.18; }
  if(v0<pl+.42&&!rib&&st!=12.&&st!=11.&&shop<.5){ col=mix(vec3(.33,.32,.31)*(.8+.4*nB.r),col,step(pl+.42,v0)); gR=.92; }
  if(v0>Hh+.01&&st!=7.&&st!=8.){ vec2 q=vec2(vU.x-L*.5,v0-Hh-1.1); float dA=box2(q,vec2(.5,.55)); if(L>5.&&dA<0.){ col=dA>-.07||abs(q.x)<.03?vec3(.8):vec3(.09,.1,.12); if(dA<-.07) gR=.08; } }
  float low=smoothstep(0.,1.4,v0-pl*.8); col*=mix(.72,1.,low); col*=mix(.8,1.,smoothstep(0.,.5,abs(Hh-v0))); base=col; gR=mix(gR,gR*.7,uWet*.5);

#ifndef LITE
  if(uNm>.5&&!(hasW>.5&&dW<0.)){ bool bk=st==1.||st==14.||st==15.||st==16.||st==19.; bool ft=v0<pl+.42&&!rib;
   if(shop>.5||st==12.||st==5.||st==18.) ; else if(ft&&st!=11.) relief(5.,uv,vec2(2.),1.,base); else if(bk) relief(0.,uv,vec2(1.,.6),1.,base); else if(st==0.||st==9.||st==11.) relief(1.,uv,vec2(2.),1.,base); else if(st==7.) relief(2.,uv,vec2(3.4,3.04),1.,base); else if(st==2.) relief(4.,uv,vec2(.64),1.,base); else if(st==8.) relief(4.,uv,vec2(.56),1.,base); else if(st==17.) relief(4.,uv,vec2(.6),.8,base); else if(st==6.) relief(4.,uv,vec2(1.2),1.,base); else if(st==10.) relief(6.,uv,vec2(.96),1.,base); else if(st==4.) relief(6.,uv,vec2(.8),.7,base); else relief(5.,uv,vec2(2.),1.,base); }
#endif
 } else if(st==20.){ vec2 q=vU/vec2(.24,.33); float fd=smoothstep(.12,.02,fw); float r=floor(q.y); float w=sin(fract(q.x)*6.2831)*.5+.5; float e=fract(q.y); base*=(.72+.45*nA.r)*mix(1.,(.62+.42*w)*mix(.6,1.,smoothstep(0.,.16,e))*(.85+.3*h21(vec2(floor(q.x),r))),fd); base=mix(base,vec3(.2,.21,.12),smoothstep(.55,.8,nA.g)*.35); gR=.82; }
 else if(st==21.||st==23.){ float q=abs(fract(vU.x/.6)-.5)*.6; float fd=smoothstep(.15,.03,fw); base*=(.78+.4*nA.r)*mix(1.,mix(1.35,.95,smoothstep(.0,.035,abs(q-.28))),fd); if(st==23.){ base=mix(base,base*vec3(.6,.68,.62),smoothstep(.45,.75,nB.g)*.6); gR=.75; gM=.1; } else { gR=.46; gM=.45; } }
 else if(st==22.){ base*=.75+.5*nA.r; base*=.85+.3*nB.b; gR=.95; }
 else { base*=.85+.3*nB.r; gR=.8; }

#ifndef LITE
 if(uFn>.5&&gM<.5&&gR>.38){ vec2 wq=st<19.5?vec2(vU.x+seed*17.,vU.y):vU+seed; float nf=1.-smoothstep(20.,110.,dist); float b1=fbm5(wq*.22), b2=fbm3(wq*vec2(1.9,.16)+5.), b3=fbm3(wq*7.);
  base*=(.62+.76*b1)*mix(1.,.86+.28*b3,nf); if(st<19.5&&st!=5.&&st!=12.){ float run=smoothstep(.5,.78,b2)*smoothstep(0.,2.5,vU.y); base=mix(base,base*vec3(.66,.64,.6),run*.6); float damp=smoothstep(1.3,.1,vU.y-pl*.8+b1*.9-.45); base=mix(base,base*vec3(.62,.66,.52),damp*.8); }
  else if(st>=20.){ float li=smoothstep(.56,.74,fbm3(wq*.9+31.)*.6+b1*.4); base=mix(base,vec3(.2,.215,.12),li*(st==20.?.4:.16)); } }
#endif
 if(st>=20.){ base*=mix(1.,.6,uWet); gR=mix(gR,.3,uWet*.8); }

#ifndef LITE
 if(uNm>.5&&st>=20.){ if(st==20.) relief(3.,vU,vec2(.96,1.32),1.15,base); else if(st==21.||st==23.) relief(7.,vU,vec2(1.2),1.,base); else relief(5.,vU,vec2(2.),1.,base); }
#endif
 if(uSn>.01&&vWN.y>.25){ float sv=fbm3(vWP.xz*.5); float k=smoothstep(.55-uSn*.6,.75-uSn*.4,sv)*smoothstep(.25,.6,vWN.y); base=mix(base,vec3(.80,.845,.92),k*.94); gNt.xy*=1.-k*.7; gR=mix(gR,.75,k); gM*=1.-k; }
 diffuseColor.rgb=base;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(gR,.04,1.);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=gM;')
      
      .replace('#include <normal_fragment_maps>', `if(uNm>.5&&dot(gNt.xy,gNt.xy)>1e-5){ vec3 pA=dFdx(vWP),pB=dFdy(vWP); float dt=sign(gDx.x*gDy.y-gDx.y*gDy.x); vec3 Tn=(pA*gDy.y-pB*gDx.y)*dt, Bn=(pB*gDx.x-pA*gDy.x)*dt; float lT=length(Tn),lB=length(Bn); if(lT>1e-9&&lB>1e-9){ vec3 wn=normalize(vWN*sqrt(max(1.-dot(gNt.xy,gNt.xy),.05))+Tn/lT*gNt.x+Bn/lB*gNt.y); normal=normalize((viewMatrix*vec4(wn,0.)).xyz); } }`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=gE;');
  };
  return liteMat(m);
}

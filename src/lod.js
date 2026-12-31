import * as THREE from 'three';
import { mergeVertices, mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshoptSimplifier as MS } from 'three/addons/libs/meshopt_simplifier.module.js';
import { Q } from './quality.js';
// LOD chains: one vertex buffer, one index buffer with every level after the other. Which part gets drawn is decided per draw call
export const ready = MS.ready;
export const L = { SEE: 4, FAR: 3, NEAR: 5 }; // render layers: 4 only the camera, 3 mirror and wide shadow maps, 5 the close-up shadow map
const V = new THREE.Vector3();
// Cheap welding: looks for an identical vertex among the last few only. Enough for quads, and fast enough for a whole city
export function weld(g, back = 6) {
  if (g.index) return g; const K = Object.keys(g.attributes), A = K.map(k => g.attributes[k]), n = A[0].count, map = new Uint32Array(n), keep = []; const P = A.map(a => a.array), S = A.map(a => a.itemSize), nk = K.length;
  for (let i = 0; i < n; i++) { let f = -1; for (let q = keep.length - 1, e = Math.max(0, keep.length - back); q >= e && f < 0; q--) { const j = keep[q]; let same = true; for (let k = 0; k < nk && same; k++) { const a = P[k], s = S[k], x = i * s, y = j * s; for (let c = 0; c < s; c++) if (a[x + c] !== a[y + c]) { same = false; break; } } if (same) f = q; } if (f < 0) { f = keep.length; keep.push(i); } map[i] = f; }
  const o = new THREE.BufferGeometry(), m = keep.length; for (let k = 0; k < nk; k++) { const s = S[k], a = P[k], d = new a.constructor(m * s); for (let q = 0; q < m; q++) { const j = keep[q] * s; for (let c = 0; c < s; c++) d[q * s + c] = a[j + c]; } o.setAttribute(K[k], new THREE.BufferAttribute(d, s, A[k].normalized)); } o.setIndex(new THREE.BufferAttribute(m > 65535 ? map : new Uint16Array(map), 1)); o.boundingSphere = g.boundingSphere; o.boundingBox = g.boundingBox; return o;
}
const f32 = a => { if (a.array instanceof Float32Array && !a.isInterleavedBufferAttribute) return a.array; const o = new Float32Array(a.count * a.itemSize); for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) o[i * a.itemSize + c] = a.getComponent(i, c); return o; };
export function simplify(I, g, target, err = .06, flags = []) { // fewer triangles over the same vertices
  const P = f32(g.attributes.position), n = P.length / 3, N = g.attributes.normal && f32(g.attributes.normal), C = g.attributes.color && f32(g.attributes.color), cs = C ? g.attributes.color.itemSize : 0; target = Math.max(3, Math.floor(target / 3) * 3); if (I.length <= target) return I; const src = new Uint32Array(I);
  const A = new Float32Array(n * 6); for (let i = 0; i < n; i++) { if (N) A.set([N[i * 3], N[i * 3 + 1], N[i * 3 + 2]], i * 6); if (C) A.set([C[i * cs], C[i * cs + 1], C[i * cs + 2]], i * 6 + 3); }
  let [o] = MS.simplifyWithAttributes(src, P, 3, A, 6, [.35, .35, .35, .9, .9, .9], null, target, err, flags); if (o.length > target * 1.6 && !flags.includes('LockBorder')) { const [s] = MS.simplifySloppy(src, P, 3, null, target, err * 2.5); if (s.length > target * .3 && s.length < o.length) o = s; } return o;
}
export function setLevels(g, lists) { let n = 0; const lod = lists.map(l => { const q = { start: n, count: l.length }; n += l.length; return q; }), big = g.attributes.position.count > 65535, I = new (big ? Uint32Array : Uint16Array)(n); lists.forEach((l, i) => I.set(l, lod[i].start)); g.setIndex(new THREE.BufferAttribute(I, 1)); g.userData.lod = lod; g.setDrawRange(0, lod[0].count); return g; }
export function chain(g, ratios, err = [.02, .08, .2]) { if (g.userData.lod) return g; if (!g.index) { g = mergeVertices(g, 1e-4); g.userData = { ...g.userData }; } /* the copy must not share its notes with the original, or the original claims to have levels too */ const I = g.index.array, l = [I]; ratios.forEach((r, i) => l.push(simplify(I, g, I.length * r, err[i] ?? .2))); return setLevels(g, l); }
// a chain from ready-made shapes, most detailed first
export function stack(list) { const G = list.map(g => g.index ? g : mergeVertices(g, 1e-4)), I = []; let o = 0; for (const g of G) { I.push(Array.from(g.index.array, i => i + o)); o += g.attributes.position.count; } const m = mergeGeometries(G.map(g => { const c = g.clone(); c.userData = {}; return c; })); m.userData = {}; return setLevels(m, I); }
export const use = (g, l) => { const q = g.userData.lod; if (q) { const e = q[Math.min(l, q.length - 1)]; g.drawRange.start = e.start; g.drawRange.count = e.count; } };
// lets a plain (or skinned) mesh pick its level from the distance to the camera; shadows use a coarser one
export function attach(m, dist, lift = 0) { m.onBeforeRender = (_, s, cam) => { const g = m.geometry; if (!g.userData.lod) return; const d = V.setFromMatrixPosition(m.matrixWorld).distanceTo(cam.position) / Q.lod; let l = lift; for (const q of dist) if (d > q) l++; use(g, l); }; m.onBeforeShadow = (_, o, c, sc) => use(m.geometry, sc.right < 30 ? 1 : 2); return m; }
// people get their simpler versions a little later, while the title screen is showing or behind a fade. Until then they are drawn in full
const todo = []; export const skinChain = g => { if (!g.userData.lod && !g.userData.todo) { g.userData.todo = 1; todo.push(g); } return g; };
export function drain(ms) { const e = performance.now() + ms; while (todo.length) { const g = todo.shift(); if (g.attributes.position) chain(g, [.3, .1], [.015, .06]); if (performance.now() > e) break; } return todo.length; }
// one simple mesh for something built from many small parts; colours are kept in the vertices
export function proxy(root, target) {
  root.updateMatrixWorld(true); const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), G = []; root.traverse(o => { if (!o.isMesh || o.isSkinnedMesh || !o.geometry.attributes.color) return; const g = (o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k); g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)); G.push(g); });
  const g = mergeVertices(mergeGeometries(G), 1e-3), I = simplify(g.index.array, g, target * 3, .12); g.setIndex(new THREE.BufferAttribute(new Uint32Array(I), 1)); return g;
}

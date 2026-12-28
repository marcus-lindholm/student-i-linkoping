import * as THREE from 'three';
// Streams static instances around the player. items: flat array stride 7: x,y,z,rotY,scale,tint(0..1),variant
import { frustum } from './cull.js';
const SP = new THREE.Sphere(); const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3(), CO = new THREE.Color();
export class Stream {
  constructor(scene, parts, items, radius, cap, opt = {}) {
    this.items = items; this.r = radius; this.cap = cap; this.opt = opt; this.lx = 1e9; this.C = 48; this.cells = new Map(); this.moved = false;
    for (let i = 0; i < items.length; i += 7) { const k = Math.floor(items[i] / this.C) + ',' + Math.floor(items[i + 2] / this.C); let a = this.cells.get(k); if (!a) this.cells.set(k, a = []); a.push(i); }
    this.meshes = parts.map(p => { const m = new THREE.InstancedMesh(p.geo, p.mat, cap); m.count = 0; m.castShadow = !!p.shadow; m.receiveShadow = p.recv !== false; m.frustumCulled = false; if (p.depth) m.customDepthMaterial = p.depth; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m); return m; });
    for (const m of this.meshes.slice(1)) m.instanceMatrix = this.meshes[0].instanceMatrix;
    let r = 0; const b = new THREE.Box3(); for (const p of parts) { p.geo.computeBoundingBox(); b.union(p.geo.boundingBox); } b.getBoundingSphere(SP); this.cy = SP.center.y; r = SP.radius + Math.hypot(SP.center.x, SP.center.z); this.rad = r; this.n = this.nv = 0; this.src = new Float32Array(cap * 16); this.col = opt.color ? new Float32Array(cap * 3) : null; this.vis = new Uint8Array(cap); this.sig = -1;
    for (const m of this.meshes) { m.onBeforeRender = (_, s, cam) => { m.count = cam.userData.all ? this.n : this.nv; }; m.onBeforeShadow = (_, o, c, sc) => { m.count = sc.right < 30 ? 0 : this.n; }; }
    this.near = parts.filter(p => p.shadow).map(p => { const m = new THREE.InstancedMesh(p.geo, p.mat, Math.min(cap, 256)); m.frustumCulled = false; m.castShadow = true; if (p.depth) m.customDepthMaterial = p.depth; m.onBeforeRender = () => { m.count = 0; }; m.onBeforeShadow = (_, o, c, sc) => { m.count = sc.right < 30 ? this.nn : 0; }; scene.add(m); return m; }); for (const m of this.near.slice(1)) m.instanceMatrix = this.near[0].instanceMatrix; this.nn = 0;
    if (opt.color) { const c = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); for (const m of this.meshes) m.instanceColor = c; }
  }
  update(x, z, force) {
    if (!force && Math.hypot(x - this.lx, z - this.lz) < (this.opt.step || 10)) return; this.lx = x; this.lz = z; const { items: I, C, r } = this, m0 = this.meshes[0]; let n = 0;
    for (let i = Math.floor((x - r) / C); i <= Math.floor((x + r) / C); i++) for (let j = Math.floor((z - r) / C); j <= Math.floor((z + r) / C); j++) { const a = this.cells.get(i + ',' + j); if (!a) continue; for (const o of a) { if (n >= this.cap) break; const dx = I[o] - x, dz = I[o + 2] - z; if (dx * dx + dz * dz > r * r || I[o + 4] === 0) continue; const s = I[o + 4]; P.set(I[o], I[o + 1], I[o + 2]); Q.setFromEuler(E.set(0, I[o + 3], 0)); S.setScalar(s); if (this.opt.vary) S.y *= .88 + .24 * I[o + 5]; M.compose(P, Q, S).toArray(this.src, n * 16); if (this.opt.color) { this.opt.color(CO, I[o + 5], I[o + 6]); this.col[n * 3] = CO.r; this.col[n * 3 + 1] = CO.g; this.col[n * 3 + 2] = CO.b; } n++; } }
    this.n = n; this.sig = -1; for (const m of this.meshes) m.count = n;
    if (this.near.length) { const B = this.near[0].instanceMatrix, R = 38 + this.rad * 1.3 + (this.opt.step || 10), A = this.src; let q = 0; for (let i = 0; i < n && q < B.count; i++) { const o = i * 16; if (Math.hypot(A[o + 12] - x, A[o + 14] - z) < R) { B.array.set(A.subarray(o, o + 16), q * 16); q++; } } this.nn = q; B.needsUpdate = true; }
  }
  cull() {
    const { src: A, n, vis, col } = this; if (!n) { this.nv = 0; return; } let nv = 0, sig = n; for (let i = 0; i < n; i++) { const o = i * 16, s = A[o + 5]; SP.center.set(A[o + 12], A[o + 13] + this.cy * s, A[o + 14]); SP.radius = this.rad * s * 1.12; const v = frustum.intersectsSphere(SP) ? 1 : 0; vis[i] = v; if (v) { nv++; sig = (Math.imul(sig, 31) + i) | 0; } }
    this.nv = nv; if (sig === this.sig) return; this.sig = sig; const m0 = this.meshes[0], B = m0.instanceMatrix.array, C = col && m0.instanceColor.array; let a = 0, b = nv; for (let i = 0; i < n; i++) { const q = vis[i] ? a++ : b++, o = i * 16, d = q * 16; for (let k = 0; k < 16; k++) B[d + k] = A[o + k]; if (C) { C[q * 3] = col[i * 3]; C[q * 3 + 1] = col[i * 3 + 1]; C[q * 3 + 2] = col[i * 3 + 2]; } }
    m0.instanceMatrix.clearUpdateRanges(); m0.instanceMatrix.addUpdateRange(0, n * 16); m0.instanceMatrix.needsUpdate = true; if (C) { m0.instanceColor.clearUpdateRanges(); m0.instanceColor.addUpdateRange(0, n * 3); m0.instanceColor.needsUpdate = true; }
  }
}

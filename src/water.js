import * as THREE from 'three';
import { FX } from './gfx.js'; import { L } from './lod.js';
// Planar reflection: the city is drawn once more from below the surface of the nearest open water, only while that water is in view
export const RW = { tex: { value: null }, m: { value: new THREE.Matrix4() }, level: { value: -999 } };
const N = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), PL = new THREE.Plane(), C4 = new THREE.Vector4(), Q = new THREE.Vector4(), F = new THREE.Frustum(), M = new THREE.Matrix4(), S = new THREE.Sphere();
export class Mirror {
  constructor(list, r, main) { // list: {w, m} per water body; canals that follow the ground have no flat mirror plane
    this.L = list.filter(q => !q.w.vary).map(q => { const p = [], o = q.w.o; for (let i = 0; i < o.length; i += 2) { const j = (i + 2) % o.length, l = Math.hypot(o[j] - o[i], o[j + 1] - o[i + 1]), n = Math.max(1, Math.round(l / 16)); if (l < 5 && i % 6) continue; for (let k = 0; k < n; k++) p.push(o[i] + (o[j] - o[i]) * k / n, o[i + 1] + (o[j + 1] - o[i + 1]) * k / n); } return { ...q, p }; });
    this.all = list.map(q => q.m); this.rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 2 }); RW.tex.value = this.rt.texture; this.cam = new THREE.PerspectiveCamera(); this.cam.layers.mask = 1 | 1 << L.FAR; this.k = .5; this.on = true; this.drawn = false; this.f = 0;
    // ask the GPU whether any pixel of each water surface was visible, so a river hidden behind houses costs nothing
    const gl = r.getContext(), X = gl.ANY_SAMPLES_PASSED_CONSERVATIVE, me = this; for (const q of this.L) { q.see = -1e9; q.q = null; q.wait = false; q.m.onBeforeRender = (_, s, cam) => { if (cam !== main || me.open) return; if (q.wait) { if (!gl.getQueryParameter(q.q, gl.QUERY_RESULT_AVAILABLE)) return; if (gl.getQueryParameter(q.q, gl.QUERY_RESULT)) q.see = performance.now(); q.wait = false; } q.q ||= gl.createQuery(); gl.beginQuery(X, q.q); me.open = q; }; q.m.onAfterRender = () => { if (me.open === q) { gl.endQuery(X); me.open = null; q.wait = true; } }; }
  }
  size(w, h) { this.rt.setSize(Math.ceil(w * this.k), Math.ceil(h * this.k)); }
  pick(cam) { M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); F.setFromProjectionMatrix(M); let best = null, bd = 420; const x = cam.position.x, z = cam.position.z; for (const q of this.L) { if (cam.position.y < q.w.level + .15 || performance.now() - q.see > 450) continue; const b = q.w.bb; if (x < b[0] - bd || x > b[2] + bd || z < b[1] - bd || z > b[3] + bd) continue; for (let i = 0; i < q.p.length; i += 2) { const d = Math.hypot(q.p[i] - x, q.p[i + 1] - z); if (d >= bd) continue; S.center.set(q.p[i], q.w.level, q.p[i + 1]); S.radius = 14; if (F.intersectsSphere(S)) { bd = d; best = q; } } } return best; }
  render(r, scene, cam, sky, hide) {
    this.f++; this.drawn = false; const q = this.on && FX.reflect.value ? this.pick(cam) : null; RW.level.value = q ? q.w.level : -999; if (!q) return; const y = q.w.level, v = this.cam, e = cam.matrixWorld.elements;
    v.position.set(cam.position.x, 2 * y - cam.position.y, cam.position.z); P.set(-e[8], e[9], -e[10]).add(v.position); v.up.set(-e[4], e[5], -e[6]); v.up.set(e[4], e[5], e[6]).reflect(N); v.lookAt(P); v.near = cam.near; v.far = 1500; v.updateMatrixWorld(); v.projectionMatrix.copy(cam.projectionMatrix); v.projectionMatrix.elements[8] *= -1;
    RW.m.value.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(v.projectionMatrix).multiply(v.matrixWorldInverse);
    PL.setFromNormalAndCoplanarPoint(N, P.set(0, y - .02, 0)).applyMatrix4(v.matrixWorldInverse); const p = v.projectionMatrix.elements; C4.set(PL.normal.x, PL.normal.y, PL.normal.z, PL.constant); Q.set((Math.sign(C4.x) + p[8]) / p[0], (Math.sign(C4.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]); C4.multiplyScalar(2 / C4.dot(Q)); p[2] = C4.x; p[6] = C4.y; p[10] = C4.z + 1; p[14] = C4.w; v.projectionMatrixInverse.copy(v.projectionMatrix).invert();
    const off = [...this.all, ...hide].filter(o => o.visible); for (const o of off) o.visible = false; const au = r.shadowMap.autoUpdate, cm = sky.un.uClM.value; r.shadowMap.autoUpdate = false; sky.un.uClM.value = sky.march ? 2 : 1; r.setRenderTarget(this.rt); r.clear(); r.render(scene, v); r.shadowMap.autoUpdate = au; sky.un.uClM.value = cm; for (const o of off) o.visible = true; this.drawn = true;
  }
}

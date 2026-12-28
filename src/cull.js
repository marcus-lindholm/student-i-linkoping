import * as THREE from 'three';
// Only what is inside the field of view gets drawn. City-wide meshes are cut into cells here so three.js can skip each cell on its own;
// streamed objects (trees, lamps, parked cars ...) are sorted one by one in stream.js
const V = new THREE.Vector3(), M = new THREE.Matrix4(); export const frustum = new THREE.Frustum();
export function setView(cam) { M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); frustum.setFromProjectionMatrix(M); }
export function splitCity(scene, skip = [], CS = 320) {
  const big = []; scene.updateMatrixWorld(true); scene.traverse(o => { if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.geometry.isInstancedBufferGeometry || skip.includes(o) || o.material.isShaderMaterial) return; const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere(); if (g.boundingSphere.radius > 450 && (g.index || g.attributes.position).count > 900) big.push(o); });
  const out = []; for (const o of big) {
    const g = o.geometry, P = g.attributes.position, I = g.index, n = I ? I.count : P.count, cells = new Map(); for (let i = 0; i < n; i += 3) { let x = 0, z = 0; for (let k = 0; k < 3; k++) { const v = I ? I.getX(i + k) : i + k; x += P.getX(v); z += P.getZ(v); } const key = Math.floor(x / 3 / CS) + ',' + Math.floor(z / 3 / CS); let c = cells.get(key); if (!c) cells.set(key, c = []); c.push(i); }
    for (const c of cells.values()) {
      const q = new THREE.BufferGeometry(); if (I) { const ix = new (P.count > 65535 ? Uint32Array : Uint16Array)(c.length * 3); c.forEach((i, j) => { for (let k = 0; k < 3; k++) ix[j * 3 + k] = I.getX(i + k); }); for (const k in g.attributes) q.setAttribute(k, g.attributes[k]); q.setIndex(new THREE.BufferAttribute(ix, 1)); const b = new THREE.Box3(); for (const v of ix) b.expandByPoint(V.fromBufferAttribute(P, v)); q.boundingSphere = b.getBoundingSphere(new THREE.Sphere()); }
      else { for (const k in g.attributes) { const a = g.attributes[k], s = a.itemSize * 3, d = new a.array.constructor(c.length * s); c.forEach((i, j) => { const f = i * a.itemSize; for (let e = 0; e < s; e++) d[j * s + e] = a.array[f + e]; }); q.setAttribute(k, new THREE.BufferAttribute(d, a.itemSize, a.normalized)); } q.computeBoundingSphere(); }
      const m = new THREE.Mesh(q, o.material); m.position.copy(o.position); m.quaternion.copy(o.quaternion); m.scale.copy(o.scale); m.castShadow = o.castShadow; m.receiveShadow = o.receiveShadow; m.renderOrder = o.renderOrder; m.updateMatrix(); m.matrixAutoUpdate = false; o.parent.add(m); if (!I || n < 60000) out.push(m);
    }
    o.parent.remove(o); if (!I) g.dispose();
  }
  for (const m of out) addDetail(m);
}
// Thin things (rails, fences, bridge railings) stop being drawn where they would be thinner than a fraction of a pixel
const FAR = [], A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
export function addDetail(root) {
  root.updateMatrixWorld(true); root.traverse(o => { if (!o.isMesh || o.isInstancedMesh || o.geometry.isInstancedBufferGeometry) return; const g = o.geometry, P = g.attributes.position, I = g.index, n = (I || P).count, st = Math.max(3, Math.floor(n / 180) * 3); let h = 0, k = 0; for (let i = 0; i + 2 < n; i += st) { const q = j => I ? I.getX(i + j) : i + j; A.fromBufferAttribute(P, q(0)); B.fromBufferAttribute(P, q(1)); C.fromBufferAttribute(P, q(2)); const l = Math.max(A.distanceTo(B), B.distanceTo(C), C.distanceTo(A)), ar = B.clone().sub(A).cross(C.clone().sub(A)).length(); if (l > 1e-4) { h += ar / l; k++; } }
    if (!g.boundingSphere) g.computeBoundingSphere(); const s = g.boundingSphere.clone().applyMatrix4(o.matrixWorld), d = Math.min(2600, Math.max(320, h / Math.max(k, 1) * 620)); if (d < 2600) FAR.push({ o, x: s.center.x, z: s.center.z, d: d + s.radius }); });
}
export function cullDetail(cam) { const x = cam.position.x, z = cam.position.z, y = Math.max(1, cam.position.y / 60); for (const f of FAR) f.o.visible = Math.hypot(f.x - x, f.z - z) < f.d * Math.min(y, 2); }

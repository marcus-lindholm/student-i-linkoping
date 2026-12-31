import * as THREE from 'three';
import { Kit } from './geo.js'; import { setLevels, attach, use } from './lod.js'; import { Q } from './quality.js'; import { B0, B1, B2, LAMP, headSpot } from './lamps.js';
// Volvo C30 T5 R-Design, 2008: a detailed model, packed by tools/c30.mjs into dist/c30-data.js, finished here to look like HJY 356.
// s = metres behind the front bumper, w = metres from the centre line, h = metres above the road
export const LEN = 4.252, WB = 2.637, FA = .834, RA = FA + WB, MID = FA + WB / 2;
export const L3 = (s, w, h) => [w, h, MID - s]; // car space: +x left, +y up, +z forward
export const PLATE = 'HJY 356';
let D = null, B = null; // header and bytes of the packed model
export async function loadC30() {
  const b = atob(window.C30DATA), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); window.C30DATA = null;
  B = new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()); const n = new DataView(B.buffer).getUint32(0, true); D = JSON.parse(new TextDecoder().decode(B.subarray(4, 4 + n))); B = B.subarray(4 + n);
}
// colour, roughness, metalness, and what kind of lamp it is (lampGlow in lamps.js): 1 front lenses, 2 red glass, 3 high-level brake light, 4 clear glass, 5 reflectors, 6 side marker
const SILVER = '#aab4bd', LOOK = {
  paint: [SILVER, .3, .8], black: ['#050506', .95, 0], plastic: ['#121315', .62, 0], gloss: ['#040405', .06, 0], chrome: ['#e3e5e7', .1, 1, 5], dark: ['#1a1b1d', .72, 0], cream: ['#cfc3aa', .6, 0], leather: ['#232326', .55, 0], carpet: ['#141416', .98, 0], headliner: ['#55575a', .95, 0], satin: ['#a9adb1', .32, .85], dial: ['#25365f', .4, 0], mirror: ['#dfe6ea', .03, 1],
  tyre: ['#0d0d0e', .88, 0], rim: ['#cbc9c6', .3, .85], barrel: ['#2b2c2e', .5, .5], nut: ['#9a9c9f', .35, .7], cap: ['#1d2f6b', .3, .4], disc: ['#8d8b88', .38, .85], caliper: ['#c4c4c0', .55, .3], red: ['#6e0508', .07, 0, 2], brake: ['#7c0a0c', .1, 0, 3], amber: ['#ff5200', .08, 0, 6], clearlamp: ['#d9d3ca', .1, .35, 4], head: ['#eef3f6', .04, .15, 1], mesh: ['#0c0c0d', .7, .1], seal: ['#0a0a0b', .8, 0],
  screen: ['#1c2a2a', .02, 0, 0, .34], side: ['#1a2526', .02, 0, 0, .42], rear: ['#0b0f10', .02, 0, 0, .74], cover: ['#dfe8ec', .02, 0, 0, .10], badge: ['#ffffff', .25, .5],
};
const unplane = ([o, len], st, signed) => { const n = len / 2, r = new (signed ? Int16Array : Uint16Array)(n); let q = o; for (let c = 0; c < st; c++) { let l = 0; for (let i = c; i < n; i += st, q++) { const z = B[q] | B[q + n] << 8; l = l + (z & 1 ? -(z + 1 >> 1) : z >> 1) << 16 >> 16; r[i] = l; } } return r; };
function geo(k, max = 3) {
  const e = D.meshes[k], n = e.n, q = unplane(e.p, 3), o = unplane(e.nr, 2, 1), P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Float32Array(n * 4), F = new Float32Array(n * 4); const T = D.mats.map(m => { const l = LOOK[m], c = new THREE.Color(l[0]); return [c.r, c.g, c.b, l[4] ?? 1, l[1], l[2], l[3] ?? 0]; });
  for (let i = 0; i < n; i++) { for (let c = 0; c < 3; c++) P[i * 3 + c] = (q[i * 3 + c] & 65535) * e.S + e.lo[c]; let x = o[i * 2] / 2047, y = o[i * 2 + 1] / 2047; const z = 1 - Math.abs(x) - Math.abs(y); if (z < 0) [x, y] = [(1 - Math.abs(y)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (y < 0 ? -1 : 1)]; const l = Math.hypot(x, y, z); N[i * 3] = x / l; N[i * 3 + 1] = y / l; N[i * 3 + 2] = z / l; const t = T[B[e.m[0] + i]]; C.set([t[0], t[1], t[2], t[3]], i * 4); F.set([t[4], t[5], t[6], B[e.ao[0] + i] / 255], i * 4); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 4)); g.setAttribute('aF', new THREE.BufferAttribute(F, 4)); if (e.x) g.setAttribute('aX', new THREE.BufferAttribute(Float32Array.from(B.subarray(e.x[0], e.x[0] + n), v => v / 255), 1)); if (e.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(e.uv, 2));
  return setLevels(g, e.lod.slice(0, max).map(l => unplane(l, 1)));
}
// one material for everything solid: roughness, metalness, glow and baked shading come from the corners. `extra` adds painted details per pixel
const HOLE = { value: 0 }; // how far the inner screen of the sunroof has slid back
function finish(m, { extra = '', wheel = 0 } = {}) {
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uB0: B0, uB1: B1, uB2: B2, uHole: HOLE }); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 aF; varying vec4 vF; varying vec3 vO,vON,vFw; ${wheel ? 'attribute float aX; varying float vX;' : ''}`).replace('#include <begin_vertex>', `#include <begin_vertex>\nvF=aF; vO=position; vON=normal; vFw=normalMatrix*vec3(0.,0.,1.); ${wheel ? 'vX=aX;' : ''}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec4 vF; varying vec3 vO,vON,vFw; uniform vec4 uB0,uB1; uniform float uHole,uB2; ${wheel ? 'varying float vX;' : ''}${LAMP}`).replace('#include <color_fragment>', `#include <color_fragment>\n float cR=vF.x,cM=vF.y,cC=1.; vec3 cE=vec3(0.); if(vF.z>.5) cE=lampGlow(vF.z,vO,clamp(dot(normalize(vFw),normalize(vViewPosition)),0.,1.),diffuseColor.rgb); ${extra}`).replace('#include <roughnessmap_fragment>', 'float roughnessFactor=cR;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=cM;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=cE;')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n float cA=mix(.18,1.,smoothstep(.02,.9,vF.w)); reflectedLight.indirectDiffuse*=cA; reflectedLight.indirectSpecular*=mix(1.,cA,.85); reflectedLight.directDiffuse*=mix(1.,cA,.45); reflectedLight.directSpecular*=mix(1.,cA,.6);\n#ifdef USE_CLEARCOAT\n clearcoatSpecularIndirect*=mix(1.,cA,.85)*cC; clearcoatSpecularDirect*=cC;\n#endif\n');
  }; m.customProgramCacheKey = () => 'c30' + extra.length + wheel; return m;
}
// painted details of the R-Design car that the model leaves in body colour: black diffuser, red reflectors, parking sensors, washer lids
const PAINT = `
 { float ax=abs(vO.x); if(vO.z<-1.5){
   float e=.20+.222*sqrt(max(0.,1.-pow(max(ax-.32,0.)/.172,2.))); float dif=smoothstep(.0015,-.0015,vO.y-e)*step(ax,.4915); if(dif>0.){ diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.006),dif); cR=mix(cR,.6,dif); cM*=1.-dif; cC*=1.-dif; }
   vec2 r=abs(vec2(ax-.642,vO.y-.503+.02*(ax-.642)))-vec2(.080,.0135); float rd=length(max(r,0.))+min(max(r.x,r.y),0.); float rf=smoothstep(.0035,.0015,rd-.002)*step(.05,-vON.z); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.34,.006,.008),rf); cR=mix(cR,.12,rf); cM*=1.-rf;
   vec2 q=vec2(ax,vO.y); float sd=min(length(q-vec2(.33,.585)),length(q-vec2(.70,.62))); float ln=smoothstep(.0016,.0006,abs(sd-.0115))*step(vON.z,-.3); diffuseColor.rgb*=1.-.5*ln; }
  if(vO.z>1.7&&vON.z>.1){ vec2 w=abs(vec2(ax-.60,vO.y-.586))-vec2(.034,.009); float wd=length(max(w,0.))+min(max(w.x,w.y),0.); diffuseColor.rgb*=1.-.7*smoothstep(.0016,.0005,abs(wd)); } }`;
// two-tone wheel: polished faces, dark grey pockets
const WHEEL = `if(vX>=0.&&cM>.8&&cR<.31){ float face=smoothstep(.17,.10,vX)*smoothstep(.72,.88,vON.x); diffuseColor.rgb=mix(vec3(.040,.040,.042),diffuseColor.rgb,face); cR=mix(.42,.24,face); cM=mix(.55,.95,face); }`;
const text = (w, h, fn) => { const c = document.createElement('canvas'); c.width = w; c.height = h; fn(c.getContext('2d')); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
const dkM = () => new THREE.MeshStandardMaterial({ color: 0x0b0c0d, roughness: .55, side: THREE.DoubleSide });
function deflector() { // the strip that folds up in front of an open sunroof, following the curve of the roof
  const p = [], ix = [], n = 16; for (let i = 0; i <= n; i++) { const x = (i / n - .5) * .74, y = -.085 * x * x, e = Math.min(1, (1 - Math.abs(i / n - .5) * 2) * 6); p.push(x, y - .004, 0, x, y + .034 * e, -.020, x, y + .030 * e, -.026, x, y - .004, -.012); } for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { const a = i * 4 + k, b = a + 4; ix.push(a, b, a + 1, a + 1, b, b + 1); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix); g.computeVertexNormals(); return g;
}
export function buildC30() {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body); const add = (g, m, sh = true, p = body, far = [9, 30]) => { const o = new THREE.Mesh(g, m); o.castShadow = sh; o.receiveShadow = true; if (g.userData.lod) { attach(o, far); const sh2 = o.onBeforeShadow; o.onBeforeShadow = (...a) => Q.lite ? use(g, 2) : sh2(...a); } p.add(o); return o; };
  const solid = finish(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  const paint = finish(new THREE.MeshPhysicalMaterial({ vertexColors: true, clearcoat: 1, clearcoatRoughness: .035, side: THREE.DoubleSide }), { extra: PAINT }); add(geo('paint'), paint); add(geo('trim'), solid); add(geo('cabin'), finish(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }), { extra: 'if(uHole>.001&&vO.y>1.40&&abs(vO.x)<.392&&vO.z<.046&&vO.z>.046-uHole) discard;' }), false, body, [6, 20]);
  const roof = new THREE.Group(); body.add(roof); add(geo('sunroof'), solid, true, roof); const wind = add(deflector(), dkM(), true); wind.position.set(0, 1.421, .050);
  const glass = add(geo('glass'), finish(new THREE.MeshPhysicalMaterial({ vertexColors: true, transparent: true, clearcoat: 1, clearcoatRoughness: .02, envMapIntensity: 1.4, depthWrite: false })), false); glass.renderOrder = 2;
  { const b = D.badge, px = new Uint8Array(B.subarray(b.d[0], b.d[0] + b.d[1])), f = new Uint8Array(px.length), s = b.w * 4; for (let y = 0; y < b.h; y++) f.set(px.subarray(y * s, y * s + s), (b.h - 1 - y) * s); const t = new THREE.DataTexture(f, b.w, b.h); t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; add(geo('badge', 1), finish(new THREE.MeshStandardMaterial({ vertexColors: true, map: t, alphaTest: .4, side: THREE.DoubleSide })), false); }
  // plates
  const plate = text(1040, 220, g => { g.fillStyle = '#0c0d0e'; g.fillRect(0, 0, 1040, 220); g.fillStyle = '#f3f3ee'; g.beginPath(); g.roundRect(10, 10, 1020, 200, 16); g.fill(); g.fillStyle = '#123f9c'; g.beginPath(); g.roundRect(14, 14, 88, 192, 12); g.fill(); g.fillStyle = '#ffd400'; for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283; g.beginPath(); g.arc(58 + Math.cos(a) * 25, 66 + Math.sin(a) * 25, 4.5, 0, 7); g.fill(); } g.fillStyle = '#fff'; g.font = 'bold 54px Helvetica,Arial'; g.textAlign = 'center'; g.fillText('S', 58, 176); g.fillStyle = '#101112'; g.font = '700 206px "DIN Condensed","DIN Alternate","Bahnschrift","Arial Narrow",Arial'; g.textBaseline = 'middle'; g.save(); g.translate(566, 122); g.scale(1.12, 1); g.fillText(PLATE, 0, 0, 760); g.restore(); });
  const pm = new THREE.MeshStandardMaterial({ map: plate, roughness: .35 }), dk = new THREE.MeshStandardMaterial({ color: 0x0c0d0e, roughness: .6 }), pg = new THREE.BoxGeometry(.52, .11, .008), pa = [dk, dk, dk, dk, pm, dk]; const fp = add(pg, pa), rp = add(pg, pa); fp.position.set(0, .497, 2.162); fp.rotation.x = -.03; rp.position.set(0, .640, -2.075); rp.rotation.set(-.02, Math.PI, 0, 'YXZ'); const back = add(new THREE.BoxGeometry(.5, .07, .05), dk, false); back.position.set(0, .497, 2.136); const rear = pm.clone(); rear.emissive.set(0xffe0b0); rear.emissiveMap = plate; rear.emissiveIntensity = 0; rp.material = pa.map(m => m === pm ? rear : m);
  // wheels: one wheel and two brakes, mirrored for the right side
  const W = D.wheel, wm = finish(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }), { extra: WHEEL, wheel: 1 }), wg = geo('wheel'), bg = [geo('discF'), geo('discR')], wheels = [];
  for (const front of [true, false]) for (const m of [1, -1]) { const st = new THREE.Group(), sp = new THREE.Group(), fl = new THREE.Group(), br = new THREE.Group(); st.position.set(m * W.x, W.y, front ? W.f : W.r); fl.scale.x = br.scale.x = m; st.add(sp, br); sp.add(fl); add(wg, wm, true, fl, [8, 26]); add(bg[front ? 0 : 1], solid, false, br, [5, 14]); root.add(st); wheels.push({ st, sp, m, front }); }
  // steering wheel, turning about its own column
  const steer = new THREE.Group(), col = new THREE.Group(), S = D.steer; col.position.set(...S.c); col.rotation.x = S.tilt; const inner = new THREE.Group(); inner.rotation.x = -S.tilt; inner.position.set(...new THREE.Vector3(...S.c).negate().applyEuler(new THREE.Euler(-S.tilt, 0, 0))); steer.add(inner); col.add(steer); body.add(col); add(geo('steer'), solid, false, inner, [4, 14]);
  const spot = headSpot(); body.add(spot, spot.target);
  return { root, body, wheels, steer, paint, glass, spot, rear, roof, wind, hole: HOLE };
}

import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { tnoise } from './util.js';
// Four quality levels. Every level is a hard budget: pixels, shadow maps, grass, draw distances and texture sizes.
// px: most pixels ever drawn (millions), dpr: highest pixel ratio, lod: how far detailed models reach (1 = full), trees/grass in metres
export const TIERS = [
  { name: 'Lite', px: .92, dpr: 1, aa: 0, small: 1, lite: 1, ao: 0, clouds: 0, vol: 0, blur: 0, mirror: 0, casc: 1, shadow: [1024], every: [3], grass: .28, grassR: 30, trees: 46, lod: .5, detail: .55, tex: 512, chunk: 512, car: 1024, mask: 2048, aniso: 2, rain: .35, mips: 5 },
  { name: 'Fast', px: 1.5, dpr: 1, aa: 2, small: 1, lite: 0, ao: 0, clouds: 0, vol: 0, blur: 0, mirror: 0, casc: 3, shadow: [1024, 1024, 2048], every: [2, 6, 0], grass: .45, grassR: 46, trees: 60, lod: .75, detail: .8, tex: 512, chunk: 512, car: 1024, mask: 4096, aniso: 4, rain: .6, mips: 6 },
  { name: 'Balanced', px: 2.6, dpr: 1.5, aa: 4, small: 0, lite: 0, ao: 1, clouds: 1, vol: 1, blur: 1, mirror: .4, casc: 3, shadow: [2048, 2048, 2048], every: [1, 4, 0], grass: .72, grassR: 62, trees: 78, lod: 1, detail: 1, tex: 512, chunk: 1024, car: 1024, mask: 4096, aniso: 8, rain: 1, mips: 6, cap: 720, steps: 40 },
  { name: 'Ultra', px: 4.2, dpr: 1.5, aa: 4, small: 0, lite: 0, ao: 1, clouds: 1, vol: 1, blur: 1, mirror: .5, casc: 3, shadow: [3072, 3072, 4096], every: [1, 3, 0], grass: 1, grassR: 62, trees: 78, lod: 1.4, detail: 1.25, tex: 512, chunk: 1024, car: 2048, mask: 4096, aniso: 12, rain: 1, mips: 6, cap: 860, steps: 48 },
];
// what the models may cost at most, checked in the dev build (triangles per level of detail)
export const BUDGET = { calls: [260, 340, 420, 480], tris: [.45e6, .8e6, 1.5e6, 2.2e6], prop: 4400, propFar: 700, person: 20000, personFar: 2600 };
export const Q = { tier: 2, ...TIERS[2] };
export const setTier = n => Object.assign(Q, TIERS[n], { tier: n });
// A quarter of a second of measuring instead of guessing from the model name: how fast are this GPU and this processor? 1 = a 2026 MacBook Pro
export function probe(r) {
  const gl = r.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'), gpuName = String(x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)); const soft = /swiftshader|llvmpipe|softpipe|basic render|software/i.test(gpuName);
  let t = performance.now(), v = 0; for (let i = 0; i < 600000; i++) v += tnoise(i * .137, i * .071, 64, 3); let c = 1e9; for (let k = 0; k < 2; k++) { t = performance.now(); for (let i = 0; i < 600000; i++) v += tnoise(i * .137 + k, i * .071, 64, 3); c = Math.min(c, performance.now() - t); }
  let g = 1e9; if (!soft) { const S = 512, rt = new THREE.WebGLRenderTarget(S, S, { depthBuffer: false }), px = new Uint8Array(4), m = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending, /* blending, or tile-based GPUs would only shade the last layer */ uniforms: { k: { value: v % 1 } }, vertexShader: 'varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: 'varying vec2 u; uniform float k; void main(){ vec3 p=vec3(u*7.,k); float s=0.; for(int i=0;i<64;i++){ p=fract(p*1.31+p.yzx*.77+float(i)*.013); s+=dot(p,p.zxy)*sqrt(p.x+.1); } gl_FragColor=vec4(fract(s)); }' }), q = new FullScreenQuad(m);
    const run = n => { const a = performance.now(); r.setRenderTarget(rt); for (let i = 0; i < n; i++) { m.uniforms.k.value += .01; q.render(r); } r.readRenderTargetPixels(rt, 0, 0, 1, 1, px); return performance.now() - a; }; run(1); let n = 4, ms = run(n); const end = performance.now() + 140; while (ms < 14 && n < 2048 && performance.now() < end) { n *= 3; ms = run(n); } g = ms / n; if (performance.now() < end) g = Math.min(g, run(n) / n); r.setRenderTarget(null); rt.dispose(); m.dispose(); q.dispose(); }
  const gpu = soft ? 0 : GPU1 / g, cpu = CPU1 / c, mem = navigator.deviceMemory || 8, cores = navigator.hardwareConcurrency || 4;
  // one frame on that Mac takes about 1.3, 2, 4.5 and 7.5 ms of GPU time from Lite to Ultra, so this is what 60 fps needs
  let tier = gpu > .55 ? 3 : gpu > .3 ? 2 : gpu > .12 ? 1 : 0; if (soft || cpu < .18 || cores <= 2 || mem <= 2) tier = 0; else if (cpu < .26 || mem <= 4) tier = Math.min(tier, 1);
  return { tier, soft, gpu: +gpu.toFixed(3), cpu: +cpu.toFixed(2), gpuName, mem, cores, raw: [g, c] };
}
const GPU1 = .135, CPU1 = 5.9; // ms measured on that MacBook Pro
// Keeps the frame rate up while playing. Slow because of pixels: draw fewer. Slow because of the processor: draw fewer things
export class Governor {
  constructor() { this.reset(); }
  reset() { this.scale = 1; this.relief = 0; this.dt = .0167; this.js = .004; this.t = 0; this.hold = 3; this.ok = 0; this.wait = 10; }
  step(dt, js) { // seconds; returns true when something changed
    this.t += dt; if (dt > 1.5) return false; dt = Math.min(dt, .25); this.dt += (dt - this.dt) * .04; this.js += (js - this.js) * .04; if ((this.hold -= dt) > 0) return false;
    if (this.dt > .0195) { this.ok = 0; this.hold = 1.6; if (this.js > .0115) { if (this.relief < 3) { this.relief++; return true; } } if (this.scale > .56) { this.scale = Math.max(.55, this.scale * Math.max(.8, Math.sqrt(.0165 / this.dt))); this.wait = Math.min(60, this.wait * 1.5); return true; } if (this.relief < 3) { this.relief++; return true; } return false; }
    if (this.dt < .0174) { this.ok += dt; if (this.ok > this.wait) { this.ok = 0; this.hold = 2; if (this.scale < 1) { this.scale = Math.min(1, this.scale * 1.09); return true; } if (this.relief > 0 && this.js < .008) { this.relief--; return true; } } } else this.ok = 0; return false;
  }
}

// Shared GLSL and switches for the visual effects. Every effect can be turned off on its own (FX), which the dev build uses for before/after shots.
export const FX = { noise: { value: 1 }, normals: { value: 1 }, sss: { value: 1 }, rim: { value: 1 }, reflect: { value: 1 }, snow: { value: 0 }, fall: { value: 0 } }; // snow: how much lies on the ground, fall: 1 when it snows instead of rains
// Noise in world space. The noise itself is generated at start-up (textures.js); two rotated layers with unrelated scales hide the tiling.
// Needs the sampler tNo to be declared first
export const NOISE = `
float gh1(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
const mat2 gRot=mat2(.8,.6,-.6,.8);
float fbm3(vec2 p){ return clamp((texture2D(tNo,p*.25).r*.58+texture2D(tNo,gRot*p*.1373+.37).g*.42-.5)*1.45+.5,0.,1.); }
float fbm5(vec2 p){ return fbm3(p); }
`;
// Fresnel rim light: the edge of the hero picks up the sky and, against the sun, a warm outline
export const RIM = { c: { value: null }, s: { value: null }, d: { value: null } };
export function addRim(m, k = 1) {
  if (Array.isArray(m)) return m.map(q => addRim(q, k)); if (!m?.isMeshStandardMaterial || m.transparent || m.userData.rim) return m; m.userData.rim = 1; const old = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = function (s, r) { old.call(this, s, r); Object.assign(s.uniforms, { uRim: FX.rim, uRimC: RIM.c, uRimS: RIM.s, uRimD: RIM.d }); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uRim; uniform vec3 uRimC,uRimS,uRimD;').replace('#include <opaque_fragment>', `if(uRim>.5){ float litR=1.;
#if NUM_DIR_LIGHTS>0
 litR=.3+.7*csmLit;
#endif
 float fr=pow(1.-clamp(dot(normal,geometryViewDir),0.,1.),3.8); vec3 up=(viewMatrix*vec4(0.,1.,0.,0.)).xyz, sd=(viewMatrix*vec4(uRimD,0.)).xyz; float bk=pow(clamp(dot(-geometryViewDir,sd),0.,1.),2.); float sl=.25+.75*smoothstep(-.35,.6,dot(normal,sd)); outgoingLight+=fr*(uRimC*(.55+.45*dot(normal,up))+uRimS*sl*(.12+bk)*litR)*${k.toFixed(2)}; }\n#include <opaque_fragment>`); };
  m.customProgramCacheKey = () => 'rim' + k + key; m.needsUpdate = true; return m;
}
// Materials with a cheaper variant for weak GPUs: `#ifdef LITE` in their shaders
const LM = []; export const liteMat = m => { LM.push(m); return m; };
export function setLite(on) { for (const m of LM) { const d = m.defines ||= {}; if (!!d.LITE === !!on) continue; if (on) d.LITE = 1; else delete d.LITE; m.needsUpdate = true; } }

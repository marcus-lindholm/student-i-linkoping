import * as THREE from 'three';
import { Q } from './quality.js'; import { L } from './lod.js';
// Three nested shadow maps around the player: crisp close up, medium for the block, wide for the rest of the city.
// Each is a directional light, but only the first one lights anything; the other two just carry a shadow map.
const C = THREE.ShaderChunk; export const CASC = [{ E: 24, far: 900, back: 420 }, { E: 105, far: 900, back: 420 }, { E: 640, far: 3600, back: 1900 }];
{
  const call = 'getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] )';
  if (!C.lights_fragment_begin.includes(call) || !C.lights_fragment_begin.includes('i < NUM_DIR_LIGHTS')) throw new Error('three.js changed its light shader');
  C.lights_fragment_begin = C.lights_fragment_begin.replace(call, '( csmLit = csmShadow() )').replace('i < NUM_DIR_LIGHTS', 'i < 1');
  // street lamps and headlights that are off or out of reach cost nothing per pixel
  if (!C.lights_fragment_begin.includes('RE_Direct( directLight,')) throw new Error('three.js changed its light shader'); C.lights_fragment_begin = C.lights_fragment_begin.replaceAll('RE_Direct( directLight,', 'if ( directLight.visible ) RE_Direct( directLight,');
  const s = i => `getShadow(directionalShadowMap[${i}],directionalLightShadows[${i}].shadowMapSize,1.,directionalLightShadows[${i}].shadowBias,directionalLightShadows[${i}].shadowRadius,vDirectionalShadowCoord[${i}])`;
  C.shadowmap_pars_fragment += `
float csmLit=1.;
#if defined(USE_SHADOWMAP)&&NUM_DIR_LIGHT_SHADOWS==3
float csmEdge(vec4 c){ vec2 d=abs(c.xy-.5); return smoothstep(.485,.43,max(d.x,d.y))*step(c.z,1.); }
float csmShadow(){ float a=csmEdge(vDirectionalShadowCoord[0]); float r=a>0.?${s(0)}:1.; if(a>=1.) return r; float b=csmEdge(vDirectionalShadowCoord[1]); float q=b>0.?${s(1)}:1.; if(b<1.){ float c=csmEdge(vDirectionalShadowCoord[2]); q=mix(c>0.?mix(1.,${s(2)},c):1.,q,b); } return mix(q,r,a); }
#elif defined(USE_SHADOWMAP)&&NUM_DIR_LIGHT_SHADOWS>0
float csmShadow(){ return ${s(0)}; }
#endif
`;
}
const X = new THREE.Vector3(), Y = new THREE.Vector3(), D = new THREE.Vector3(), P = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
export class Cascades {
  constructor(scene, sun) {
    this.L = CASC.map((c, i) => { const l = i ? new THREE.DirectionalLight(0xffffff, 0) : sun; if (i) scene.add(l, l.target); const s = l.shadow; s.camera.near = 10; s.camera.far = c.far; s.autoUpdate = false; s.needsUpdate = true; return l; });
    this.n = 0; this.at = null; this.slow = 1; this.tier();
  }
  tier() { // Lite: a single map that covers the street you are on
    this.L.forEach((l, i) => { const on = i < Q.casc, c = CASC[i], s = l.shadow, k = s.camera, px = Q.shadow[i] || 512; c.e = i ? c.E : Q.casc > 1 ? c.E : 46; c.every = Q.every[i] ?? 0; l.visible = on; l.castShadow = on; k.left = k.bottom = -c.e; k.right = k.top = c.e; k.updateProjectionMatrix(); k.layers.mask = 1 | (i || Q.casc < 2 ? 1 << L.FAR : 1 << L.NEAR); const t = c.e * 2 / px; s.mapSize.setScalar(px); s.map?.depthTexture?.dispose(); s.map?.dispose(); s.map = null; s.needsUpdate = true; s.normalBias = Q.casc < 2 ? .06 : [.018, .06, .3][i]; s.bias = [-.00025, -.0004, -.0005][i]; s.radius = [1.6, 1.2, 1][i]; l.userData.tex = t; }); this.at = null;
  }
  // c: what the player looks at; d: direction towards the light
  update(c, d, force) {
    D.copy(d).normalize(); X.crossVectors(UP, D).normalize(); Y.crossVectors(D, X); this.n++;
    this.L.forEach((l, i) => {
      if (i >= Q.casc) return; const q = CASC[i], s = l.shadow; if (!force && s.map) { if (q.every) { if ((this.n + i) % (q.every * this.slow)) return; } else if (this.at && this.at.distanceTo(c) < 60 && this.dir.dot(D) > .99998) return; } if (!q.every) { this.at = (this.at || new THREE.Vector3()).copy(c); this.dir = (this.dir || new THREE.Vector3()).copy(D); }
      const t = l.userData.tex; P.copy(c); const a = Math.round(P.dot(X) / t) * t, b = Math.round(P.dot(Y) / t) * t, e = P.dot(D); P.set(0, 0, 0).addScaledVector(X, a).addScaledVector(Y, b).addScaledVector(D, e); l.target.position.copy(P); l.position.copy(P).addScaledVector(D, q.back); l.target.updateMatrixWorld(); l.updateMatrixWorld(); s.needsUpdate = true;
    });
  }
}

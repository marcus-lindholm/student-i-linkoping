import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
// Raymarched cloud layer. The same function draws the visible clouds, the ones in the lake and the ones that light the city.
export const cloudTex = { value: null };
export function buildCloudNoise(r, n = 96) { // tileable 3D noise, drawn slice by slice on the GPU: r billow, g fine worley, b soft perlin
  const rt = new THREE.WebGL3DRenderTarget(n, n, n, { depthBuffer: false, type: THREE.UnsignedByteType, format: THREE.RGBAFormat }); const t = rt.texture; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter;
  const m = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { z: { value: 0 } }, vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: `varying vec2 vUv; uniform float z;
vec3 h3(vec3 p){ p=vec3(dot(p,vec3(127.1,311.7,74.7)),dot(p,vec3(269.5,183.3,246.1)),dot(p,vec3(113.5,271.9,124.6))); return fract(sin(p)*43758.5453); }
float wor(vec3 p,float k){ p*=k; vec3 i=floor(p),f=fract(p); float d=1.; for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)for(int w=-1;w<=1;w++){ vec3 o=vec3(float(x),float(y),float(w)); vec3 q=o+h3(mod(i+o,k))-f; d=min(d,dot(q,q)); } return 1.-sqrt(d); }
float per(vec3 p,float k){ p*=k; vec3 i=floor(p),f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.); float r=0.; for(int x=0;x<2;x++)for(int y=0;y<2;y++)for(int w=0;w<2;w++){ vec3 o=vec3(float(x),float(y),float(w)); vec3 g=normalize(h3(mod(i+o,k))*2.-1.); vec3 a=mix(1.-u,u,o); r+=dot(g,f-o)*a.x*a.y*a.z; } return r*.9+.5; }
void main(){ vec3 p=vec3(vUv,z); float w=wor(p,4.)*.625+wor(p,8.)*.25+wor(p,16.)*.125; float pf=per(p,4.)*.55+per(p,8.)*.3+per(p,16.)*.15; float r=clamp((pf-(1.-w)*.55)/(1.-(1.-w)*.55)*1.25,0.,1.); gl_FragColor=vec4(r,wor(p,8.)*.6+wor(p,16.)*.28+wor(p,24.)*.12,pf,1.); }` });
  const q = new FullScreenQuad(m), old = r.getRenderTarget(); for (let i = 0; i < n; i++) { m.uniforms.z.value = (i + .5) / n; r.setRenderTarget(rt, i); q.render(r); } r.setRenderTarget(old); m.dispose(); q.dispose(); cloudTex.value = t;
}
// needs uniforms: uSun, uSunC, uAmb, uCov, uT, uNight, tNo and tCl
export const CLOUDS = `
uniform mediump sampler3D tCl;
const float CB=850.,CT=1950.;
float cDen(vec3 p,bool fine){ float h=(p.y-CB)/(CT-CB); if(h<0.||h>1.) return 0.; vec3 q=p+vec3(uT*9.,0.,uT*4.); float wm=texture2D(tNo,q.xz*.000052).r*.62+texture2D(tNo,q.xz*.00017+.3).g*.38;
 float cov=smoothstep(.66-uCov*.42,.92-uCov*.42,wm); if(cov<.01) return 0.; float g=smoothstep(0.,.1,h)*smoothstep(1.,mix(.35,.75,cov),h); float s=texture(tCl,q*vec3(.00029,.00046,.00029)).r; float d=smoothstep(1.-cov*.82,1.12-cov*.45,s*.62+g*.42)*g; if(d<=.002) return 0.;
 if(fine){ float e=texture(tCl,q*.0021+vec3(0.,-uT*.004,0.)).g; d=max(0.,d-(1.-e)*mix(.42,.2,h)*(1.-d*.6)); } return d; }
// rgb = light scattered towards the viewer, a = how much of the sky behind still shows
vec4 cloudMarch(vec3 ro,vec3 rd,int N,float j){ if(rd.y<.012) return vec4(0.,0.,0.,1.); float t0=(CB-ro.y)/rd.y,t1=(CT-ro.y)/rd.y; if(t0>42000.) return vec4(0.,0.,0.,1.); t1=min(t1,t0+5200.); float dt=(t1-t0)/float(N),t=t0+dt*j,T=1.; vec3 C=vec3(0.); float mu=dot(rd,uSun);
 float ph=mix(.75*(1.-.36)/pow(1.36-1.2*mu,1.5),.8*(1.-.09)/pow(1.09+.6*mu,1.5),.45); vec3 sd=normalize(vec3(uSun.x,max(uSun.y,.06),uSun.z)); 
 float fineL=0.; for(int i=0;i<N;i++){ if(T<.02||t>t1) break; vec3 p=ro+rd*t; float d=cDen(p,fineL>.5); if(d>.002&&fineL<.5){ fineL=6.; t-=dt*.8*j; continue; } // found cloud: step back and look closer
  float ds=fineL>.5?dt*.3:dt; if(d>.002){ fineL=5.; float od=0.; for(int k=0;k<4;k++){ float s=70.*pow(1.9,float(k))*(.7+.6*j); od+=cDen(p+sd*s,false)*s*.7; } float h=(p.y-CB)/(CT-CB); float sh=max(exp(-od*.0075),exp(-od*.0019)*.34); float pw=1.-exp(-d*4.); vec3 L=uSunC*sh*ph*mix(.6,1.,pw)*2.1+uAmb*mix(.5,1.1,h)+vec3(.030,.020,.013)*uNight*(1.-h); float a=1.-exp(-d*ds*.0085); C+=T*a*L; T*=1.-a; } else if(fineL>.5) fineL-=1.; t+=ds; }
 float far=smoothstep(7000.,34000.,t0); return vec4(C*(1.-far),mix(T,1.,far)); }
`;

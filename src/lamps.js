import * as THREE from 'three';
import { clamp, wrapA } from './util.js';
// The lights of the C30, bulb by bulb. Where each bulb sits follows the owner's manual (pages 185-188) and the lamp itself:
// front: middle lens Bi-Xenon, dipped and main beam from one arc; inner reflector a halogen bulb that joins in on main beam, and the parking bulb; outer lens indicator, amber corner side marker
// rear: brake light in the tall part, three parking bulbs around the arch, indicator in the round bowl, reversing light beside it
export const B0 = { value: new THREE.Vector4() }, B1 = { value: new THREE.Vector4() }, B2 = { value: 0 }; // light from: xenon arc, share of main beam, parking, brake; indicator left, indicator right, reversing; how warm the arc is. B2: the halogen main beam
// A filament. Current heats it, and it loses heat with the fourth power of its temperature: quick to glow orange, slower to go white, and it fades out through orange
class Bulb { constructor(tau) { this.tau = tau; this.T = 0; this.L = 0; } step(dt, on) { const n = Math.max(1, Math.ceil(dt / .004)), h = dt / n; let T = this.T; for (let i = 0; i < n; i++) T = Math.max(0, T + h * ((on ? 1 : 0) - T * T * T * T) / this.tau); this.T = T; const L = Math.pow(T, 5); this.L = L < .003 ? 0 : Math.min(1, L); return this.L; } }
// A xenon arc, 35 W. No filament: a high-voltage pulse strikes it with a blue-white flash, it drops back, and then takes seconds to reach full light as the salts evaporate.
// Switched off it is dark at once, but it stays warm, so a restrike comes up faster
class Arc { constructor() { this.heat = 0; this.t = 0; this.L = 0; } step(dt, on) { if (on) { this.t += dt; this.heat += (1 - this.heat) * (1 - Math.exp(-dt / 1.7)); } else { this.t = 0; this.heat *= Math.exp(-dt / 22); } const want = on ? this.t < .03 ? 0 : .34 + .66 * this.heat + .75 * Math.exp(-(this.t - .03) / .055) * (1 - .6 * this.heat) : 0; this.L += (want - this.L) * (1 - Math.exp(-dt / .012)); if (this.L < .003) this.L = 0; return this.L; } }
export class Lamps {
  constructor() { this.sw = 2; this.high = false; this.flash = 0; this.ind = 0; this.haz = false; this.t = 0; this.lit = false; this.turned = 0; this.arc = new Arc(); this.shut = 0; this.b = { low: new Bulb(.05), high: new Bulb(.05), hal: new Bulb(.17), park: new Bulb(.08), brake: new Bulb(.10), left: new Bulb(.10), right: new Bulb(.10), rev: new Bulb(.10) }; }
  turn() { this.sw = (this.sw + 1) % 3; if (this.sw < 2) this.high = false; return ['Lights off', 'Parking lights', 'Low beam'][this.sw]; }
  beam() { if (this.sw === 2) { this.high = !this.high; return this.high ? 'High beam' : 'Low beam'; } this.flash = .35; return ''; } // without low beam the stalk only flashes
  signal(d) { this.ind = this.ind === d ? 0 : d; this.turned = 0; this.t = 0; } hazard() { this.haz = !this.haz; this.t = 0; }
  // on: somebody is at the wheel with the ignition on. Returns 1 or 2 when the indicator relay clicks on or off
  step(dt, car, on) {
    const b = this.b, key = on && !(car.crank > 0), L = on ? this.ind : 0; if (L) { this.turned += wrapA(car.a - (this.a0 ?? car.a)); if (this.turned * L > .55 && Math.abs(car.st) < .03) { this.ind = 0; } } this.a0 = car.a; if (!on) this.ind = 0; // the stalk springs back after the turn
    const busy = L !== 0 || this.haz; if (busy) this.t += dt; const lit = busy && this.t % .68 < .36, click = lit !== this.lit ? lit ? 1 : 2 : 0; this.lit = lit; this.flash = Math.max(0, this.flash - dt);
    const main = key && (this.high || this.flash > 0), low = key && this.sw === 2; this.arc.step(dt, low || main); this.shut = clamp(this.shut + (main ? dt : -dt) / .07); /* main beam folds a shutter away in the xenon lens and lights the halogen bulb beside it */ b.hal.step(dt, main); b.low.step(dt, low); b.high.step(dt, main); /* these two are the lamps on the dash */ b.park.step(dt, this.sw === 1 || on && this.sw === 2); b.brake.step(dt, on && car.brake); b.rev.step(dt, key && car.gear < 0); b.left.step(dt, lit && (this.haz || L > 0)); b.right.step(dt, lit && (this.haz || L < 0));
    B0.value.set(this.arc.L, this.shut, b.park.L, b.brake.L); B1.value.set(b.left.L, b.right.L, b.rev.L, this.arc.heat); B2.value = b.hal.L; return click;
  }
}
// ------------------------------------------------ what a lit bulb does to the lamp around it. vO: position on the car in metres, vFw: forwards
export const LAMP = `
vec3 fil(float l,vec3 c){ return c*l*vec3(1.,pow(l+1e-4,.2),pow(l+1e-4,.5)); }
vec3 arc(float l){ return l*mix(vec3(.55,.70,1.35),vec3(.90,.97,1.12),uB1.w); } // blue while it is cold, then white with a touch of blue
float spotAt(vec2 p,vec2 c,float r){ vec2 d=(p-c)/r; return exp(-dot(d,d)); }
vec3 lampGlow(float k,vec3 o,float face,inout vec3 base){
 vec2 p=vec2(abs(o.x),o.y); float ind=o.x>0.?uB1.x:uB1.y; const vec3 WH=vec3(1.,.84,.62),AM=vec3(1.,.20,.0),RE=vec3(1.,.010,.004); vec3 e=vec3(0.);
 if(k<1.5){ if(p.x>.662) e=fil(ind,AM)*(.45+1.5*spotAt(p,vec2(.700,.680),.018)); else { float r=length(p-vec2(.612,.677)); e=arc(uB0.x)*((.12+10.*spotAt(p,vec2(.612,.677),.030))*(.10+.90*pow(face,5.))*(1.+.7*uB0.y)); e+=arc(uB0.x)*vec3(.25,.35,1.)*.55*smoothstep(.030,.040,r)*(1.-face*.6); } }
 else if(k<2.5){ // the red glass
  float hi=.625-.503*(p.y-1.085),lo=.513-.30*(p.y-1.085),f=(hi-p.x)/(hi-lo),in1=smoothstep(.17,.25,f)*smoothstep(1.,.93,f),up=smoothstep(1.060,1.070,p.y); float cell=in1*up;
  float br=cell*smoothstep(1.216,1.208,p.y),rib=1.-.22*(.5+.5*sin(p.y*1150.))*clamp(1.6-fwidth(p.y)*900.,0.,1.); base*=mix(1.,mix(1.55,.62,smoothstep(1.216,1.208,p.y))*rib,cell);
  e+=fil(uB0.w,RE)*(br*(.30+1.15*spotAt(vec2(f*.10,p.y),vec2(.052,1.163),.032))*rib+.018);
  float arch=smoothstep(.909,.918,p.y)*smoothstep(1.054,1.040,p.y)*smoothstep(.762,.750,p.x),hot=spotAt(p,vec2(.733,.972),.020)+spotAt(p,vec2(.668,1.028),.020)+spotAt(p,vec2(.560,.985),.020);
  e+=fil(uB0.z,RE)*(arch*(.10+.42*hot)+.006); }
 else if(k<3.5) e=fil(uB0.w,RE)*.95; // high-level brake light
 else if(k<5.5){ // clear glass and the reflectors behind it
  if(o.z<-1.6&&p.x>.5&&p.x<.74&&p.y>.91&&p.y<1.07){ float r=length(p-vec2(.657,.968)),bowl=smoothstep(.054,.047,r); base=mix(base,vec3(.62,.24,.07),bowl*exp(-r*r/2.2e-4)*.8);
   e=bowl*fil(ind,AM)*(.42+1.5*exp(-r*r/5e-4))+(1.-bowl)*step(p.x,.66)*fil(uB1.z,WH)*(.26+1.3*spotAt(p,vec2(.578,.952),.020)); }
  else if(o.z>1.6&&p.x>.43&&p.y>.6&&p.y<.75){ if(p.x<.562){ float r=length(p-vec2(.498,.679)); e=fil(uB2,vec3(1.,.66,.33))*(.30+7.*exp(-r*r/5e-4))*(.12+.88*pow(face,4.))+fil(uB0.z,WH)*(.05+1.2*exp(-r*r/2.6e-4)); } else if(p.x>.665) e=fil(ind,AM)*(.35+1.3*spotAt(p,vec2(.700,.680),.03)); else e=arc(uB0.x)*.22*face; }
  else if(p.x>.9&&p.y>.98) e=fil(ind,AM)*.9; // repeater in the mirror
  else if(o.z<-1.88&&p.y>.735&&p.y<.765&&p.x<.18) e=fil(uB0.z,WH)*.9; } // number plate lamps
 else e=fil(uB0.z,AM)*(.12+.75*spotAt(p,vec2(.752,.688),.020)); // side marker
 return e; }`;
// ------------------------------------------------ what they do to the road
// A spot light with a negative decay is a pair of headlights: decay = -1 - (share of main beam), and the cosine of its cone is how bright the halogen main beam is. The pattern is worked out per pixel in degrees from each lamp.
// Dipped beam for right-hand traffic: a sharp edge 0.57 degrees below level, rising at 15 degrees to the right so it lights the verge and signs but not oncoming drivers
{
  const C = THREE.ShaderChunk, sig = 'void getSpotLightInfo( const in SpotLight spotLight, const in vec3 geometryPosition, out IncidentLight light ) {'; if (!C.lights_pars_begin.includes(sig)) throw new Error('three.js changed its spot lights');
  C.lights_pars_begin = C.lights_pars_begin.replace(sig, `
	float headBeam(vec3 v,vec3 F,vec3 R,vec3 U,float hi){ float z=dot(v,F); if(z<.05) return 0.; float x=dot(v,R),y=dot(v,U),d2=dot(v,v); float h=degrees(atan(x,z)),t=degrees(atan(y,length(vec2(x,z)))); float E=0.;
		if(hi<1.){ float c=-.57+min(max(h,0.)*.268,1.9),b=c-t; float cut=smoothstep(-.10,.28,b); b=max(b,0.); E+=(1.-hi)*2.*(cut*(26.*exp(-(h-1.6)*(h-1.6)/52.)*exp(-b/1.9)+17.*exp(-h*h/1700.)*exp(-b/4.2))+.10*exp(-h*h/500.)*exp(-t*t/60.)); }
		if(hi>0.) E+=hi*2.*(62.*exp(-h*h/44.-t*t/13.)+11.*exp(-h*h/380.-t*t/52.)); return E/max(d2,1.6)*smoothstep(.45,1.1,z); /* not the car's own nose */ }
	${sig}
		if(spotLight.decay<0.){ light.color=vec3(0.); light.visible=false; light.direction=spotLight.direction; float hal=max(spotLight.coneCos,0.); if(spotLight.color.r+hal<=1e-4) return; vec3 v=geometryPosition-spotLight.position,F=-spotLight.direction; float d=length(v); if(d>spotLight.distance||dot(v,F)<-.5) return;
			vec3 R=normalize(cross(F,viewMatrix[1].xyz)),U=cross(R,F); float hi=-spotLight.decay-1.; float far=smoothstep(spotLight.distance,spotLight.distance*.7,d); vec3 E=spotLight.color*(headBeam(v-R*.61,F,R,U,hi)+headBeam(v+R*.61,F,R,U,hi)); if(hal>1e-4) E+=vec3(1.,.77*(.35+.65*pow(hal,.2)),.50*pow(hal,.4))*hal*42.*(headBeam(v-R*.50,F,R,U,1.)+headBeam(v+R*.50,F,R,U,1.)); E*=far; light.direction=normalize(-v/max(d,.01)+viewMatrix[1].xyz*.13); /* rough asphalt sends grazing light back to the driver, more than a flat surface would */ light.color=E; light.visible=E.r+E.b>1e-4; return; }`);
}
export function headSpot() { const s = new THREE.SpotLight(0xe8f2ff, 0, 190, .6, .5, -1); s.position.set(0, .68, 1.95); s.target.position.set(0, .68, 12); return s; }
export const aim = (s, l, night) => { const L = l.arc.L, h = l.arc.heat, m = .6 * l.shut, n = .03 + .97 * night; s.decay = -1 - m / (1 + m); s.intensity = L * (1 + m) * n * BEAM; s.color.setRGB(.62 + .30 * h, .76 + .19 * h, 1.22 - .18 * h); s.angle = Math.acos(Math.min(.9999, l.b.hal.L * n)); };
const BEAM = 82; // a xenon arc gives about twice the light of a halogen bulb; part of that goes into a wider beam
// ------------------------------------------------ the glass sunroof: shut, tilted up at the rear, or slid back under the roof
export class Sunroof {
  constructor() { this.want = 0; this.tilt = 0; this.slide = 0; this.run = 0; }
  next() { this.want = (this.want + 1) % 3; return ['Sunroof closed', 'Sunroof tilted', 'Sunroof open'][this.want]; }
  step(dt) { const go = (v, t, s) => t > v ? Math.min(t, v + dt / s) : Math.max(t, v - dt / s), t0 = this.tilt, s0 = this.slide; if (this.want === 2) { if (this.tilt > 0) this.tilt = go(this.tilt, 0, .9); else this.slide = go(this.slide, 1, 3.4); } else if (this.slide > 0) this.slide = go(this.slide, 0, 3.4); else this.tilt = go(this.tilt, this.want === 1 ? 1 : 0, .9); this.run = clamp(this.run + (t0 !== this.tilt || s0 !== this.slide ? 9 : -9) * dt); }
  // first it drops below the skin, then it travels
  pose(p, wind, hole) { const e = t => t * t * (3 - 2 * t), s = this.slide, drop = e(clamp(s / .14)), go = e(clamp((s - .10) / .90)); p.rotation.x = e(this.tilt) * .112 - drop * .012; p.position.set(0, 1.425 - drop * .027, .062 - go * .372); const w = e(clamp((s - .12) / .25)); wind.visible = w > .01; wind.scale.y = Math.max(.01, w); hole.value = go * .372; }
}

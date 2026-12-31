import * as THREE from 'three';
import { clamp, lerp, damp, wrapA } from './util.js';
import { groundAt, surfaceAt, slopeAt } from './terrain.js';
import { buildC30, WB } from './c30.js'; import { U } from './textures.js'; import { FX } from './gfx.js'; import { Chassis, Gearbox, SPEC, ratio } from './chassis.js'; import { Lamps, Sunroof, aim } from './lamps.js';
// The C30 T5 in the game world: the player's feet and hands, the road under each wheel, walls, and the pose of the model. The mechanics are in chassis.js
const LOOSE = s => s === 0 || s === 5, AX = 1.3187, HT = .746; // grass and sand; half the wheelbase and track of the model
export class Car {
  constructor(scene) { const c = this.m = buildC30(); this.root = c.root; scene.add(c.root); this.c = new Chassis(); this.box = new Gearbox(); this.lamps = new Lamps(); this.roof = new Sunroof(); this.auto = false; Object.assign(this, { x: 0, z: 0, y: 0, a: 0, v: 0, vd: 0, st: 0, rpm: 0, thr: 0, ped: 0, brake: false, slip: 0, sk: [0, 0, 0, 0], sf: [1, 1, 1, 1], on: false, wa: [0, 0, 0, 0], pit: 0, rol: 0, blow: 0, temp: 0, gp: 0, gr: 0 }); this.dyn = [0, 1, 2].map(() => ({ x: 1e9, z: 0, r: .95, car: 1 })); }
  get gear() { return this.box.gear; } get boost() { return this.c.boost; }
  place(x, z, a) { this.c.reset(); this.box.reset(); Object.assign(this, { x, z, a, vd: a, v: 0, st: 0, y: groundAt(x, z) }); this.settle(1); this.pose(0); this.park(true); }
  park(solid) { [0, 1.25, -1.25].forEach((o, i) => { this.dyn[i].x = solid ? this.x + Math.sin(this.a) * o : 1e9; this.dyn[i].z = this.z + Math.cos(this.a) * o; }); }
  start() { this.on = true; this.rpm = 0; this.crank = .75; this.c.reset(); this.box.reset(); this.ped = 0; this.park(false); } stop() { this.on = false; this.v = 0; this.slip = 0; this.sk.fill(0); this.c.reset(); this.park(true); }
  // the gear lever: +1 up, -1 down, in the order R N 1 2 3 4 5 6. Says why when it will not go in
  lever(d) { if (this.box.t > 0) return 'none'; const g = this.gear + d; const r = this.box.shift(g, this.c); if (r === 'moving' && g < 0) return 'reverse'; return r; }
  // f, s: -1..1 from the keys; hand: handbrake; clutch: clutch pedal held. The throttle is always all the way down. Adds events for the player
  update(dt, f, s, hand, world, ev, clutch) {
    const c = this.c, b = this.box, sA = Math.sin(this.a), cA = Math.cos(this.a), wet = U.wet.value * (1 - FX.snow.value), snow = FX.snow.value; const MU = [], P = [[AX, HT], [AX, -HT], [-AX, HT], [-AX, -HT]]; let roll = 0;
    P.forEach(([p, q], i) => { const k = this.sf[i] = surfaceAt(this.x + sA * p + cA * q, this.z + cA * p - sA * q, this.y); MU[i] = SPEC.mu * lerp(LOOSE(k) ? .5 : k === 3 ? .62 : k === 4 ? .86 : k === 2 ? .95 : 1, .32, snow) * (1 - wet * .3); roll += (LOOSE(k) ? .06 : k === 3 ? .022 : 0) / 4; }); this.surf = surfaceAt(this.x, this.z, this.y);
    const gx = -9.81 * slopeAt(this.x, this.z, sA, cA, this.y), gy = -9.81 * slopeAt(this.x, this.z, cA, -sA, this.y); if (this.crank > 0) { this.crank -= dt; f = 0; if (this.crank <= 0) c.we = 105; } const run = !(this.crank > 0);
    // feet
    const back = b.gear < 0; let gas = f > 0 ? 1 : 0, brk = f < 0 ? 1 : 0; if (this.auto) { if (back) { gas = f < 0 ? 1 : 0; brk = f > 0 ? 1 : 0; } if (f < 0 && c.u < .4 && b.gear >= 0 && !b.t) b.shift(-1, c); else if (f > 0 && c.u > -.4 && b.gear < 1 && !b.t) b.shift(1, c); if (b.gear !== (back ? -1 : 1) && f && Math.abs(c.u) < .4) brk = 0; }
    const full = gas > 0; this.ped = damp(this.ped, gas, full ? 20 : 16, dt); const old = this.thr, boost = c.boost, thr = run ? this.ped : 0, h = b.feet(dt, thr < .01 ? 0 : thr, clutch, c, true);
    if (this.auto && b.gear > 0 && !b.t && run) { const inp = Math.abs(c.u) / SPEC.R * ratio(b.gear) * 9.549; if (inp > (full ? 6300 : 2600 + this.ped * 2700) && b.gear < 6 && f >= 0) b.shift(b.gear + 1, c); else if (b.gear > 1 && inp < 1250 + this.ped * (full ? 2100 : 700) && inp / ratio(b.gear) * ratio(b.gear - 1) < 5600) b.shift(b.gear - 1, c); }
    this.thr = h.thr; if (old > .5 && this.thr <= .5 && boost > .45) this.blow++; // blow-off valve
    const hold = !gas && !clutch && Math.abs(c.u) < .35 && h.clutch < .05; const brake = brk || (hold ? .5 : 0); this.brake = brk > 0;
    // hands: as much lock as the front tyres can use, and by itself the wheel turns into a slide
    const av = Math.abs(c.u), beta = c.u > 5 ? Math.atan2(c.v + SPEC.a * c.r, c.u) : 0, L = SPEC.a + SPEC.b, mx = Math.min(.62, Math.atan(L * 9.81 * Math.min(MU[0], MU[1]) / Math.max(av * av, 1)) + .085), want = clamp(s * mx + clamp(beta * .62, -.42, .42), -.62, .62); this.st = damp(this.st, want, s ? lerp(6, 4.2, clamp(av / 35)) : 8, dt);
    const inp = { on: run, brk: brake, hand: hand ? 1 : 0, steer: this.st, ...h }, n = Math.max(1, Math.ceil(dt * 400)), q = dt / n; let dx = 0, dz = 0, sum = [0, 0, 0, 0]; for (let i = 0; i < n; i++) { c.step(q, inp, MU, roll + SPEC.roll, gx, gy); const sn = Math.sin(this.a), cs = Math.cos(this.a); dx += (c.u * sn + c.v * cs) * q; dz += (c.u * cs - c.v * sn) * q; this.a += c.r * q; for (let k = 0; k < 4; k++) sum[k] += c.sl[k]; }
    if (!gas && !clutch && Math.abs(c.u) < .06 && Math.abs(c.v) < .06 && (brake || hand)) { c.u = c.v = c.r = 0; dx = dz = 0; } this.rpm = damp(this.rpm, this.crank > 0 ? 230 : c.rpm, 30, dt); this.temp = Math.min(1, this.temp + dt / 75);
    // tyres sliding over the road, in m/s, per wheel: drives smoke, marks and squeal
    for (let k = 0; k < 4; k++) this.sk[k] = damp(this.sk[k], clamp((sum[k] / n - 1.1) / 6), 14, dt); this.slip = Math.max(...this.sk);
    // move and collide
    const sp = Math.hypot(dx, dz), m = Math.max(1, Math.ceil(sp / .35)), hit = { car: 1 }; let any = false; const sg = Math.sign(c.u || 1); for (let i = 0; i < m; i++) { const nx = this.x + dx / m, nz = this.z + dz / m, fx = Math.sin(this.a), fz = Math.cos(this.a); let ox = 0, oz = 0, tq = 0; for (const [q, r] of [[1.38, .80], [.45, .88], [-.45, .88], [-1.38, .80]]) { const p = { x: nx + ox + fx * q, z: nz + oz + fz * q }, sx = p.x, sz = p.z; if (world.collide(p, r, this.y, hit)) { any = true; const ax = p.x - sx, az = p.z - sz; ox += ax; oz += az; tq += (ax * fz - az * fx) * q; } }
      if (world.blocked(nx + ox + fx * 2.1 * sg, nz + oz + fz * 2.1 * sg)) { c.u *= -.2; c.v *= -.2; c.w.fill(c.u / SPEC.R); ev.push('edge'); break; } this.x = nx + ox; this.z = nz + oz; const t = clamp(tq * .12, -.05, .05); this.a += t; if (any) c.r = clamp(c.r * .9 + t * 6, -3, 3); }
    if (any && hit.x !== undefined) { const fx = Math.sin(this.a), fz = Math.cos(this.a); let vx = c.u * fx + c.v * fz, vz = c.u * fz - c.v * fx; const into = -(vx * hit.x + vz * hit.z); if (into > 0) { if (into > 2.2) { ev.push('crash'); ev.imp = into; } vx += hit.x * into * 1.12; vz += hit.z * into * 1.12; const rub = 1 - clamp(into * .03 + dt * .8, 0, .4); vx *= rub; vz *= rub; c.u = vx * fx + vz * fz; c.v = vx * fz - vz * fx; } }
    this.v = c.u; this.vd = Math.hypot(c.u, c.v) > 1.5 ? wrapA(this.a + Math.atan2(c.v * sg, Math.abs(c.u))) : this.a; for (let k = 0; k < 4; k++) this.wa[k] = (this.wa[k] + c.w[k] * dt) % 62.831853;
    this.pit = damp(this.pit, -clamp(c.ax / 9.81, -1, 1) * .036, 7, dt); this.rol = damp(this.rol, clamp(c.ay / 9.81, -1, 1) * .045, 6, dt); this.settle(1 - Math.exp(-16 * dt)); this.pose(dt);
  }
  settle(k) { const y0 = this.y, s = Math.sin(this.a), c = Math.cos(this.a), h = (f, l) => groundAt(this.x + s * f + c * l, this.z + c * f - s * l, y0); const [A, B, C, D] = [h(1.32, .77), h(1.32, -.77), h(-1.32, .77), h(-1.32, -.77)]; this.y = lerp(this.y, (A + B + C + D) / 4, k); this.gp = lerp(this.gp, Math.atan2((A + B - C - D) / 2, WB), k); this.gr = lerp(this.gr, Math.atan2((A + C - B - D) / 2, 1.54), k); }
  pose(dt) { const c = this.m; c.root.position.set(this.x, this.y, this.z); c.root.rotation.set(-this.gp, this.a, this.gr, 'YXZ'); c.body.rotation.set(this.pit, 0, this.rol); const buzz = this.on ? Math.sin(performance.now() * .09) * .0006 : 0; c.body.position.y = buzz; c.wheels.forEach((w, i) => { w.st.rotation.y = w.front ? this.st : 0; w.sp.rotation.x = this.wa[i]; }); c.steer.rotation.z = -this.st * 5.5; }
  lights(dt, on, night) { const c = this.m, l = this.lamps, k = l.step(dt, this, on); aim(c.spot, l, night); c.rear.emissiveIntensity = l.b.park.L * .42 * night; this.roof.step(dt); this.roof.pose(c.roof, c.wind, c.hole); return k; }
  near(x, z, r = 2.2) { const l = [this.x + Math.cos(this.a) * 1.0, this.z - Math.sin(this.a) * 1.0]; return Math.hypot(l[0] - x, l[1] - z) < r; } // by the driver's door
}
export const SEAT = [.3515, .50, -.03], WHEEL = [.3515, .9087, .4233];

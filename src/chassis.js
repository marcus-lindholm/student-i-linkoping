// The mechanics of the C30 T5: engine, clutch, six-speed gearbox, open front differential and four tyres. No graphics in here, so tools/test-drive.mjs can time it.
// Car frame: u forward, v to the left, r turning left. Wheels: 0 front left, 1 front right, 2 rear left, 3 rear right. SI units
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t, G = 9.81, RPM = 60 / (2 * Math.PI);
export const SPEC = {
  m: 1400, izz: 2150, a: 1.03, b: 1.61, t: 1.55, h: .50, R: .318, // 1.4 tonnes, 61 % of it on the front wheels; 225/40 R18
  gear: [3.39, 1.91, 1.27, .95, .77, .65], rev: 3.30, final: 3.77, eff: .94, // Volvo M66. Sixth and the final drive are published, the others typical for this gearbox
  idle: 800, red: 6500, cut: 6650, ie: .14, clutch: 560, // engine inertia with flywheel, and the most torque the clutch can hold
  cda: .76, roll: .0125, iw: 1.15, mu: 1.10, brake: 5400, bias: .72, hand: 1500,
  down: [.20, .38], // downforce area front and rear, m²: about 110 kg at 200 km/h, most of it from the roof spoiler. Livelier than the real car, which makes only a little
};
// full-throttle torque: 260 hp (191 kW) at 5,500 rpm, 370 Nm from 2,200 to 4,700
const FULL = [[700, 120], [1000, 165], [1500, 245], [1900, 335], [2200, 370], [4700, 370], [5000, 361], [5500, 332], [6000, 296], [6500, 252], [7200, 150]], NA = [[700, 120], [1000, 160], [2000, 195], [4000, 215], [5500, 200], [6500, 165], [7200, 110]];
const at = (T, x) => { if (x <= T[0][0]) return T[0][1]; for (let i = 1; i < T.length; i++) if (x <= T[i][0]) return lerp(T[i - 1][1], T[i][1], (x - T[i - 1][0]) / (T[i][0] - T[i - 1][0])); return T[T.length - 1][1]; };
export const torque = (rpm, boost) => at(NA, rpm) + Math.max(0, at(FULL, rpm) - at(NA, rpm)) * boost; // Nm: what it breathes by itself, plus what the turbo adds
export const ratio = g => g === 0 ? 0 : (g < 0 ? -SPEC.rev : SPEC.gear[g - 1]) * SPEC.final;
const grip = k => k < 1 ? k * (1.5 - .5 * k * k) : lerp(1, .76, 1 - Math.exp(-(k - 1) * .42)); // rubber: grips more and more up to the peak, then lets go
const load = u => 1 + .5 * 1.225 * u * u * (SPEC.down[0] + SPEC.down[1]) / (SPEC.m * G); // how much harder the air presses the car to the road
// The driver's hands. Keys are all or nothing, so they ask for as much lock as the front tyres can use, which is very little at speed, and move more calmly there. The wheel also turns into a slide by itself
export const hands = (st, s, c, mu, dt) => { const av = Math.abs(c.u), fast = clamp((av - 17) / 25), L = SPEC.a + SPEC.b, beta = c.u > 5 ? Math.atan2(c.v + SPEC.a * c.r, c.u) : 0;
  const lock = Math.min(.62, Math.atan(L * 9.81 * mu * load(av) / Math.max(av * av, 1)) + lerp(.085, .07, fast)), want = clamp(s * lock + clamp(beta * lerp(.62, .5, fast), -.42, .42), -.62, .62); return lerp(st, want, 1 - Math.exp(-(s ? lerp(6, 4.2, clamp(av / 35)) : lerp(8, 10, fast)) * dt)); };
export class Chassis {
  constructor() { this.reset(); }
  reset() { Object.assign(this, { u: 0, v: 0, r: 0, w: [0, 0, 0, 0], we: 0, boost: 0, cut: false, locked: false, ax: 0, ay: 0, slip: [0, 0, 0, 0], side: [0, 0, 0, 0], fz: [0, 0, 0, 0], sl: [0, 0, 0, 0], esc: [0, 0, 0, 0], tc: 0, acc: 0 }); }
  get rpm() { return this.we * RPM; }
  // i: thr 0..1, brk 0..1, hand 0..1, steer (radians), clutch 0..1 (1 = pedal up), gear -1..6, on; mu: grip per wheel; roll: extra rolling resistance; gx, gy: gravity along the car's axes
  step(h, i, mu, roll, gx, gy) {
    const S = SPEC, w = this.w, n = ratio(i.gear), L = S.a + S.b, W = S.m * G, au = Math.abs(this.u);
    // engine
    const rpm = this.we * RPM; if (rpm > S.cut) this.cut = true; else if (rpm < S.cut - 220) this.cut = false; const fire = i.on && !this.cut, thr = fire ? i.thr : 0;
    const tgt = thr * clamp((rpm - 1100) / 1000); this.boost += (tgt - this.boost) * (1 - Math.exp(-(tgt > this.boost ? 3.4 : 5) * h)); const idle = fire ? clamp((S.idle + 60 - rpm) * .5, 0, 130) : 0;
    const te = Math.max(thr * torque(rpm, this.boost), idle) - (14 + .0072 * rpm + (1 - thr) * .0042 * rpm) * clamp(rpm / 300) * (1 - thr * .85);
    // weight on each wheel: it moves back when accelerating (which is why the front wheels spin) and out in corners
    const lx = S.m * this.ax * S.h / L / 2, ly = S.m * this.ay * S.h / S.t, press = .5 * 1.225 * this.u * this.u / 2, f0 = W * S.b / L / 2 + press * S.down[0], r0 = W * S.a / L / 2 + press * S.down[1], fz = this.fz; fz[0] = Math.max(60, f0 - lx - ly * .58); fz[1] = Math.max(60, f0 - lx + ly * .58); fz[2] = Math.max(60, r0 + lx - ly * .42); fz[3] = Math.max(60, r0 + lx + ly * .42);
    // stability control (Volvo calls it DSTC): above town speed it compares how fast the car turns with what the steering asks for, and brakes one wheel to bring it back. The handbrake switches it off
    const esc = this.esc; { const on = i.hand || this.u < 15 ? 0 : clamp((this.u - 15) / 12), lim = .95 * G * load(this.u) * Math.min(mu[0], mu[1], mu[2], mu[3]) / Math.max(this.u, 5), ask = clamp(this.u * i.steer / (L + .0022 * this.u * this.u), -lim, lim), slide = Math.atan2(this.v - S.b * this.r, Math.max(this.u, 5)), over = this.r - ask + clamp(Math.abs(slide) - .07, 0, .4) * -Math.sign(slide) * 2.5, e = Math.sign(over) * Math.max(0, Math.abs(over) - .05), f = clamp(Math.abs(e) * 5) * on, right = e > 0; /* turning left too much: brake the right-hand side */ for (let q = 0; q < 4; q++) { const t = (q & 1) === (right ? 1 : 0) ? f * (q < 2 ? 1 : .35) : 0; esc[q] += (t - esc[q]) * (1 - Math.exp(-30 * h)); } }
    // tyres
    const cs = Math.cos(i.steer), sn = Math.sin(i.steer), Fx = [], Fy = [], Kx = [], ab = []; for (let q = 0; q < 4; q++) {
      const f = q < 2, px = f ? S.a : -S.b, py = q & 1 ? -S.t / 2 : S.t / 2, vx = this.u - this.r * py, vy = this.v + this.r * px, vl = f ? cs * vx + sn * vy : vx, vt = f ? -sn * vx + cs * vy : vy, wr = w[q] * S.R, sp = f ? .105 : .10, ap = f ? .145 : .125;
      const den = Math.max(Math.abs(vl), Math.abs(wr) * .6, 2.2), kx = (wr - vl) / den / sp, ky = -vt / Math.max(Math.abs(vl), Math.abs(wr) * .3, 2.6) / ap, k = Math.hypot(kx, ky), top = mu[q] * fz[q] * (1.06 - .06 * fz[q] / (W / 4)), F = k > 1e-6 ? top * grip(k) / k : top * 1.5;
      this.sl[q] = k > 1 ? Math.hypot(wr - vl, vt) : 0; Fx[q] = F * kx; Fy[q] = F * ky; const d = k > 1 ? F * .35 : F; Kx[q] = d / den / sp; ab[q] = top; this.slip[q] = kx * sp; this.side[q] = ky * ap; }
    // drivetrain. With the clutch gripping, engine and front wheels are one; otherwise the plates only pass on friction
    const cap = S.clutch * i.clutch, IW = S.iw, R = S.R, eq = n ? Math.sign(n) : 1, avg = (w[0] + w[1]) / 2; let Tin = 0, J = 0; const gap = this.we - avg * n; if (!n || cap < 1) this.locked = false; else if (this.locked) { if (Math.abs(this.tc) > cap) this.locked = false; } else if (Math.abs(gap) < 1.2) this.locked = true;
    if (n) { if (this.locked) { Tin = te * n * (te * eq > 0 ? S.eff : 1); J = S.ie * n * n; } else Tin = clamp(gap * 40, -cap, cap) * n * S.eff; }
    // the differential is open: both front wheels get the same torque, so the one with less grip spins up first
    const old = [w[0], w[1], w[2], w[3]], drag = (w[0] - w[1]) * 9, A0 = IW + h * R * R * Kx[0], A1 = IW + h * R * R * Kx[1], s0 = R * Fx[0] + drag, s1 = R * Fx[1] - drag, iv = 1 / A0 + 1 / A1, De = (h * (Tin / 2 * iv - s0 / A0 - s1 / A1)) / (1 + J / 4 * iv), Td = Tin / 2 - J * De / (4 * h);
    const dw = [h * (Td - s0) / A0, h * (Td - s1) / A1, -h * R * Fx[2] / (IW + h * R * R * Kx[2]), -h * R * Fx[3] / (IW + h * R * R * Kx[3])];
    for (let q = 0; q < 4; q++) { const f = q < 2, A = IW + h * R * R * Kx[q]; let nw = w[q] + dw[q], T = i.brk * S.brake * (f ? S.bias : 1 - S.bias) / 2; if (esc[q] > .01) T = Math.max(T, esc[q] * R * ab[q] * .8); T = Math.min(T, R * ab[q] * (au > 1.5 ? .985 : 2)); if (au > 2.5 && nw * R * Math.sign(this.u) < au * .87) T *= .55; /* anti-lock */ if (!f && i.hand) T += S.hand * i.hand; T += roll * fz[q] * R; const m = h * T / A; nw = Math.abs(nw) <= m ? 0 : nw - Math.sign(nw) * m; Fx[q] = clamp(Fx[q] + Kx[q] * R * (nw - old[q]), -ab[q], ab[q]); w[q] = nw; }
    if (n && this.locked) { const ne = (w[0] + w[1]) / 2 * n; this.tc = te - S.ie * (ne - this.we) / h; this.we = Math.max(0, ne); if (this.we < 40 && i.on) { this.locked = false; } } else { const tk = n ? clamp(gap * 40, -cap, cap) : 0; this.tc = tk; const g0 = gap; this.we = Math.max(0, this.we + h * (te - tk) / S.ie); if (n && cap > 1 && g0 * (this.we - (w[0] + w[1]) / 2 * n) < 0) { this.we = Math.max(0, (w[0] + w[1]) / 2 * n); this.locked = true; this.tc = 0; } }
    // the car
    const f01 = Fx[0] + Fx[1], y01 = Fy[0] + Fy[1], X = cs * f01 - sn * y01 + Fx[2] + Fx[3], Y = sn * f01 + cs * y01 + Fy[2] + Fy[3], Z = S.a * (sn * f01 + cs * y01) - S.b * (Fy[2] + Fy[3]) + S.t / 2 * ((cs * Fx[1] - sn * Fy[1]) - (cs * Fx[0] - sn * Fy[0]) + Fx[3] - Fx[2]);
    const air = .5 * 1.225 * S.cda * this.u * Math.abs(this.u), a = (X - air) / S.m, b = Y / S.m; this.acc = a; this.u += h * (a + gx + this.v * this.r); this.v += h * (b + gy - this.u * this.r); this.r += h * Z / S.izz; const k = 1 - Math.exp(-9 * h); this.ax += (a - this.ax) * k; this.ay += (b - this.ay) * k;
  }
}
// The driver's feet and gear hand: slips the clutch to get away, lifts and matches revs on a shift. `pedal` is the player's own clutch key
export class Gearbox {
  constructor() { this.reset(); }
  reset() { Object.assign(this, { gear: 1, from: 1, t: 0, eng: 0, dump: 0, held: false, go: false }); }
  // returns '' when done, or why the lever will not go in
  shift(to, c) { if (to === this.gear || to < -1 || to > 6) return 'none'; if (to < 0 && c.u > 1.2) return 'moving'; if (to > 0 && c.u < -1.2) return 'moving'; if (to > 0 && Math.abs(c.u) / SPEC.R * Math.abs(ratio(to)) * RPM > SPEC.cut + 250) return 'fast'; this.from = this.gear; this.gear = to; this.t = .24; this.dump = 0; return ''; }
  // gives the throttle and clutch the mechanics should see
  feet(dt, thr, pedal, c, flat) {
    if (this.t > 0) { this.t = Math.max(0, this.t - dt); this.eng = 0; const n = Math.abs(ratio(this.gear)), want = Math.abs(c.u) / SPEC.R * n * RPM, down = n > Math.abs(ratio(this.from)) && this.from; return { gear: this.t > .10 ? 0 : this.gear, clutch: 0, thr: down && want > c.rpm + 60 ? .7 : 0 }; } // clutch in, lever across, a blip on the way down
    if (!this.gear) { this.eng = 0; this.held = pedal; return { gear: 0, clutch: pedal ? 0 : 1, thr }; }
    if (pedal) { this.held = true; this.eng = 0; return { gear: this.gear, clutch: 0, thr }; }
    if (this.held) { this.held = false; this.dump = thr > .4 && c.rpm > 2800 ? .5 : 0; } if (this.dump > 0) { this.dump -= dt; this.eng = 1; return { gear: this.gear, clutch: 1, thr }; } // side-stepped the clutch
    const input = Math.abs((c.w[0] + c.w[1]) / 2 * ratio(this.gear)) * RPM, near = Math.abs(c.rpm - input); if (c.locked || !thr) this.go = false; if (c.locked) this.eng = input < 950 && thr < .05 ? 0 : 1; else if (near < 150 && input > 1000 || input > 1500 && !this.go) this.eng = Math.min(1, this.eng + dt * 11); else if (thr < .03) this.eng = input > 1150 ? Math.min(1, this.eng + dt * 5) : 0;
    else { this.go = true; const aim = 1250 + thr * thr * 2000, hold = torque(c.rpm, c.boost) * thr, feel = (c.fz[0] + c.fz[1]) * SPEC.R / Math.abs(ratio(this.gear)); // away from standstill: hold the revs and let the clutch slip, no harder than the tyres take
      this.eng += (clamp(Math.min(hold + (c.rpm - aim) * .28, flat ? 1e9 : feel * 1.12) / SPEC.clutch, 0, 1) - this.eng) * (1 - Math.exp(-14 * dt)); if (!flat) thr *= clamp(1 - (c.rpm - aim) * .0016, .15, 1); }
    return { gear: this.gear, clutch: this.eng, thr };
  }
}

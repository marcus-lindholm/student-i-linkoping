import { groundAt } from './terrain.js'; import { VENUES } from './venue.js'; import { Outdoor } from './player.js';
// The secret cheat menu, two pages so that every line has a number key. Opened from Game.secret()
const next = (list, v) => list[(list.indexOf(v) + 1) % list.length], on = v => v ? 'on' : 'off', SIZE = { 1: 'normal', 4: 'giant', .3: 'tiny' };
const PAGES = [
  g => { const p = g.p; return [
    { t: 'Money', r: '+1 000 000 kr', f: () => { g.money += 1e6; g.audio.fx('coin'); } },
    { t: 'Sober up', r: g.units + ' units', off: !g.units, f: () => { g.units = 0; } },
    { t: 'Get wasted', r: '7 units', off: g.units >= 7, f: () => { g.units = 7; } },
    { t: 'Guards always let you in', r: on(g.vip), f: () => { g.vip = !g.vip; } },
    { t: 'All patches', r: `${g.patches.size} of ${VENUES.length}`, off: g.patches.size === VENUES.length, f: () => { for (const v of VENUES) g.patches.add(v.id); g.rebuild(); g.audio.fx('patch'); } },
    { t: 'Size', r: SIZE[p.size], f: () => { p.size = next([1, 4, .3], p.size); } },
  ]; },
  g => { const p = g.p; return [
    { t: 'Turbo', r: p.turbo > 1 ? '×' + p.turbo : 'off', f: () => { p.turbo = next([1, 2, 4, 8], p.turbo); } },
    { t: 'Fly, hold Space', r: on(p.fly), f: () => { p.fly = !p.fly; } },
    { t: 'Walk through walls outdoors', r: on(Outdoor.ghost), f: () => { Outdoor.ghost = !Outdoor.ghost; } },
    { t: 'Bring the Volvo', r: g.inside || p.mode !== 'foot' ? 'only on foot, outdoors' : '', off: !!g.inside || p.mode !== 'foot', f: () => { g.ui.close(); g.ui.toast(bringCar(p) ? 'The Volvo is next to you.' : 'There is no room for the Volvo here.'); } },
    { t: 'Skip 3 hours', f: () => { g.hour = (g.hour + 3) % 24; } },
    { t: 'Bad weather', r: on(g.rainT), f: () => { g.rainT = g.rainT ? 0 : 1; } },
  ]; },
];
export function cheatMenu(g, page = 0) {
  const show = n => cheatMenu(g, n), rows = PAGES[page](g).map(o => ({ ...o, f: () => { g.audio.fx('ui'); o.f(); if (g.ui.dlg) show(page); } }));
  g.ui.dialog('Cheats', page ? 'Moving around and the city.' : 'You and your night.', [...rows, { t: page ? 'Back' : 'More', f: () => show(1 - page) }, { t: 'Close', f: () => g.ui.close() }]);
}
// parks the car with the driver's door towards the player, on whichever side has room
function bringCar(p) {
  const c = p.car, s = Math.sin(p.a), k = Math.cos(p.a); c.park(false); // its own parked body must not count as an obstacle
  for (const [d, a] of [[-1, p.a], [1, p.a + Math.PI]]) {
    const x = p.x + k * 2 * d, z = p.z - s * 2 * d, y = groundAt(x, z);
    if (Math.abs(y - p.y) < 1.5 && ![1.38, 0, -1.38].some(o => { const q = { x: x + s * o, z: z + k * o }; return Outdoor.blocked(q.x, q.z) || Outdoor.collide(q, .9, y); })) { c.place(x, z, a); return true; }
  }
  c.park(true); return false;
}

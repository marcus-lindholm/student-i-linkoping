// Fuskmeny för Student i Linköping. Startas bara med #dev i adressen.
export function startFusk() {
  const D = window.__g;
  if (!D || window.fusk) return;
  const { game: G, p: P, keys: K, Outdoor: W, VENUES: V, crowd: C } = D;
  const S = { turbo: 1, fly: false, ghost: false, giant: 1 };
  const say = t => G.ui.toast(t);

  // Turbo: kör rörelsen flera gånger per bildruta. Gäller till fots, på cykel och i bil.
  for (const m of ['foot', 'ride', 'drive']) {
    const org = P[m];
    P[m] = function (...a) {
      if (m === 'foot' && S.fly && P.on && K.Space) { P.vy = 9; P.air = true; }
      for (let i = 0; i < S.turbo; i++) org.apply(this, a);
      if (m !== 'drive') P.h.root.scale.setScalar(S.giant);
    };
  }
  const collide = W.collide, clip = W.camClip, door = G.doorCheck;

  const F = window.fusk = {
    pengar: (n = 1e6) => { G.money += n; say(`+${n} kr`); },
    turbo: (n = S.turbo >= 8 ? 1 : S.turbo * 2) => { S.turbo = n; say(`Turbo x${n}`); },
    flyg: () => { S.fly = !S.fly; say(S.fly ? 'Flyg på: håll Space' : 'Flyg av'); },
    spoke: () => { S.ghost = !S.ghost; W.collide = S.ghost ? () => false : collide; W.camClip = S.ghost ? () => 1 : clip; say(S.ghost ? 'Gå genom väggar: på' : 'Gå genom väggar: av'); },
    storlek: (n = S.giant === 1 ? 4 : S.giant === 4 ? .3 : 1) => { S.giant = n; say(`Storlek x${n}`); },
    vakt: () => { const on = G.doorCheck === door; G.doorCheck = on ? () => true : door; say(on ? 'Vakterna släpper alltid in dig' : 'Vakterna är vanliga igen'); },
    nykter: () => { G.units = 0; say('Nykter'); },
    full: () => { G.units = 7; say('Skål!'); },
    bil: () => { if (G.inside || P.mode !== 'foot') return say('Du måste stå ute till fots.'); P.car.place(P.x - Math.cos(P.a) * 2, P.z + Math.sin(P.a) * 2, P.a); say('Volvon är här. Tryck F.'); },
    tid: (h = (G.hour + 3) % 24) => { G.hour = h; say(`Klockan är ungefär ${Math.floor(h)}`); },
    regn: () => { G.rainT = G.rainT ? 0 : 1; say(G.rainT ? 'Regn' : 'Sol'); },
    marken: () => { V.forEach(v => G.earn(v)); },
    krog: i => { if (!G.inside && P.mode === 'foot') G.enter(V[i]); else say('Du måste stå ute till fots.'); },
    trafik: (n = 5) => { C.A.forEach(a => a.sp *= n); say(`Alla andra går x${n}`); },
    vaktstorlek: (n = 3) => { G.gd.forEach(g => g.h.root.scale.setScalar(n)); say(`Vakter x${n}`); },
  };
  const keys = { KeyP: 'pengar', KeyT: 'turbo', KeyJ: 'flyg', KeyX: 'spoke', KeyZ: 'storlek', KeyV: 'bil', KeyH: 'nykter', KeyU: 'full', KeyO: 'vakt', KeyK: 'tid', KeyI: 'regn', KeyY: 'marken' };
  addEventListener('keydown', e => {
    if (e.repeat || e.metaKey || e.ctrlKey || !G.playing || G.ui.mopen || G.ui.map || G.ui.dlg) return;
    const f = keys[e.code]; if (f) F[f]();
  });
  console.log('Fusk på! P pengar, T turbo, J flyg, X genom väggar, Z storlek, V bil, H nykter, U full, O vakter, K tid, I regn, Y märken');
}

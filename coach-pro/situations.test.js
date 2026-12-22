// node situations.test.js : fixed tactics against the counter-attack and the press after losing the ball.
const S = require('./sim.js'), C = require('./counter.js');
const dt = 1 / 60;
const rng = s => () => (s = (s * 16807) % 2147483647) / 2147483647;
const to = (g, n) => S.pass(g, g.us.find(p => p.n === n));
const best = g => S.rate(S.freeze(g, g.holder));
const up = g => { g.carry = { x: g.holder.x + (30 - g.holder.x) * 0.3, y: 66 }; };
const near = g => Math.min(...g.opp.map(o => S.dist(o, g.holder)));
const wing = g => (g.side < 0 ? 7 : 11);      // the winger away from the ball
const breaks = {
  idle: () => {},
  carry: up,
  early: (g, m) => { if (!m.sent) { m.sent = true; to(g, 9); } else up(g); },
  random: (g, m) => { if (m.held > 0.3) to(g, g.us[Math.floor(g.rnd() * 5)].n); },
  far: (g, m) => { if (!m.sent && m.held > 0.3) { m.sent = true; to(g, wing(g)); } else up(g); },
  reader: (g, m) => { up(g); const o = best(g).find(o => o.open && o.gain > -2); if (o && (near(g) < 6 || g.opp.filter(q => q.y > g.holder.y && q.r !== 'GK' && Math.abs(q.x - g.holder.x) < 6 && q.y - g.holder.y < 9).length)) { g.carry = null; to(g, o.n); } },
  planner: (g, m) => {                        // tries each option ahead: shows a defence is beatable
    if (g.queued || m.held < 0.2) return;
    const h = g.holder, moves = [...g.us.filter(p => p !== h).map(p => ({ n: p.n })), ...[-12, 0, 12].map(dx => ({ carry: { x: h.x + dx, y: h.y + 14 } }))];
    let top = -1e9, pick;
    for (const mv of moves) {
      const c = clone(g); act(c, mv);
      for (let k = 0; k < 60 && c.phase === 'play'; k++) S.step(c, 1 / 30);
      const e = S.eyes(c), s = c.phase === 'won' ? 200 : c.phase === 'lost' ? -100 : e.y + 2 * Math.min(8, ...c.opp.map(o => S.dist(o, e)));
      if (s > top) { top = s; pick = mv; }
    }
    act(g, pick);
  },
};
const act = (g, mv) => { g.carry = mv.carry || null; if (mv.n) to(g, mv.n); };
function clone(g) {
  const c = { ...g, us: g.us.map(p => ({ ...p })), opp: g.opp.map(o => ({ ...o })), ball: { ...g.ball }, events: [], rnd: () => 0.5 };
  for (const k of ['holder', 'passer', 'target', 'queued']) c[k] = g[k] && g[k].n !== undefined ? c.us.find(p => p.n === g[k].n) : g[k];
  return c;
}
function playBreak(bot, mode, seed) {
  const g = S.createBreak(mode, rng(seed), 'u16'), m = { held: 0 };
  let i = 0, who;
  while (g.phase === 'play') {
    if (g.holder !== who) { who = g.holder; m.held = 0; g.carry = null; }
    if (g.holder) { m.held += dt; if (i++ % (bot === 'planner' ? 18 : 6) === 0) breaks[bot](g, m); }
    S.step(g, dt);
  }
  return g;
}
const behind = (h, o, d) => { const k = d / S.dist(h, o); return { x: h.x + (o.x - h.x) * k, y: h.y + (o.y - h.y) * k }; };
const counters = {
  idle: () => null,
  chase: g => g.holder,                       // straight at the ball
  mark: g => g.free,                          // leave the ball, stand with the free man
  drop: g => ({ x: 30, y: 25 }),
  shadow: g => {                              // curve round him into the lane, then close down along it
    const h = g.holder, ang = p => Math.atan2(p.y - h.y, p.x - h.x), now = ang(g.me), d = Math.atan2(Math.sin(ang(g.free) - now), Math.cos(ang(g.free) - now));
    if (Math.abs(d) < 0.12) g.shut = true;
    if (g.shut) return behind(h, g.free, 1);
    const a = now + Math.max(-0.7, Math.min(0.7, d)); return { x: h.x + Math.cos(a) * 4.6, y: h.y + Math.sin(a) * 4.6 };
  },
  late: g => (g.t < 0.6 ? null : counters.shadow(g)),   // the same idea with a human reaction time
};
function playCounter(bot, mode, seed) {
  const g = C.create(mode, rng(seed), 'u16');
  while (g.phase === 'play') { if (g.holder) g.go = counters[bot](g); C.step(g, dt); }
  return g;
}
function table(name, bots, modes, play) {
  const out = {};
  for (const b in bots) { out[b] = {}; for (const m of modes) {
    const N = b === 'planner' ? 40 : 120, r = Array.from({ length: N }, (_, i) => play(b, m, i * 97 + 8)), why = {};
    r.forEach(g => why[g.why] = (why[g.why] || 0) + 1);
    out[b][m] = Math.round(100 * r.filter(g => g.phase === 'won').length / N);
    if (process.argv[2]) console.log(name, b, m, JSON.stringify(why), 'seconds', (r.reduce((s, g) => s + g.t, 0) / N).toFixed(1));
  } }
  console.log(name); console.table(out); return out;
}
const B = table('counter-attack', breaks, S.BREAK_MODES, playBreak), D = table('press after loss', counters, C.MODES, playCounter);
const all = (t, b, f) => Object.values(t[b]).every(f), avg = (t, b) => Object.values(t[b]).reduce((a, c) => a + c) / 3;
const checks = {
  'break: standing still never wins': avg(B, 'idle') === 0,
  'break: no single fixed tactic beats all three': ['carry', 'early', 'far'].every(b => !all(B, b, v => v >= 50)),
  'break: the far winger is the answer to a shifted defence': B.far.shift > B.far.step + 20,
  'break: reading beats random by 25+': avg(B, 'reader') > avg(B, 'random') + 25,
  'break: every defence can be beaten': all(B, 'planner', v => v >= 40),
  'press: standing off loses': avg(D, 'idle') < 10 && avg(D, 'drop') < 10,
  'press: running straight at the ball mostly loses': avg(D, 'chase') < 40,
  'press: only marking the free man mostly loses': avg(D, 'mark') < 40,
  'press: closing the lane while pressing works': all(D, 'shadow', v => v >= 55),
  'press: it still works with 0.6 s of thinking': all(D, 'late', v => v >= 50),
};
let bad = 0;
for (const [k, v] of Object.entries(checks)) { console.log(v ? 'ok  ' : 'FAIL', k); if (!v) bad++; }
process.exit(bad ? 1 : 0);

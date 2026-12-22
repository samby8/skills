// node sim.test.js : plays each press with fixed tactics and checks that reading the press pays.
const S = require('./sim.js');
const os = require('os');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const dt = 1 / 60;
function rng(s) { return () => (s = (s * 16807) % 2147483647) / 2147483647; }
const known = g => g.opp.filter(o => o.seen).map(o => ({ x: o.seen.x, y: o.seen.y }));
const options = (g, opp) => S.rate({ ...S.freeze(g, g.holder), opp });
const to = (g, n) => S.pass(g, g.us.find(p => p.n === n));
const bots = {
  idle: () => {},
  random: (g, m) => { if (m.held > 0.4) { const o = g.us.filter(p => p !== g.holder); to(g, o[Math.floor(g.rnd() * o.length)].n); } },
  longball: (g, m) => { if (m.held > 0.2) to(g, 9); },
  carry: g => { g.carry = { x: g.holder.x, y: 60 }; },
  safe: (g, m) => { if (m.held > 0.4) { const o = options(g, g.opp).filter(o => o.n !== 9); o.sort((a, b) => b.space - a.space); to(g, o[0].n); } },
  // Same follow-up play, but the first move out of the back is fixed.
  wide: (g, m) => first(g, m, h => (h.x < 30 ? 3 : 2)),
  inside: (g, m) => first(g, m, () => 6),
  blind: (g, m) => read(g, m, known(g)),      // plays on what was seen, never turns the head
  scanner: (g, m) => read(g, m, known(g)),    // same decision, checks both shoulders in flight
  planner: (g, m) => {                         // tries each option a few seconds ahead: shows a press is beatable
    if (g.queued || m.held < 0.2 || (m.wait = (m.wait || 0) - 1) > 0) return;
    m.wait = 3;
    const h = g.holder, moves = g.us.filter(p => p !== h).map(p => ({ n: p.n }));
    for (const dx of [-12, 0, 12]) moves.push({ carry: { x: h.x + dx, y: h.y + 14 } });
    moves.push({});
    let best = -1e9, pick = null;
    for (const mv of moves) {
      const c = clone(g); act(c, mv);
      for (let i = 0; i < 80 && c.phase === 'play'; i++) S.step(c, 1 / 30);
      const e = S.eyes(c), space = Math.min(...c.opp.map(o => S.dist(o, e)));
      const s = c.phase === 'won' ? 200 : c.phase === 'lost' ? -100 : e.y + Math.min(space, 8) * 2 + (c.holder ? 5 : 0);
      if (s > best) { best = s; pick = mv; }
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
function first(g, m, pick) {
  if (g.receptions > 1) return read(g, m, g.opp);
  if (m.held > 0.3) to(g, pick(g.holder));
}
function read(g, m, opp) {
  if (m.held < 0.35 || g.queued) return;
  const h = g.holder, near = Math.min(...g.opp.map(o => S.dist(o, h)));
  const ahead = opp.filter(o => o.y > h.y - 1 && Math.abs(o.x - h.x) < 7 && o.y - h.y < 11).length;
  const best = options(g, opp)[0];
  if (!ahead && near > 3) { g.carry = { x: h.x, y: 62 }; return; }
  g.carry = null;
  if (best && best.open && (best.gain > 0 || near < 6)) to(g, best.n);
  else if (near < 4) to(g, options(g, opp).sort((a, b) => b.margin - a.margin)[0].n);
}
function play(name, mode, seed) {
  const g = S.create(mode, rng(seed + 7)), m = { held: 0, who: null };
  let tick = 0;
  while (g.phase === 'play') {
    if (g.holder !== m.who) { m.who = g.holder; m.held = 0; g.carry = null; }
    if (g.holder) { m.held += dt; g.look = null; if (tick++ % 6 === 0) bots[name](g, m); }
    else if (name === 'scanner') { const e = S.eyes(g), a = Math.atan2(g.ball.y - e.y, g.ball.x - e.x) + (g.sinceKick % 0.7 < 0.35 ? 1.7 : -1.7); g.look = { x: e.x + Math.cos(a) * 9, y: e.y + Math.sin(a) * 9 }; }
    const passes = g.passes, got = g.receptions;
    S.step(g, dt);
    if (g.passes > passes) m.open = S.rate(g.last).find(o => o.n === g.last.to)?.open;
    if (m.open && (g.receptions > got || g.phase !== 'play')) { (g.open ||= []).push(g.receptions > got); m.open = false; }
    if (g.receptions === 2 && g.entry === undefined) g.entry = Math.min(...g.opp.map(o => S.dist(o, S.eyes(g))));
  }
  return g;
}
function run([b, mode]) {
  const N = b === 'planner' ? 24 : 120, r = Array.from({ length: N }, (_, i) => play(b, mode, i * 97 + 1)), why = {}, mean = f => r.reduce((s, g) => s + f(g), 0) / N;
  r.forEach(g => why[g.why] = (why[g.why] || 0) + 1);
  return { win: Math.round(100 * mean(g => g.phase === 'won')), entry: Math.round(100 * mean(g => g.entry > 4)),
    open: r.flatMap(g => g.open || []),
    log: `${b} ${mode} ${JSON.stringify(why)} passes ${mean(g => g.passes).toFixed(1)} seconds ${mean(g => g.t).toFixed(1)}` };
}
if (!isMainThread) { parentPort.postMessage(run(workerData)); return; }
(async () => {                              // one worker per tactic and press, at most one per core
const cells = Object.keys(bots).flatMap(b => S.MODES.map(m => [b, m])), queue = [...cells].reverse(), res = {}, out = {}, entry = {};
await Promise.all(Array.from({ length: Math.min(os.cpus().length, 8) }, async () => {
  for (let c; (c = queue.shift());) res[c] = await new Promise((ok, no) => new Worker(__filename, { workerData: c }).on('message', ok).on('error', no));
}));
for (const c of cells) { const [b, m] = c; (out[b] ||= {})[m] = res[c].win; (entry[b] ||= {})[m] = res[c].entry; if (process.argv[2]) console.log(res[c].log); }
console.table(out);
const kept = m => { const a = cells.filter(c => c[1] === m).flatMap(c => res[c].open); return Math.round(100 * a.filter(Boolean).length / a.length); };
const calibrated = Object.fromEntries(S.MODES.map(m => [m, kept(m)]));
console.log('passes the review would call open that arrived, %:', JSON.stringify(calibrated));
console.log('first entry received with 4 m of space, %:', JSON.stringify({ wide: entry.wide, inside: entry.inside }));
const avg = b => S.MODES.reduce((s, m) => s + out[b][m], 0) / 3;
const checks = {
  'standing still never wins': avg('idle') === 0,
  'long ball is not a shortcut': avg('longball') < 25,
  'running straight is not a shortcut': avg('carry') < 25,
  'reading beats random by 25+': avg('scanner') > avg('random') + 25,
  'going wide works against the narrow press': entry.wide.narrow > entry.wide.wide + 20,
  'going inside works against the wide press': entry.inside.wide > entry.inside.narrow + 20,
  'every press can be beaten': S.MODES.every(m => out.planner[m] >= 50),
  'an open pass really arrives': S.MODES.every(m => calibrated[m] >= 85),
};
let bad = 0;
for (const [k, v] of Object.entries(checks)) { console.log(v ? 'ok  ' : 'FAIL', k); if (!v) bad++; }
process.exit(bad ? 1 : 0);
})();

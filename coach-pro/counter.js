// Pressing after losing the ball. The user moves one defender; the opponent plays towards smaller y.
(function (root) {
  const S = typeof module !== 'undefined' ? require('./sim.js') : root.CoachSim;
  const { dist, clamp, move, timeAt, kickSpeed } = S;
  const MODES = ['near', 'middle', 'far'], LIMIT = 7, GOAL = 24, RUN = 6;

  function create(mode, rnd = Math.random, level = 'u16') {
    const s = rnd() < 0.5 ? -1 : 1, j = () => (rnd() - 0.5) * 3, X = x => 30 + s * x;
    const P = (n, x, y) => ({ n, x: X(x) + j(), y: y + j(), vx: 0, vy: 0, tx: 0, ty: 0, face: 0 });
    // o: ball winner. Three outlets forward, one safe pass back.
    const opp = [P('o', 8, 46), P('near', 21, 31), P('middle', 3, 28), P('far', -17, 33), P('back', 2, 60)];
    const free = opp.find(o => o.n === mode), us = [rnd() < 0.5 ? P(8, -3, 43) : P(8, 18, 45)];
    const shirts = s > 0 ? { near: 2, middle: 6, far: 3 } : { near: 3, middle: 6, far: 2 };
    for (const m of MODES) {                  // team-mates mark two outlets, the third is yours to close
      const o = opp.find(q => q.n === m), p = P(shirts[m], 0, 0);
      if (o === free) { p.x = o.x + (30 - o.x) * 0.4; p.y = o.y - 13; p.spare = true; } else { p.x = o.x + (opp[0].x - o.x) * 0.12; p.y = o.y + (opp[0].y - o.y) * 0.12; p.man = m; }
      us.push(p);
    }
    for (const p of [...opp, ...us]) { p.tx = p.x; p.ty = p.y; }
    const g = { sit: 'counter', mode, rnd, level: S.LEVELS[level], opp, us, me: us[0], holder: opp[0], target: null, free, t: 0, phase: 'play', why: '',
      think: { u12: 3.4, u16: 3, pro: 2.6 }[level], held: 0, pressure: 0, ball: { x: opp[0].x, y: opp[0].y, vx: 0, vy: 0 }, last: null, events: [], go: null, passes: 0, receptions: 0, scans: 0 };
    return g;
  }
  // Better opponents need less spare time to thread the same pass.
  const need = g => ({ 4.3: 0.3, 4.8: 0.15, 5.3: 0.05 })[g.level.speed];
  const lane = (g, o) => S.laneMargin(g, g.holder, o, g.us, { speed: 5, react: 0.12 });
  const end = (g, phase, why) => { if (g.phase === 'play') { g.phase = phase; g.why = why; g.events.push(phase); } };
  const copy = p => ({ n: p.n, x: p.x, y: p.y });

  function kick(g, o) {
    const h = g.holder, d = dist(h, o), v = kickSpeed(d);
    g.last = { from: copy(h), to: copy(o), us: g.us.map(copy), opp: g.opp.map(copy), me: copy(g.me) };
    Object.assign(g.ball, { x: h.x, y: h.y, vx: (o.x - h.x) / d * v, vy: (o.y - h.y) / d * v });
    g.holder = null; g.target = o; g.events.push('kick');
  }

  function step(g, dt) {
    if (g.phase !== 'play') return;
    g.t += dt;
    const { me, ball: b } = g, h = g.holder;
    if (g.go) { me.tx = g.go.x; me.ty = g.go.y; } else { me.tx = me.x; me.ty = me.y; }
    move(me, RUN, dt, 16);
    me.face = Math.atan2(b.y - me.y, b.x - me.x);
    for (const p of g.us) if (p !== me) {
      if (p.man) { const o = g.opp.find(q => q.n === p.man); p.tx = o.x + (b.x - o.x) * 0.12; p.ty = o.y + (b.y - o.y) * 0.12; }
      else { p.tx = 30 + (b.x - 30) * 0.4; p.ty = Math.min(18, b.y - 14); }
      move(p, 5, dt, 12);
    }
    for (const o of g.opp) if (o !== h && o !== g.target) { o.tx = clamp(o.x + Math.sin(g.t * 1.3 + o.x) * 0.5, 2, 58); o.ty = o.n === 'back' ? Math.max(o.y, b.y + 10) : Math.max(20, Math.min(o.y, b.y - 9)); move(o, 3, dt, 6); }

    if (h) {
      const gap = dist(me, h), near = Math.min(...g.us.map(p => dist(p, h)));
      g.held += dt;
      // Unpressed he runs at goal. Pressed he shields the ball and looks for a way out.
      if (gap > 7 && g.t > 1.2) { h.tx = h.x + (30 - h.x) * 0.1; h.ty = h.y - 6; } else { h.tx = h.x + (h.x - me.x) / gap * 1.2; h.ty = h.y + (h.y - me.y) / gap * 0.8; }
      move(h, gap > 7 && g.t > 1.2 ? 4.2 : 1.6, dt, 9);
      b.x = h.x + (h.x - me.x) / (gap || 1) * 0.7; b.y = h.y + (h.y - me.y) / (gap || 1) * 0.7;
      g.pressure = near < 1.5 ? g.pressure + dt : Math.max(0, g.pressure - dt);
      if (g.pressure > 0.7) return end(g, 'won', 'regain');
      if (h.y < GOAL + 8) return end(g, 'lost', 'run');
      if (gap < 3.2 && g.held > 0.8) g.think = Math.min(g.think, 0.12);   // being pressed is what makes him release it
      g.think -= dt;
      if (g.think <= 0) {
        g.think = 0.18;
        const best = MODES.map(m => g.opp.find(o => o.n === m)).map(o => ({ o, m: lane(g, o) })).sort((a, c) => c.m - a.m)[0];
        if (best.m > need(g)) kick(g, best.o);
        else if (gap < 3 && g.held > 1.6) kick(g, g.opp.find(o => o.n === 'back'));
      }
    } else {
      const v = Math.hypot(b.vx, b.vy), k = Math.max(0, v - 4 * dt) / (v || 1);
      b.vx *= k; b.vy *= k; b.x += b.vx * dt; b.y += b.vy * dt;
      if (g.us.some(p => dist(p, b) < 0.95)) return end(g, 'won', 'cut');
      if (dist(g.target, b) < 1.2) return g.target.n === 'back' ? end(g, 'won', 'back') : end(g, 'lost', 'through');
      if (v < 0.5) return end(g, 'won', 'cut');
    }
    if (g.t > LIMIT) end(g, 'lost', 'time');
  }

  const api = { MODES, LIMIT, GOAL, create, step, lane };
  if (typeof module !== 'undefined') module.exports = api; else root.CoachCounter = api;
})(this);

// Coach Pro match simulation. No DOM: the page and the test bots drive the same rules.
// Units are metres and seconds. Our team attacks towards larger y.
(function (root) {
  const W = 60, H = 70, EXIT = 50, LIMIT = 25;
  const SEE = 100 * Math.PI / 180;          // half of the field of view
  const FRICTION = 4, REACH = 0.85, OUR_SPEED = 6, CARRY = 3.8;
  // Older opponents run faster and react sooner.
  const LEVELS = { u12: { speed: 4.3, react: 0.34 }, u16: { speed: 4.8, react: 0.26 }, pro: { speed: 5.3, react: 0.18 } };
  const HOMES = { 1: [30, 4], 4: [19, 14], 5: [41, 14], 3: [6, 24], 2: [54, 24], 6: [30, 25], 8: [19, 38], 10: [41, 38], 9: [30, 54] };
  const MODES = ['man', 'narrow', 'wide'];
  const BREAK_MODES = ['drop', 'step', 'shift'], BOX = 55;

  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const angTo = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
  const diff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
  const kickSpeed = d => Math.min(24, Math.sqrt(81 + 2 * FRICTION * d));
  function timeAt(v0, d) {                  // time for the ball to roll d metres
    const q = v0 * v0 - 2 * FRICTION * d;
    return q <= 0 ? Infinity : (v0 - Math.sqrt(q)) / FRICTION;
  }

  function create(mode, rnd = Math.random, level = 'u16') {
    const side = rnd() < 0.5 ? 4 : 5;
    const us = Object.entries(HOMES).map(([n, [x, y]]) => ({ n: +n, x, y, vx: 0, vy: 0, face: Math.PI / 2, tx: x, ty: y, think: rnd() * 0.4 }));
    const opp = [['S', 30, 26], ['WL', 14, 31], ['WR', 46, 31], ['ML', 20, 41], ['MC', 30, 39], ['MR', 40, 41], ['CB', 30, 57]]
      .map(([r, x, y]) => ({ r, x: x + (rnd() - 0.5) * 3, y: y + (rnd() - 0.5) * 3, vx: 0, vy: 0, tx: x, ty: y, think: rnd() * 0.25, seen: null }));
    const g = { mode, rnd, level: LEVELS[level], us, opp, t: 0, phase: 'play', why: '', holder: null, passer: null, target: null, queued: null, pressure: 0, exitHold: 0,
      ball: { x: 30, y: 4, vx: 0, vy: 0 }, sinceKick: 0, passes: 0, receptions: 0, scans: 0, scanned: false, last: null, events: [], look: null, carry: null };
    g.holder = us.find(p => p.n === 1);
    kick(g, us.find(p => p.n === side));
    g.passes = 0; g.last = null;
    for (const o of opp) if (o.r !== 'CB') { // start in the shape, so it can be read from the first look
      const [x, y] = shape(g, o, g.target), far = o.r === 'S' ? 6 : 0;
      o.x = o.tx = clamp(x + (rnd() - 0.5) * 2, 1, W - 1); o.y = o.ty = y + far + (rnd() - 0.5) * 2;
    }
    return g;
  }

  // Counter-attack: 10 receives with 7, 9 and 11 running at three defenders, two more chase back.
  function createBreak(mode, rnd = Math.random, level = 'u16') {
    const s = rnd() < 0.5 ? -1 : 1;           // side the ball is won on
    const us = [[6, 30 + s * 9, 16], [10, 30 + s * 6, 28], [9, 30, 41], [11, 9, 36], [7, 51, 36]]
      .map(([n, x, y]) => ({ n, x, y, vx: 0, vy: 0, face: Math.PI / 2, tx: x, ty: y, think: rnd() * 0.3 }));
    const opp = [['GK', 30, 67], ['DL', 22, 48], ['DC', 30, 49], ['DR', 38, 48], ['R1', 30 + s * 14, 19], ['R2', 30 - s * 4, 17]]
      .map(([r, x, y]) => ({ r, x: x + (rnd() - 0.5) * 3, y: y + (rnd() - 0.5) * 2, vx: 0, vy: 0, tx: x, ty: y, think: rnd() * 0.25, seen: null }));
    const g = { sit: 'break', side: s, mode, rnd, level: LEVELS[level], us, opp, t: 0, phase: 'play', why: '', holder: us[0], passer: null, target: null, queued: null, pressure: 0, exitHold: 0,
      ball: { x: 0, y: 0, vx: 0, vy: 0 }, sinceKick: 0, passes: 0, receptions: 0, scans: 0, scanned: false, last: null, events: [], look: null, carry: null };
    kick(g, us[1]);
    g.passes = 0; g.last = null;
    for (const o of opp) if (o.r[0] === 'D') { const [x, y] = breakShape(g, o, g.target); o.x = o.tx = x + (rnd() - 0.5) * 2; o.y = o.ty = y + (rnd() - 0.5) * 1.5; }
    return g;
  }
  // The keeper is the last opponent, so the deepest outfield defender sets the line.
  const offsideLine = opp => Math.max(35, ...opp.filter(o => o.r !== 'GK').map(o => o.y));
  const isOffside = (opp, from, p) => p.y > offsideLine(opp) + 0.3 && p.y > from.y;

  function breakShape(g, o, ref) {
    const by = n => g.us.find(p => p.n === n), i = { DL: -1, DC: 0, DR: 1 }[o.r];
    if (o.r === 'GK') return [30 + (ref.x - 30) * 0.2, 66.5];
    if (i === undefined) return [ref.x, ref.y];
    const line = clamp(ref.y + 14, 46, 59);
    if (g.mode === 'drop') return [30 + (ref.x - 30) * 0.3 + i * 7, line];
    if (g.mode === 'shift') return [30 + g.side * 11 + i * 7, line - 1];
    if (i === 0) return [by(9).x, Math.max(by(9).y + 1.5, line - 3)];           // step: one jumps to the ball, two hold
    const w = by(i < 0 ? 11 : 7);
    return [w.x + (30 - w.x) * 0.3, line - 2];
  }
  function breakRun(g, p, ref) {
    if (p.n === 6 || p.n === 10) { p.tx = clamp(ref.x + (p.x < ref.x ? -9 : 9), 6, W - 6); p.ty = Math.max(16, ref.y - 7); return; }
    const y = Math.max(Math.min(offsideLine(g.opp) - 1, ref.y + 17), Math.min(ref.y - 1, 62));
    p.ty = Math.min(y, 63);
    if (p.n === 11) { p.tx = y > 48 ? 13 : 9; return; }
    if (p.n === 7) { p.tx = y > 48 ? 47 : 51; return; }
    p.tx = [22, 30, 38].map(x => ({ x, s: Math.min(...g.opp.map(o => dist(o, { x, y }))) - Math.abs(x - p.x) * 0.15 })).sort((a, b) => b.s - a.s)[0].x;
  }

  // Spare time before any opponent can cut the straight ball from a to b. Negative means cut out.
  function laneMargin(g, a, b, opp = g.opp, lv = g.level) {
    const d = dist(a, b), v0 = kickSpeed(d);
    let m = 9;
    for (let s = 2; s <= d; s += 1.5) {
      const p = { x: a.x + (b.x - a.x) * s / d, y: a.y + (b.y - a.y) * s / d }, tb = timeAt(v0, s);
      for (const o of opp) m = Math.min(m, lv.react + Math.max(0, dist(o, p) - REACH) / lv.speed - tb);
    }
    return m;
  }

  // Rate every pass in a frozen scene. Used by the review and by the test bots, never by the opponents.
  function rate(scene) {
    const from = scene.us.find(p => p.n === scene.from);
    return scene.us.filter(p => p.n !== scene.from).map(p => {
      const margin = laneMargin(null, from, p, scene.opp, scene.level);
      const space = Math.min(...scene.opp.map(o => dist(o, p)));
      const gain = p.y - from.y;
      return { n: p.n, margin, space, gain, open: margin > 0.05 && space > 2.2 && !(scene.sit === 'break' && isOffside(scene.opp, from, p)), score: gain * 0.5 + Math.min(space, 9) * 1.3 + Math.min(margin, 1) * 5 };
    }).sort((a, b) => (b.open - a.open) || b.score - a.score);
  }

  const freeze = (g, from) => ({ from: from.n, sit: g.sit, level: g.level, us: g.us.map(p => ({ n: p.n, x: p.x, y: p.y, face: p.face })), opp: g.opp.map(o => ({ r: o.r, x: o.x, y: o.y, seen: o.seen && { ...o.seen } })) });

  function kick(g, to) {
    const h = g.holder, mate = to.n !== undefined;
    let aim = { x: to.x, y: to.y };
    if (mate) { const t = timeAt(kickSpeed(dist(h, to)), dist(h, to)); aim = { x: clamp(to.x + to.vx * t * 0.6, 1, W - 1), y: clamp(to.y + to.vy * t * 0.6, 1, H - 1) }; }
    g.last = freeze(g, h); g.last.to = mate ? to.n : null; g.last.aim = aim;
    const off = g.sit === 'break' && mate && isOffside(g.opp, h, to);
    const d = Math.max(0.5, dist(h, aim)), v = kickSpeed(d);
    Object.assign(g.ball, { x: h.x, y: h.y, vx: (aim.x - h.x) / d * v, vy: (aim.y - h.y) / d * v });
    g.passer = h; g.holder = null; g.queued = null; g.sinceKick = 0; g.pressure = 0; g.scanned = false;
    g.aim = aim; g.passes++;
    g.target = mate ? to : g.us.filter(p => p !== h).sort((a, b) => dist(a, aim) - dist(b, aim))[0];
    g.events.push('kick');
    if (off) end(g, 'lost', 'offside');
  }

  // to: a teammate, or a point in space. Tapping while the ball travels queues a first-time pass.
  function pass(g, to) {
    if (g.phase !== 'play') return;
    const me = g.holder || g.target;
    if (to.n !== undefined && to.n === me.n) return;
    g.queued = to;
  }

  function end(g, phase, why) { if (g.phase === 'play') { g.phase = phase; g.why = why; g.events.push(phase); } }

  function move(p, speed, dt, accel = 14) {
    const dx = p.tx - p.x, dy = p.ty - p.y, d = Math.hypot(dx, dy), v = Math.min(speed, d * 3);
    const wx = d > 0.05 ? dx / d * v : 0, wy = d > 0.05 ? dy / d * v : 0;
    const ax = wx - p.vx, ay = wy - p.vy, a = Math.hypot(ax, ay), k = a > accel * dt ? accel * dt / a : 1;
    p.vx += ax * k; p.vy += ay * k;
    p.x = clamp(p.x + p.vx * dt, 0.5, W - 0.5); p.y = clamp(p.y + p.vy * dt, 0.5, H - 0.5);
  }

  function shape(g, o, ref) {               // where an opponent stands when not pressing
    if (g.sit === 'break') return breakShape(g, o, ref);
    const by = n => g.us.find(p => p.n === n);
    const goalSide = (p, k = 2.8) => { const a = Math.atan2(H + 5 - p.y, 30 - p.x); return [p.x + Math.cos(a) * k, p.y + Math.sin(a) * k]; };
    if (o.r === 'CB') return goalSide(by(9), 1.5);
    const cb = dist(by(4), ref) < dist(by(5), ref) ? by(4) : by(5);
    if (g.mode === 'man') {
      const man = { S: cb, WL: by(3), WR: by(2), ML: by(8), MC: by(6), MR: by(10) }[o.r];
      return goalSide(man, man === cb ? 3 : 3.8);
    }
    const line = clamp(ref.y + 11, 24, 46);
    if (g.mode === 'narrow') {
      const c = 30 + (ref.x - 30) * 0.4;
      return { S: [c, line], WL: [c - 8, line + 2], WR: [c + 8, line + 2], ML: [c - 7, line + 9], MC: [c, line + 8], MR: [c + 7, line + 9] }[o.r];
    }
    return { S: [cb.x, cb.y + 7], WL: goalSide(by(3), 2.2), WR: goalSide(by(2), 2.2), ML: [14, line + 10], MC: [30, line + 15], MR: [46, line + 10] }[o.r];
  }

  function thinkOpp(g, o, ref, presser) {
    if (!g.holder) {                        // ball travelling: step into the lane if it can be reached
      const b = g.ball, v = Math.hypot(b.vx, b.vy);
      if (v > 1) for (let s = 1; s < 40; s += 1) {
        const p = { x: b.x + b.vx / v * s, y: b.y + b.vy / v * s }, t = timeAt(v, s);
        if (t === Infinity || p.x < 0 || p.x > W || p.y < 0 || p.y > H) break;
        if (s < dist(b, ref) + 1 && (dist(o, p) - REACH * 0.8) / g.level.speed < t) { o.tx = p.x; o.ty = p.y; return; }
      }
    }
    if (o === presser) { const lead = g.holder ? 0.25 : 0; o.tx = ref.x + ref.vx * lead; o.ty = ref.y + ref.vy * lead; return; }
    // Cover: step across a runner who comes at you with the ball. Man markers stay with their man longer.
    if (g.sit !== 'break' && g.holder && o.r !== 'CB' && o.y > ref.y && dist(o, ref) < (g.mode === 'man' ? 5 : 8)) { o.tx = ref.x + (o.x - ref.x) * 0.5; o.ty = ref.y + 4; return; }
    [o.tx, o.ty] = shape(g, o, ref);
  }

  function thinkUs(g, p, ref) {             // look for a passable pocket near the player's job
    if (g.sit === 'break') return breakRun(g, p, ref);
    const [hx, hy] = HOMES[p.n];
    if (p.n === 1) { p.tx = 30 + (ref.x - 30) * 0.25; p.ty = clamp(ref.y - 14, 3, 14); return; }
    const up = clamp((ref.y - 14) * 0.7, -4, 20);
    const bx = hx + (ref.x - 30) * 0.12, by = Math.min(hy + up * (p.n === 4 || p.n === 5 ? 0.6 : 1), 60);
    let best = -1e9;
    for (let i = 0; i < 9; i++) {
      const a = i * Math.PI / 4, r = i === 8 ? 0 : 5, c = { x: clamp(bx + Math.cos(a) * r, 3, W - 3), y: clamp(by + Math.sin(a) * r, 3, 62) };
      const space = Math.min(...g.opp.map(o => dist(o, c))), crowd = Math.min(...g.us.filter(q => q !== p).map(q => dist(q, c)));
      const s = Math.min(space, 6) + clamp(laneMargin(g, ref, c), -0.6, 0.6) * 5 + Math.min(crowd, 9) * 0.4 - dist(c, p) * 0.25;
      if (s > best) { best = s; p.tx = c.x; p.ty = c.y; }
    }
  }

  function turn(p, want, rate, dt) { const d = diff(want, p.face); p.face += clamp(d, -rate * dt, rate * dt); }
  const limit = g => (g.sit === 'break' ? 12 : LIMIT);
  const eyes = g => g.holder || g.target;

  function visible(g, o) {
    const e = eyes(g);
    return dist(e, o) < 2.5 || Math.abs(diff(angTo(e, o), e.face)) <= SEE;
  }

  function step(g, dt) {
    if (g.phase !== 'play') return;
    g.t += dt; g.sinceKick += dt;
    const b = g.ball, ref = eyes(g);

    // head and body
    const lookAt = g.look && dist(g.look, ref) > 2 ? g.look : null;
    if (g.holder) {
      if (g.queued) turn(ref, angTo(ref, g.queued), 7, dt);
      else if (g.carry && dist(g.carry, ref) > 1) turn(ref, angTo(ref, g.carry), 7, dt);
      else if (lookAt) turn(ref, angTo(ref, lookAt), 7, dt);
    } else {
      const toBall = angTo(ref, b);
      // The ball stays in the corner of the eye, so only one shoulder can be checked at a time.
      const want = lookAt ? toBall + clamp(diff(angTo(ref, lookAt), toBall), -SEE * 0.95, SEE * 0.95) : toBall;
      turn(ref, want, 8, dt);
      if (Math.abs(diff(ref.face, toBall)) > 0.6) g.scanned = true;
    }

    // our movement
    for (const p of g.us) {
      if (p === g.holder) {
        if (g.carry && !g.queued && dist(g.carry, p) > 0.6) { p.tx = g.carry.x; p.ty = g.carry.y; move(p, CARRY, dt); }
        else { p.tx = p.x; p.ty = p.y; move(p, CARRY, dt); }
        continue;
      }
      if (p === g.target) {                 // meet the ball on its line
        const v = Math.hypot(b.vx, b.vy) || 1, ux = b.vx / v, uy = b.vy / v;
        const s = Math.max(0, (p.x - b.x) * ux + (p.y - b.y) * uy);
        const slow = v < 5;
        p.tx = slow ? b.x : b.x + ux * s; p.ty = slow ? b.y : b.y + uy * s;
        if (!slow && dist({ x: p.tx, y: p.ty }, p) < 0.4) { p.tx = p.x; p.ty = p.y; }
        move(p, OUR_SPEED, dt, 20); continue;
      }
      p.think -= dt;
      if (p.think <= 0) { p.think = 0.45; thinkUs(g, p, ref); }
      move(p, 5, dt, 10);
      if (p.vx || p.vy) p.face = angTo(p, b);
    }

    // opponents
    // A defender already played past costs more than one still goal side.
    const cost = o => dist(o, ref) + (o.y < ref.y - 1 ? 5 : 0);
    const order = g.opp.filter(o => (o.r !== 'CB' || ref.y > 44) && o.r !== 'GK' && o.r[0] !== 'R').sort((a, c) => cost(a) - cost(c));
    const trigger = g.mode !== 'narrow' || ref.y > 15 || dist(order[0], ref) < 9 || g.t > 8;
    const engage = g.mode === 'step' ? 24 : g.mode === 'shift' ? 9 : 7;
    const presser = (g.sit === 'break' ? dist(order[0], ref) < engage || ref.y > 47 : trigger) ? order[0] : null;
    for (const o of g.opp) {
      o.think -= dt;
      if (o.think <= 0) { o.think = g.level.react * (g.mode === 'man' && o !== presser ? 2 : 1) + g.rnd() * 0.12; thinkOpp(g, o, ref, presser); }
      // The presser slows down for the last metres, as a defender does to avoid being turned.
      const v = g.level.speed;
      move(o, o === presser ? (g.holder && dist(o, ref) < 3 ? v * 0.82 : v) : v * 0.92, dt, 12);
      if (visible(g, o)) o.seen = { x: o.x, y: o.y, t: g.t, now: true }; else if (o.seen) o.seen.now = false;
    }

    // ball
    if (g.holder) {
      const h = g.holder;
      b.x = h.x + Math.cos(h.face) * 0.7; b.y = h.y + Math.sin(h.face) * 0.7;
      // A defender standing in the runner's path wins the ball twice as fast as one chasing.
      const near = Math.min(...g.opp.map(o => dist(o, h)));
      const block = Math.hypot(h.vx, h.vy) > 2 && g.opp.some(o => dist(o, h) < 1.4 && Math.abs(diff(angTo(h, o), h.face)) < 1.2) ? 2.5 : 1;
      g.pressure = near < 1.4 ? g.pressure + dt * block : Math.max(0, g.pressure - dt * 2);
      if (g.pressure > 0.5) return end(g, 'lost', 'tackle');
      if (g.sit === 'break' ? h.y >= BOX && h.x > 12 && h.x < 48 : h.y >= EXIT) { g.exitHold += dt; if (g.exitHold > 0.25) return end(g, 'won', 'exit'); } else g.exitHold = 0;
      if (g.queued && Math.abs(diff(angTo(h, g.queued), h.face)) < 1.1) kick(g, g.queued);
    } else {
      const v = Math.hypot(b.vx, b.vy), nv = Math.max(0, v - FRICTION * dt);
      if (v) { b.vx *= nv / v; b.vy *= nv / v; }
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.x < 0 || b.x > W || b.y < 0 || b.y > H) return end(g, 'lost', 'out');
      if (g.sinceKick > 0.12) {
        for (const o of g.opp) if (dist(o, b) < REACH) return end(g, 'lost', 'cut');
        const p = g.us.filter(q => q !== g.passer || g.sinceKick > 0.8).find(q => dist(q, b) < 1.1);
        if (p) {
          if (p !== g.target) p.face = angTo(p, b);
          g.holder = p; g.target = null; g.receptions++; if (g.scanned) g.scans++;
          g.exitHold = 0; g.pressure = 0; g.events.push('touch');
          if (g.queued && g.queued.n === p.n) g.queued = null;
        }
      }
    }
    if (g.t > limit(g)) end(g, 'lost', 'time');
  }

  const api = { W, H, EXIT, LIMIT, SEE, MODES, BREAK_MODES, BOX, LEVELS, limit, offsideLine, createBreak, clamp, move, timeAt, kickSpeed, create, step, pass, rate, freeze, visible, eyes, dist, laneMargin };
  if (typeof module !== 'undefined') module.exports = api; else root.CoachSim = api;
})(this);

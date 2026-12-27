'use strict';
/* ---------------------------------------------------------------------
   KickSolver  (狙った点を通る蹴り出しの速度を、実際の空気抵抗と風で解く)
   --------------------------------------------------------------------- */
class KickSolver {
  /** 水平距離 D を進んだ時点の高さと横ずれ */
  static fly(weather, x0, y0, z0, az, elev, v, D, spin) {
    const c = Math.cos(az), s = Math.sin(az), h = Math.cos(elev) * v, o = { x: 0, y: 0, z: z0, vx: c * h, vy: s * h, vz: Math.sin(elev) * v, wx: s * spin, wy: -c * spin, wz: 0 }, w = [0, 0], dt = 1 / 45;
    for (let i = 0; i < 260; i++) { weather.windAt(o.z, false, w); BallPhysics.air(o, w, dt); const f = o.x * c + o.y * s; if (f >= D) return { z: o.z, side: -o.x * s + o.y * c, t: (i + 1) * dt }; if (o.z < -6) return { z: -9 - (D - f), side: -o.x * s + o.y * c, t: (i + 1) * dt }; }
    return { z: -99, side: 0, t: 6 };
  }
  /** (tx, ty) の真上 H の高さを通る { az, elev, v, t }。仰角 elev は固定し、速さと向きを求める */
  static aim(weather, x0, y0, z0, tx, ty, H, elev, spin = 0) {
    const D = Math.hypot(tx - x0, ty - y0); let az = Math.atan2(ty - y0, tx - x0), v = 20, r = null;
    for (let pass = 0; pass < 2; pass++) { let lo = 5, hi = 36; for (let i = 0; i < 9; i++) { v = (lo + hi) / 2; r = KickSolver.fly(weather, x0, y0, z0, az, elev, v, D, spin); if (r.z < H) lo = v; else hi = v; } az -= Math.atan2(r.side, D); }
    return { az, elev, v, t: r.t };
  }
  static launch(k, spin = 0) { const h = Math.cos(k.elev) * k.v, c = Math.cos(k.az), s = Math.sin(k.az); return { vx: c * h, vy: s * h, vz: Math.sin(k.elev) * k.v, wx: s * spin, wy: -c * spin, wz: 0 }; }
}
const gauss = () => { const u = Math.random() || 1e-6; return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * Math.random()); };

/* ---------------------------------------------------------------------
   AIController  (フィールド選手の判断)
   scan()  0.1 秒ごとにチーム全体を見て、追う人・寄せる人・マーク・サポートを割り当てる
   think() 選手ごとに thinkTimer (難易度で 0.10〜0.45 秒) の間隔で、向かう先と動作を決める
   act()   毎フレーム、決めたことを intent (進む向き) と Player の動作に変える
   --------------------------------------------------------------------- */
class AIController {
  constructor(engine, formation) { this.e = engine; this.fm = formation; this.enabled = true; this.keeper = new GoalkeeperAI(engine, this); this.reset(); }
  reset() {
    this.scanT = 0; this.bx = 0; this.by = 0; this.path = []; this.owner = null; this.attack = { home: false, away: false }; this.jobs = new Map(); this.looseT = 0; this.keeper.reset();
  }
  skill(team) { const D = CONFIG.ai.difficulty, d = D[this.e.difficulty]; return team === 'away' ? d : D[d.mates]; }
  /** 自チームは画面で選んだ戦術。相手は 'auto' なら点差で変える */
  tactic(team) { const T = CONFIG.ai.tactic, m = this.e.match; if (team === 'home') return T[this.e.tactic]; if (T[this.e.awayTactic]) return T[this.e.awayTactic]; const lead = m.score('away').total - m.score('home').total; return T[lead >= 4 ? 'counter' : lead <= -3 ? 'attacking' : 'balanced']; }
  foes(p) { return p.team === 'home' ? this.e.away : this.e.home; }
  mates(p) { return p.team === 'home' ? this.e.home : this.e.away; }
  static nearest(list, x, y, skip) { let best = null, d = 1e9; for (const o of list) { if (o === skip) continue; const q = Math.hypot(o.x - x, o.y - y); if (q < d) { d = q; best = o; } } return { p: best, d }; }

  /* ----- 毎フレーム ----- */
  update(dt) {
    const e = this.e, m = e.match, b = e.ball, k = 1 - Math.exp(-dt * 2.2), sp = m.sp; this.bx = lerp(this.bx, sp ? sp.x : b.x, k); this.by = lerp(this.by, sp ? sp.y : b.y, k);
    if ((this.scanT -= dt) <= 0) { this.scanT = 0.1; this.scan(); }
    for (const p of e.players) {
      if (e.humanControls(p) && !(sp && sp.taker === p && !sp.ready)) { this.assist(p); continue; }
      if (sp && sp.taker === p) { this.toSpot(p, sp); continue; }
      if (!this.enabled) { p.intent = { x: 0, y: 0, dash: false }; p.lookAt = b; continue; }
      if ((p.thinkTimer -= dt) <= 0) { p.thinkTimer = this.skill(p.team).think * (0.85 + Math.random() * 0.3); this.think(p); }
      this.act(p, dt);
    }
  }
  /** 操作中の選手: パスの受け手で、方向キーを押していないときだけ、ボールへ寄るのを手伝う */
  assist(p) { const j = this.jobs.get(p); if (this.e.receiver === p && j && j.kind === 'chase' && Math.hypot(p.intent.x, p.intent.y) < 0.05 && !p.ball) this.steer(p, j, 1.3); }

  /* ----- チーム全体の割り当て ----- */
  scan() {
    const e = this.e, m = e.match, b = e.ball, sp = m.sp, holder = b.carriedBy && b.carriedBy.team !== 'ref' ? b.carriedBy : null, f = m.rules.flight; this.jobs.clear(); if (m.scripted) return;                 // 立ち位置が決まっているモードでは、割り当てをしない
    this.owner = sp ? sp.team : holder ? holder.team : f && f.kind !== 'loose' && !f.opp && !f.own ? f.team : null;
    if (this.owner) { this.attack[this.owner] = true; this.attack[otherTeam(this.owner)] = false; }
    this.looseT = holder || sp ? 0 : this.looseT + 0.1; if (!holder && !sp) this.predict(); else this.path.length = 0;
    for (const team of ['home', 'away']) {
      const list = e[team], free = new Set(); if (holder) free.add(holder); for (const p of list) if (e.humanControls(p)) free.add(p);
      if (m.full && m.rules.on.numbers) this.fm.assignLocks(list, free, m.rules.required(list.length)); else for (const p of list) this.fm.locks.delete(p);
      if (sp) continue;
      if (!holder && m.state === 'PLAYING') this.assignChase(team, list);
      else if (holder && holder.team !== team) this.assignDefence(team, list, holder);
      else if (holder) this.assignSupport(team, list, holder);
    }
  }
  /** ルーズボールの行き先。0.06 秒刻みで最大 3.4 秒先まで */
  predict() {
    const b = this.e.ball, w = [0, 0], s = { x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz, wx: b.wx, wy: b.wy, wz: b.wz }, dt = 0.03, path = this.path; path.length = 0; let ground = b.onGround;
    path.push({ t: 0, x: s.x, y: s.y, z: s.z });
    for (let i = 1; i <= 113; i++) {
      if (ground) { const v = Math.hypot(s.vx, s.vy), k = v > 0.05 ? Math.max(0, 1 - (1.0 + 0.012 * v * v) * dt / v) : 0; s.vx *= k; s.vy *= k; s.x += s.vx * dt; s.y += s.vy * dt; s.z = b.r; }
      else { this.e.weather.windAt(s.z, false, w); BallPhysics.air(s, w, dt); if (s.z < b.r && s.vz < 0) { s.z = b.r; s.vz *= -0.60; s.vx *= 0.76; s.vy *= 0.76; if (s.vz < 0.7) ground = true; } }
      if (i % 2 === 0) path.push({ t: i * dt, x: s.x, y: s.y, z: s.z });
    }
  }
  /** この選手がボールに最も早く触れられる時刻と場所 */
  reach(p) {
    const v = p.fatigued ? CONFIG.player.run : CONFIG.player.dash * 0.94 * this.skill(p.team).pace; let last = null;
    for (const q of this.path) { if (q.z > 1.75) continue; last = q; const need = Math.max(0, Math.hypot(q.x - p.x, q.y - p.y) - 0.75) / v + 0.12 + p.stunTimer; if (need <= q.t || (q.t === 0 && need < 0.2)) return { t: Math.max(q.t, need), x: q.x, y: q.y }; }
    if (!last) last = this.path[this.path.length - 1]; return { t: Math.max(last.t, Math.hypot(last.x - p.x, last.y - p.y) / v), x: last.x, y: last.y };
  }
  assignChase(team, list) {
    const e = this.e, d = e.dir[team], P = CONFIG.pitch, f = e.match.rules.flight, own = f && f.kickout && f.team === team && !f.cleared && !f.opp, all = [];
    for (const p of list) { const r = this.reach(p); if (p.isKeeper && RuleEngine.goalDist(r.x, r.y, -d) > 15) continue; if (!e.humanControls(p) && !this.fm.allows(p, r.x, d)) r.t += 1.6; if (this.early(p, r.x, r.y, d)) r.t += 1.5; r.p = p; all.push(r); }
    all.sort((a, b) => a.t - b.t); let n = 0; const want = this.looseT > 0.9 || (f && f.kickout) ? 2 : 1;
    for (const r of all) {
      const human = e.humanControls(r.p); if (human) { this.jobs.set(r.p, { kind: 'chase', x: r.x, y: r.y }); if (r === all[0] && r.p === e.receiver) n++; continue; }
      if (n >= want || (n > 0 && r.t > all[0].t + 1.1)) break;
      const j = { kind: 'chase', x: clamp(r.x, -P.hx + 0.3, P.hx - 0.3), y: clamp(r.y, -P.hy + 0.3, P.hy - 0.3), t: r.t }; if (own) this.outsideArc(j, -d, 41.2); this.jobs.set(r.p, j); n++;
    }
  }
  /** ボールより先にスモールレクタングルへ入ると反則になる場所か */
  early(p, x, y, d) { const m = this.e.match; return !p.isKeeper && !m.rules.ballInSquare && RuleEngine.inRect(x, y, d, CONFIG.pitch.smallRect, 0.4) && !RuleEngine.inRect(this.e.ball.x, this.e.ball.y, d, CONFIG.pitch.smallRect); }

  assignDefence(team, list, c) {
    const e = this.e, d = e.dir[team], S = this.skill(team), T = this.tactic(team), gx = -CONFIG.pitch.hx * d, field = list.filter(p => !p.isKeeper && !e.humanControls(p)), used = new Set();
    /* 寄せる人: 保持者に近く、そのハーフへ行ける選手 */
    const deep = RuleEngine.goalDist(c.x, c.y, -d), near = field.filter(p => this.fm.allows(p, c.x, d)).map(p => ({ p, d: Math.hypot(p.x - c.x, p.y - c.y) + (Math.hypot(p.x - gx, p.y) > deep + 1 ? 2.5 : 0) })).sort((a, b) => a.d - b.d);
    const count = deep < 48 ? S.press : 1; for (let i = 0; i < count && i < near.length; i++) if (near[i].d < T.press || (i === 0 && deep < 62)) { this.jobs.set(near[i].p, { kind: 'press', c, second: i > 0 }); used.add(near[i].p); }
    /* マーク: ゴールに近い相手から順に、最も近い味方を付ける */
    const foes = (team === 'home' ? e.away : e.home).filter(o => o !== c && !o.isKeeper).sort((a, b) => RuleEngine.goalDist(a.x, a.y, -d) - RuleEngine.goalDist(b.x, b.y, -d));
    for (const o of foes) {
      let best = null, bd = 20; for (const p of field) { if (used.has(p) || !this.fm.allows(p, o.x, d)) continue; const a = this.fm.anchor(p, this.bx, this.by, d, false, T), q = Math.hypot(p.x - o.x, p.y - o.y) * 0.6 + Math.hypot(a.x - o.x, a.y - o.y) * 0.4; if (q < bd) { bd = q; best = p; } }
      if (best) { used.add(best); this.jobs.set(best, { kind: 'mark', o }); }
    }
  }
  assignSupport(team, list, c) {
    const near = list.filter(p => p !== c && !p.isKeeper && !this.e.humanControls(p)).map(p => ({ p, d: Math.hypot(p.x - c.x, p.y - c.y) })).sort((a, b) => a.d - b.d);
    near.slice(0, 3).forEach((n, i) => { if (n.d < 30) this.jobs.set(n.p, { kind: 'support', c, slot: i }); });
  }

  /* ----- 個人の判断 ----- */
  think(p) {
    const e = this.e, m = e.match, d = e.dir[p.team], sp = m.sp;
    const fixed = m.spotFor(p); if (fixed) { p.target = fixed; return; }
    if (p.isKeeper && this.keeper.think(p)) return;
    if (m.state !== 'PLAYING' || m.finishing !== null) { p.target = sp ? this.setPieceSpot(p, sp) : this.idleSpot(p); return; }
    if (p.hasBall) { this.decide(p); return; }
    const j = this.jobs.get(p), S = this.skill(p.team), T = this.tactic(p.team);
    if (j && j.kind === 'mark') { const o = j.o, gx = -CONFIG.pitch.hx * d, dx = gx - o.x, dy = -o.y, L = Math.hypot(dx, dy) || 1, bx = e.ball.x - o.x, by = e.ball.y - o.y, B = Math.hypot(bx, by) || 1, gap = 1.3 + (1 - S.run) * 1.8 + clamp((B - 14) * 0.09, 0, 2.6), front = RuleEngine.goalDist(o.x, o.y, -d) < 30 ? 0.8 * S.run : 0;   // ゴール側に立ち、ゴール前だけボール側も消す
      p.target = { x: o.x + o.vx * 0.3 + dx / L * gap + bx / B * front, y: o.y + o.vy * 0.3 + dy / L * gap + by / B * front, u: Math.hypot(o.x - p.x, o.y - p.y) > 6 ? 1.25 : 0.95 }; }
    else if (j && j.kind === 'support') p.target = this.supportSpot(p, j, S, d);
    else if (!j) p.target = this.space(p, this.fm.anchor(p, this.bx, this.by, d, this.attack[p.team], T), S);
    if (p.target) { if (this.attack[p.team] && RuleEngine.inRect(p.target.x, p.target.y, d, CONFIG.pitch.smallRect, 0.8)) p.target.x = d * (CONFIG.pitch.hx - CONFIG.pitch.smallRect.depth - 1.2); this.fm.clamp(p, p.target, d); if (!this.fm.allows(p, p.x, d)) p.target.u = 1.35; }   // 4v3 の持ち場へは急いで戻る
    if (j && j.kind === 'press') this.tryTackle(p, j.c, S);
  }
  /** 保持者の斜め前と横に、パスコースを作る */
  supportSpot(p, j, S, d) {
    const c = j.c, foes = this.foes(p), mates = this.mates(p), opts = [[11, 0.6], [11, -0.6], [9, 1.35], [9, -1.35], [15, 0.15], [8, 2.6]]; let best = null, bs = -1e9;
    for (const [r, a] of opts) {
      const x = c.x + Math.cos(a) * r * d, y = c.y + Math.sin(a) * r, o = AIController.nearest(foes, x, y).d, m = AIController.nearest(mates, x, y, p).d; if (Math.abs(y) > CONFIG.pitch.hy - 2 || Math.abs(x) > CONFIG.pitch.hx - 3) continue;
      const s = Math.min(o, 7) * 0.55 + Math.min(m, 9) * 0.45 - Math.hypot(x - p.x, y - p.y) * 0.16 - this.laneRisk(c, x, y, foes) * 1.6 + Math.random() * 0.5 + Math.cos(a) * 0.8; if (s > bs) { bs = s; best = { x, y }; }
    }
    if (!best) return { x: p.x, y: p.y }; best.u = 0.9 + S.run * 0.4; return best;
  }
  /** 基準位置の周りで、相手と味方から離れた所を選ぶ */
  space(p, a, S) {
    if (p.isKeeper) return a; const attack = this.attack[p.team], foes = this.foes(p), mates = this.mates(p), d = this.e.dir[p.team], run = attack && Math.random() < S.run * 0.5 ? 6 : 0; let best = a, bs = -1e9;
    for (const [ox, oy] of [[0, 0], [4, 5], [4, -5], [-3, 7], [-3, -7]]) { const x = a.x + (ox + run) * d, y = a.y + oy, o = AIController.nearest(foes, x, y).d, m = AIController.nearest(mates, x, y, p).d, s = (attack ? Math.min(o, 8) * 0.5 : 0) + Math.min(m, 10) * 0.5 - Math.hypot(ox, oy) * 0.14 - Math.hypot(x - p.x, y - p.y) * 0.04; if (s > bs) { bs = s; best = { x, y }; } }
    best.u = run ? 1.25 : Math.hypot(best.x - p.x, best.y - p.y) > 14 ? 1.05 : 0.62; return best;
  }
  /** パスの通り道に相手がいる危なさ 0..1 */
  laneRisk(from, x, y, foes) {
    const dx = x - from.x, dy = y - from.y, L = Math.hypot(dx, dy) || 1; let risk = 0;
    for (const o of foes) { const t = ((o.x - from.x) * dx + (o.y - from.y) * dy) / (L * L); if (t * L < 0.8 || t * L > L - 0.6) continue; const q = Math.abs((o.x - from.x) * dy - (o.y - from.y) * dx) / L; risk = Math.max(risk, 1 - smooth(0.9, 2.4 + t, q)); }
    return risk;
  }

  /* ----- ボール保持時 ----- */
  /** 1 秒あたりの確率 c を、判断 1 回あたりに直す */
  chance(c, S) { return Math.random() < 1 - Math.pow(1 - clamp(c, 0, 0.995), S.think); }
  /** ポイントを狙ったときに入る見込み */
  makeChance(x, y, d, err) { const G = RuleEngine.goalDist(x, y, d), a = Math.atan2(Math.abs(y), CONFIG.pitch.hx - x * d), half = Math.atan(CONFIG.goal.width / 2 * Math.cos(a) / G) * 180 / Math.PI; return Math.tanh(half / (err * (1 + Math.max(0, G - 25) / 40)) * 0.82) * (1 - smooth(48, 58, G)); }
  decide(p) {
    if (p.plan || p.isBusy) return; const e = this.e, m = e.match, S = this.skill(p.team), T = this.tactic(p.team), d = e.dir[p.team], foes = this.foes(p), near = AIController.nearest(foes, p.x, p.y).d, press = near < 2.5;
    const G = RuleEngine.goalDist(p.x, p.y, d), X = CONFIG.pitch.hx - p.x * d, ang = Math.atan2(Math.abs(p.y), X), left = m.halfLength - m.clock, score = { me: m.score(p.team).total, you: m.score(otherTeam(p.team)).total }, urgent = m.timeUp || left < 5;
    if (m.offer && m.offer.player === p && (G < 45 || press) && Math.random() < S.mark) { m.declareMark(p); return; }
    if (p.holdTime < (press ? 0.16 : 0.34)) return;
    if (this.answer(p, S, d, foes, G, ang, X)) return;
    /* シュート: 得られる点の見込みで選ぶ */
    const clear = this.frontSpace(p, foes, Math.atan2(-p.y, X * d)), lane = this.laneRisk(p, CONFIG.pitch.hx * d, 0, foes.filter(o => !o.isKeeper)), err = S.shotErr * (press ? 1.55 : 1), need = 0.70 - (press ? 0.20 : 0) - Math.min(p.holdTime, 5) * 0.035 - (urgent ? 0.5 : 0) - (G < 24 ? 0.12 : 0);
    if (G < 52 && ang < 1.25 && X > 1.5) {
      const zone = ScoreJudge.zone(p.x, p.y, d), make = this.makeChance(p.x, p.y, d, err * S.judge);
      if (clear < 1.75 && !urgent) { /* 目の前に相手がいれば、蹴らずにかわすかパスを選ぶ */ }
      else if (G <= 20 && ang < 0.98 && lane < 0.45 && !m.timeUp && Math.random() < S.goal * (G < 13 ? 1 : 0.7) * (score.you - score.me >= 3 ? 1.4 : 1)) { if (this.chance(0.97, S) || G < 9) { this.planGoal(p, S, d); return; } }
      else if (zone.two && m.rules.on.twoPointer && G >= 40.4 && G <= 48 && clear > 3 && make > 0.28 && (this.chance(S.two, S) || (urgent && make > 0.3))) { this.planPoint(p, S, d, err); return; }
      else if (G < 39 && make > need && (G < 33 || press || this.chance(0.6, S))) { this.planPoint(p, S, d, err); return; }
      else if (urgent && make > 0.12) { this.planPoint(p, S, d, err); return; }
    }
    /* パス: 詰められたとき、または前に良い味方がいるとき */
    const eager = press ? 1 : clamp(0.55 * S.pass + p.holdTime * 0.18, 0, 0.98);
    if (press || this.chance(eager, S)) { const best = this.bestPass(p, S, T, d, foes), bar = press ? (best && best.hand ? 0.08 : 0.42) : p.holdTime > 3 ? 0.40 : 0.70; if (best && best.s > bar) { this.planPass(p, best, S); return; } }
    if (X < 5 && ang > 1.1 && G < 30) { const best = this.bestPass(p, S, T, d, foes); if (best) { this.planPass(p, best, S); return; } }
  }
  /** 操作中の味方からの要求 (パス / シュート)。無ければ null */
  asked(p) { const a = this.e.active; return this.e.style === 'pro' && p.team === 'home' && a !== p && a.request && this.e.home.includes(a) ? a : null; }
  /** 要求に応える。応えたら true */
  answer(p, S, d, foes, G, ang, X) {
    const a = this.asked(p); if (!a) return false;
    if (a.request.kind === 'pass') { const best = this.passTo(p, a, foes, d); if (!best) return false; a.request = null; this.planPass(p, best, S); return true; }
    if (G > 54 || ang > 1.3 || X < 1.5) return false; a.request = null; const err = S.shotErr * (AIController.nearest(foes, p.x, p.y).d < 2.5 ? 1.4 : 1);
    if (G <= 18 && ang < 0.98 && this.laneRisk(p, CONFIG.pitch.hx * d, 0, foes.filter(o => !o.isKeeper)) < 0.6) this.planGoal(p, S, d); else this.planPoint(p, S, d, err); return true;
  }
  /** 特定の味方へのパス。出せない場所なら null */
  passTo(p, m, foes, d) {
    const D = Math.hypot(m.x - p.x, m.y - p.y); if (D < 2 || D > 48 || RuleEngine.inRect(m.x, m.y, d, CONFIG.pitch.smallRect)) return null;
    const risk = this.laneRisk(p, m.x, m.y, foes); if (risk > 0.93 && D < 9) return null; return { p: m, s: 1, hand: D <= 9 || (D <= 15 && risk < 0.6), D };   // 通り道を塞がれていたら、山なりのキックで越す
  }
  frontSpace(p, foes, dir) { let best = 12; for (const o of foes) { const dx = o.x - p.x, dy = o.y - p.y, q = Math.hypot(dx, dy); if (q < best && Math.abs(wrapAngle(Math.atan2(dy, dx) - dir)) < 0.6) best = q; } return best; }

  /** 味方ごとに、前進できる距離・空き・通り道の危なさを比べる */
  bestPass(p, S, T, d, foes, far = 44) {
    const e = this.e, r = e.match.rules, G = RuleEngine.goalDist(p.x, p.y, d); let best = null;
    for (const m of this.mates(p)) {
      if (m === p || m.stunTimer > 0) continue; const D = Math.hypot(m.x - p.x, m.y - p.y); if (D < 3.2 || D > far) continue;
      const hand = D <= 15, tf = hand ? D / 15 : D / 17, x = m.x + m.vx * tf * 0.8, y = m.y + m.vy * tf * 0.8; if (Math.abs(x) > CONFIG.pitch.hx - 1.5 || Math.abs(y) > CONFIG.pitch.hy - 1.5) continue;
      if (m.isKeeper) { const own = -d, rect = CONFIG.pitch.largeRect, ok = !r.on.keeperPass || m.x * d > 0 || (RuleEngine.inRect(p.x, p.y, own, rect) && RuleEngine.inRect(m.x, m.y, own, rect)); if (!ok || G < 100) continue; }   // 禁止された戻しはしない
      if (RuleEngine.inRect(x, y, d, CONFIG.pitch.smallRect)) continue;                   // 先に入っている味方へ出すとスクエアボールになる
      const open = clamp(AIController.nearest(foes, x, y).d - (hand ? 0 : D * 0.12), 0, 7), risk = this.laneRisk(p, x, y, foes) * (hand ? 1 : 0.45), prog = G - RuleEngine.goalDist(x, y, d);
      const s = prog * (hand ? 0.040 : 0.024) * T.forward + open * (hand ? 0.080 : 0.130) - risk * (hand ? 0.95 : 0.45) + (hand ? 0.22 : -0.68 - D * 0.007)   /* 長いキックほど、飛んでいる間に相手が寄る */ - (e.humanControls(m) ? 0 : 0.02) + Math.random() * 0.10; if (!best || s > best.s) best = { p: m, s, hand, D };
    }
    return best;
  }

  /* ----- 動作の予約。体の向きがそろってから実行する ----- */
  planPass(p, best, S) { const m = best.p, a = Math.atan2(m.y - p.y, m.x - p.x); p.plan = { kind: best.hand ? 'hand' : 'pass', to: m, dir: a, t: best.hand ? 0.05 : 0.20 }; if (!best.hand) p.charge = p.steps < 3 ? { type: 'kick', t: 0 } : null; }
  planPoint(p, S, d, err) { p.plan = { kind: 'point', dir: Math.atan2(-p.y, CONFIG.pitch.hx * d - p.x), t: 0.26, err }; p.charge = p.steps < 3 ? { type: 'high', t: 0 } : null; }
  planGoal(p, S, d) { p.plan = { kind: 'goal', dir: Math.atan2(-p.y, CONFIG.pitch.hx * d - p.x), t: 0.18 }; p.charge = p.steps < 3 ? { type: 'kick', t: 0 } : null; }
  runPlan(p, dt) {
    const q = p.plan, S = this.skill(p.team), d = this.e.dir[p.team]; q.t -= dt; q.age = (q.age || 0) + dt; if (q.to) q.dir = Math.atan2(q.to.y - p.y, q.to.x - p.x);
    p.intent = { x: Math.cos(q.dir) * 0.45, y: Math.sin(q.dir) * 0.45, dash: false }; const off = Math.abs(wrapAngle(q.dir - p.facingAngle)); if (off > 0.35) p.facingAngle = turnTo(p.facingAngle, q.dir, 9 * dt);
    if (q.age > 1.1) { p.plan = null; p.charge = null; return; } if (q.t > 0 || p.isBusy || off > (q.kind === 'hand' ? 1.1 : 0.4)) return; p.plan = null; p.charge = null;
    if (q.kind === 'hand') { const m = q.to, D = Math.hypot(m.x - p.x, m.y - p.y), tf = D / 15.5, x = m.x + m.vx * tf * 0.85, y = m.y + m.vy * tf * 0.85; p.startHandpass(null, { player: m, dir: Math.atan2(y - p.y, x - p.x) + gauss() * S.passErr * 0.7 * Math.PI / 180, dist: D }); }
    else if (q.kind === 'pass') this.kickPass(p, q.to, S, p.x + Math.cos(p.facingAngle) * 0.55, p.y + Math.sin(p.facingAngle) * 0.55, 0.34);
    else if (q.kind === 'goal') this.shootLow(p, S, d, p.x, p.y, 0.34); else this.shootHigh(p, q.err, S.powerErr, d, p.x + Math.cos(q.dir) * 0.55, p.y + Math.sin(q.dir) * 0.55, 0.34);
  }
  /** 走る味方の少し先へ、山なりのキックパス */
  /** m が走る先へ、ちょうど届くキック { az, elev, v, t } */
  solvePass(m, x0, y0, z0) {
    const D = Math.hypot(m.x - x0, m.y - y0), elev = lerp(0.40, 0.62, clamp((D - 14) / 34, 0, 1)); let tx = m.x, ty = m.y, k = null;
    for (let i = 0; i < 2; i++) { k = KickSolver.aim(this.e.weather, x0, y0, z0, tx, ty, 1.25, elev, 5); tx = clamp(m.x + m.vx * k.t * 0.7, -CONFIG.pitch.hx + 2, CONFIG.pitch.hx - 2); ty = clamp(m.y + m.vy * k.t * 0.7, -CONFIG.pitch.hy + 2, CONFIG.pitch.hy - 2); }
    return k;
  }
  kickPass(p, m, S, x0, y0, z0, precise) {
    const k = this.solvePass(m, x0, y0, z0);
    if (this.e.style === 'pro' && m === this.e.active) this.e.nextReceiver = m;               // 個人操作の選手が受け手なら、走り込みを手伝う
    if (!precise) { k.az += gauss() * S.passErr * 0.8 * Math.PI / 180; k.v *= 1 + gauss() * S.powerErr; } return p.startKick('kick', KickSolver.launch(k, 5), clamp((k.v - 12) / 20, 0.1, 1));
  }
  /** クロスバーの上を狙うシュート */
  shootHigh(p, err, powerErr, d, x0, y0, z0) {
    const D = Math.hypot(CONFIG.pitch.hx * d - x0, y0), elev = D < 16 ? 0.92 : lerp(0.84, 0.72, clamp((D - 16) / 30, 0, 1)), k = KickSolver.aim(this.e.weather, x0, y0, z0, CONFIG.pitch.hx * d, 0, lerp(5.2, 4.6, clamp(D / 45, 0, 1)), elev, 20);
    k.az += gauss() * err * (1 + Math.max(0, D - 25) / 40) * Math.PI / 180; k.v *= 1 + gauss() * powerErr * 0.6; return p.startKick('high', KickSolver.launch(k, 20), clamp((k.v - 14) / 18, 0.1, 1));
  }
  /** ゴールの隅を狙う低い弾道。GK から遠い側を選ぶ */
  shootLow(p, S, d, x0, y0, z0, corner) {
    const gx = CONFIG.pitch.hx * d, gk = this.foes(p).find(o => o.isKeeper), away = corner || (gk ? (gk.y > y0 * (gx - gk.x) / ((gx - x0) || 1) ? -1 : 1) : Math.random() < 0.5 ? 1 : -1), ty = away * (CONFIG.goal.width / 2 - 0.75) + gauss() * S.shotErr * 0.10, tz = clamp(0.75 + gauss() * (0.25 + S.shotErr * 0.07), 0.2, 3.2), D = Math.hypot(gx - x0, ty - y0), v = clamp(25 + gauss() * 2, 20, 30), T = D / (v * 0.95);
    const a = Math.atan2(ty - y0, gx - x0); return p.startKick('kick', { vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: (tz - z0 + 4.905 * T * T) / T, wx: 0, wy: 0, wz: 0 }, 0.85);
  }

  /** 詰めている相手へのタックル。ソロやバウンスで手から離れた瞬間を狙いやすい */
  tryTackle(p, c, S) {
    if (!c.ball || c.protect || p.isBusy || p.tackleCooldown > 0) return; const dx = c.x - p.x, dy = c.y - p.y, d = Math.hypot(dx, dy); if (d > 1.25) return;
    if (Math.abs(wrapAngle(Math.atan2(dy, dx) - p.facingAngle)) > 0.7) return; const behind = (dx * Math.cos(c.facingAngle) + dy * Math.sin(c.facingAngle)) / (d || 1) > CONFIG.rules.tackle.behind, open = c.action && (c.action.type === 'solo' || c.action.type === 'bounce');
    if (Math.random() < S.tackle * (open ? 1.9 : 1) * (behind ? 1 - S.discipline : 1)) p.startTackle();
  }

  /* ----- 動く ----- */
  act(p, dt) {
    const e = this.e, b = e.ball, m = e.match, d = e.dir[p.team]; p.lookAt = b; p.holdTime = p.hasBall ? p.holdTime + dt : 0; if (!p.hasBall) { if (p.plan) { p.plan = null; p.charge = null; } }
    if (p.hasBall && m.state === 'PLAYING') {
      if (p.steps >= 3 && !p.isBusy) { p.charge = null; if (p.lastPlayAction === 'bounce' || Math.random() < 0.65) p.startSolo(); else p.startBounce(); }   // 4 歩を超える前に、必ずソロかバウンス
      if (p.isKeeper && this.keeper.hold(p, dt)) return; if (p.plan) this.runPlan(p, dt); else this.dribble(p, d); return;
    }
    if (p.isKeeper && this.keeper.act(p, dt)) return;
    const j = this.jobs.get(p), S = this.skill(p.team);
    if (j && j.kind === 'chase') { this.steer(p, j, 1.35, 0.1); return; }
    if (j && j.kind === 'press' && j.c.ball) {
      const c = j.c, gx = -CONFIG.pitch.hx * d, gap = c.protect ? 4.6 : j.second ? 1.6 : S.pressGap, L = Math.hypot(gx - c.x, c.y) || 1, D = Math.hypot(c.x - p.x, c.y - p.y), close = D < 2.6 && !c.protect && !j.second ? 0.35 : 1;
      this.steer(p, this.fm.clamp(p, { x: c.x + c.vx * 0.24 + (gx - c.x) / L * gap * close, y: c.y + c.vy * 0.24 - c.y / L * gap * close }, d), D > 5 ? 1.3 : 1, 0.12); p.lookAt = c; return;
    }
    if (p.target) this.steer(p, p.target, p.target.u || 0.7); else p.intent = { x: 0, y: 0, dash: false };
  }
  /** ゴールへ向かいつつ、前にいる相手から離れる向きを足す */
  dribble(p, d) {
    const P = CONFIG.pitch, foes = this.foes(p), X = P.hx - p.x * d, G = RuleEngine.goalDist(p.x, p.y, d); let ax = d * Math.max(X - 9, 2), ay = -p.y * (X < 34 ? 0.9 : 0.25); const L = Math.hypot(ax, ay) || 1; ax /= L; ay /= L; let front = 12;
    for (const o of foes) { const dx = p.x - o.x, dy = p.y - o.y, q = Math.hypot(dx, dy); if (q > 7.5 || q < 1e-3) continue; const ahead = (-dx * ax - dy * ay) / q; if (ahead > 0.4) front = Math.min(front, q); const w = (1 - q / 7.5) ** 1.4 * (ahead > -0.2 ? 1.75 : 0.4); let px = dx / q, py = dy / q; const side = px * -ay + py * ax >= 0 ? 1 : -1; px += -ay * side * 0.9; py += ax * side * 0.9; ax += px * w; ay += py * w; }
    if (p.y > P.hy - 5) ay -= (p.y - P.hy + 5) * 0.5; if (p.y < 5 - P.hy) ay += (5 - P.hy - p.y) * 0.5; if (X < 7) ax -= d * (7 - X) * 0.6;
    if (p.protect) { ay *= 0.5; } const n = Math.hypot(ax, ay) || 1, S = this.skill(p.team), rest = this.rest(p); p.intent = { x: ax / n * S.pace, y: ay / n * S.pace, dash: !rest && (front > 3 || front < 1.8 || G < 30) };
  }
  /** スタミナが減ったら、回復するまで走りに切り替える */
  rest(p) { if (p.stamina < 24) p.resting = true; else if (p.stamina > 58) p.resting = false; return !!p.resting; }
  /** u = 急ぎ具合。1 未満は軽く流し、1.2 以上はダッシュ */
  steer(p, t, u, stop = 0.45) {
    const dx = t.x - p.x, dy = t.y - p.y, d = Math.hypot(dx, dy), rest = this.rest(p); if (d < stop) { p.intent = { x: 0, y: 0, dash: false }; return; }
    const k = Math.min(u, 1) * (p.team === 'ref' ? 1 : this.skill(p.team).pace) * (stop < 0.3 ? 1 : clamp(d / 1.8, 0.3, 1)); p.intent = { x: dx / d * k, y: dy / d * k, dash: u >= 1.2 && !rest && d > 1.2 };
  }

  /* ----- セットプレー ----- */
  outsideArc(t, side, r) { const gx = CONFIG.pitch.hx * side, dx = t.x - gx, dy = t.y, d = Math.hypot(dx, dy) || 1; if (d < r) { t.x = gx + dx / d * r; t.y = clamp(dy / d * r, -CONFIG.pitch.hy + 2, CONFIG.pitch.hy - 2); const q = r * r - t.y * t.y; if (Math.hypot(t.x - gx, t.y) < r) t.x = gx - side * Math.sqrt(Math.max(q, 0)); } return t; }
  /** プレーが止まっている間の立ち位置 */
  idleSpot(p) {
    const e = this.e, m = e.match, d = e.dir[p.team]; if (m.state === 'THROW_IN') return { x: p.x, y: p.y, u: 0.5 };
    if (m.state === 'SCORE_CELEBRATION') {                 // 得点の余韻の間に、キックアウトの位置へ動き始める
      const team = m.conceded, x = -e.dir[team] * (CONFIG.pitch.hx - 20); if (p.isKeeper && p.team === team) return { x: x - e.dir[team], y: 0, u: 1.05 };
      return this.setPieceSpot(p, { type: 'KICKOUT', team, x, y: 0 });
    }
    const t = this.fm.anchor(p, this.bx, 0, d, false, this.tactic(p.team)); t.u = 0.8; return this.fm.clamp(p, t, d);
  }
  /** セットプレー中の立ち位置。相手は 13m、キックアウトは全員アークの外、ペナルティは 20m ラインの外 */
  setPieceSpot(p, sp) {
    const e = this.e, d = e.dir[p.team], P = CONFIG.pitch, own = p.team === sp.team, side = e.dir[sp.team], t = this.fm.anchor(p, sp.x, sp.y, d, own, this.tactic(p.team)); t.u = 1.0;
    if (p.isKeeper) { if (sp.type === 'PENALTY' && !own) return { x: -d * (P.hx - 0.15), y: 0, u: 1.1 }; return this.keeper.spot(p); }
    if (sp.type === 'KICKOUT') this.outsideArc(t, -side, e.match.rules.on.longKickout ? 42.5 : 26);
    else if (sp.type === 'PENALTY') { if (t.x * side > P.hx - 23) t.x = side * (P.hx - 23 - Math.abs(p.number % 4)); if (Math.hypot(t.x - sp.x, t.y) < 14) t.y = (t.y >= 0 ? 1 : -1) * 13; }
    else if (own && Math.hypot(t.x - sp.x, t.y - sp.y) < 7) { const k = 9 / (Math.hypot(t.x - sp.x, t.y - sp.y) || 1); t.x = sp.x + (t.x - sp.x) * k; t.y = sp.y + (t.y - sp.y) * k; }
    if (!own) { const dx = t.x - sp.x, dy = t.y - sp.y, q = Math.hypot(dx, dy) || 1, R = CONFIG.rules.freeDistance + 0.5; if (q < R) { t.x = sp.x + dx / q * R; t.y = sp.y + dy / q * R; } if (Math.hypot(p.x - sp.x, p.y - sp.y) < R) t.u = 1.3; }
    if (d === side && RuleEngine.inRect(t.x, t.y, side, P.smallRect, 0.8)) t.x = side * (P.hx - 6); return this.fm.clamp(p, t, d);
  }
  /** キッカーが、ボールの後ろへ走る */
  toSpot(p, sp) { if (sp.ready) { p.intent = sp.lean || { x: 0, y: 0, dash: false }; return; } const g = this.e.match.aimAngle(sp); this.steer(p, { x: sp.x - Math.cos(g) * 0.95, y: sp.y - Math.sin(g) * 0.95 }, 1.3, 0.2); }
  /** 反則の直後、待たずにソロ＆ゴーで始めるか */
  quickFree(sp) {
    const m = this.e.match, S = this.skill(sp.team), d = this.e.dir[sp.team]; if (!m.canGo || !this.enabled || sp.placed || sp.t < 0.36) return false;
    if (sp.quick === undefined) sp.quick = Math.random() < S.solo && !(RuleEngine.goalDist(sp.x, sp.y, d) < 48 && this.makeChance(sp.x, sp.y, d, S.shotErr * 0.8) > 0.5); return sp.quick && m.soloAndGo(sp.taker);
  }
  /** 自分の番を待つべきか: キックアウトで、味方がまだアークの中に残っている */
  shouldWait(sp) { if (sp.type !== 'KICKOUT') return false; const side = -this.e.dir[sp.team], R = this.e.match.rules.on.longKickout ? CONFIG.pitch.arcRadius : 21; return this.e[sp.team].some(p => !p.isKeeper && RuleEngine.goalDist(p.x, p.y, side) < R && Math.abs(p.y) < 16); }
  takeSetPiece(sp) {
    const e = this.e, m = e.match, p = sp.taker, S = this.skill(sp.team), d = e.dir[sp.team], G = RuleEngine.goalDist(sp.x, sp.y, d), err = S.shotErr * 0.8 + (m.scripted ? 0.6 : 0), z = e.ball.r;
    const a = this.asked(p), ask = a && a.request.kind === 'pass' && sp.type !== 'PENALTY' ? a : null, gap = ask ? Math.hypot(ask.x - sp.x, ask.y - sp.y) : 0;
    if (sp.type === 'KICKOUT') { const to = ask && gap < 58 && (!m.rules.on.longKickout || RuleEngine.goalDist(ask.x, ask.y, -d) >= 41.5) ? ask : null; if (to) { to.request = null; e.nextReceiver = to; } this.keeper.kickout(p, S, to); return; }
    if (ask && gap > 7 && gap < 50) { ask.request = null; this.kickPass(p, ask, S, sp.x, sp.y, z); return; }
    if (sp.type === 'PENALTY') { this.shootLow(p, S, d, sp.x, sp.y, z, sp.corner || (Math.random() < 0.5 ? 1 : -1)); return; }
    if (G < 56 && (sp.type === 'FORTY_FIVE' || m.lastKick || this.makeChance(sp.x, sp.y, d, err) > (sp.type === 'SIDELINE' ? 0.5 : 0.3))) { this.shootHigh(p, err, S.powerErr, d, sp.x, sp.y, z); return; }
    if (sp.type === 'FREE_KICK' && this.enabled && m.canGo && Math.random() < S.solo && m.soloAndGo(p)) return;
    const best = this.bestPass(p, S, this.tactic(sp.team), d, this.foes(p), 46), mate = best && best.p || AIController.nearest(this.mates(p).filter(q => !q.isKeeper), sp.x + d * 25, sp.y * 0.6, p).p;
    if (mate) this.kickPass(p, mate, S, sp.x, sp.y, z); else this.shootHigh(p, err, S.powerErr, d, sp.x, sp.y, z);
  }
  /** 人が蹴るときの補助: 狙いの向きに最も近い味方 */
  assistTarget(p, sp) {
    const e = this.e, d = e.dir[p.team]; let best = null;
    for (const m of this.mates(p)) { if (m === p || m.isKeeper) continue; const D = Math.hypot(m.x - sp.x, m.y - sp.y), off = Math.abs(wrapAngle(Math.atan2(m.y - sp.y, m.x - sp.x) - p.facingAngle)); if (D < 8 || D > 60 || off > 1.0) continue; if (sp.type === 'KICKOUT' && e.match.rules.on.longKickout && RuleEngine.goalDist(m.x, m.y, -d) < 41) continue; const open = Math.min(AIController.nearest(this.foes(p), m.x, m.y).d, 6), s = off * 10 - open * 0.35; if (!best || s < best.s) best = { player: m, s }; }
    return best;
  }
}

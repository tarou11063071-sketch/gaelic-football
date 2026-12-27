'use strict';
/* ---------------------------------------------------------------------
   ControlAssist  (人の操作を選手の動作へつなぐ。操作の補助もここにまとめる)
     先行入力      動作の途中やボールが届く直前に押したキーを、少しの間おぼえて実行する
     歩数アシスト  4 歩目で自動的にソロ。キックをためている間は、その場で踏ん張る
     キック補助    向きと強さが近ければ、ゴールの枠や味方の走る先へ寄せる
     寄せ          タックルのキーを押し続けると、相手やボールへ走る
   「かんたん」操作 (assist.simple) では、移動と 2 つのボタンだけを使う。
     A (handpass)  ボールあり: 短く = ハンドパス、長く = 遠くの味方へキック / なし: 選手の切り替え
     B (high)      ボールあり: 短く = 近ければゴール狙い、長く = バーの上へ / なし: タックル、長く = 寄せる
     ダッシュ・ソロ・マーク・キックの強さは自動で決まる
   CPU の選手には使わない。ON / OFF は engine.assist (SettingsStorage の assist)。
   --------------------------------------------------------------------- */
class ControlAssist {
  constructor(engine) { this.e = engine; this.queue = null; this.plan = null; this.planT = 0; this.run = false; this.still = 0; }
  clear() { this.queue = null; this.plan = null; }

  /** 毎フレーム。q = 操作選手、m = ピッチ上の移動の向き */
  drive(q, m, I, dt) {
    const e = this.e, on = e.assist; if (on.simple) { this.driveSimple(q, m, I, dt); return; }
    if (e.canCall) { this.queue = null; if (I.pressed('handpass') || I.pressed('kick')) q.requestPass(); else if (I.pressed('high')) q.requestShot(); }
    else for (const n of ['solo', 'bounce', 'handpass', 'kick', 'high']) if (I.pressed(n)) this.ask(q, n);
    if (this.queue) this.retry(q, I, dt);
    if (q.placed && !q.charge && !q.isBusy) for (const n of ['kick', 'high']) if (I.isDown(n)) { this.start(q, n); break; }   // セットプレーは、構える前から押していてもよい
    this.defend(q, m, I);
    this.footwork(q, m, dt);
    this.charge(q, I, dt);
  }
  /** 歩数の管理: 4 歩目でソロ。キックをためている間は踏ん張る */
  footwork(q, m, dt) {
    const e = this.e, S = CONFIG.steps; if (!(e.assist.autoSolo || e.assist.simple) || (e.matchMode && e.match === e.training && e.match.drill === 'combo') || !q.hasBall || q.placed || q.isBusy) return;
    if (!q.charge) { if (q.steps >= S.limit) q.startSolo(); return; }
    const v = q.speed, brake = CONFIG.player.friction + 24; if (q.carryDistance + v * v / (2 * brake) + v / 10 < (S.limit + 1) * S.length - 0.25) return;      // 5 歩目の手前で止まりきれる間は、そのまま走れる
    q.intent = { x: 0, y: 0, dash: false }; if (v > 0) { const k = Math.max(0, 1 - 24 * dt / v); q.vx *= k; q.vy *= k; }
    if (Math.hypot(m.x, m.y) > 0.05 && !e.assist.simple) q.facingAngle = turnTo(q.facingAngle, Math.atan2(m.y, m.x), CONFIG.player.aimTurnRate * dt);   // 止まれば歩数は増えない。照準だけ動かせる
  }

  /* ----- かんたん操作 (移動 + 2 ボタン) ----- */
  /** いま 2 つのボタンで何ができるか。画面の案内と、指のボタンの名前に使う */
  labels(q) {
    const e = this.e, M = e.match, duel = e.matchMode && M.scripted;
    if (e.matchMode && M === e.training && M.drill === 'combo') return { a: 'バウンス', b: 'ソロ' };
    if (e.canCall) return { a: 'パス要求', b: 'シュート要求' };
    if (duel) return q.ball || !q.isKeeper || M === e.training ? { a: '', b: 'キック' } : { a: '', b: '横っ飛び' };
    if (q.ball) return { a: e.matchMode && M.sp && M.sp.type === 'PENALTY' ? '' : 'パス', b: this.goal(q).near ? 'シュート' : '大きく蹴る' };
    return { a: e.locked ? '' : '選手切替', b: 'タックル' };
  }
  /** 攻めるゴールの位置と、シュートになる距離かどうか */
  goal(q) {
    const e = this.e, x = CONFIG.pitch.hx * (e.matchMode ? e.dir.home : e.side), x0 = q.placed ? q.placed.x : q.x, y0 = q.placed ? q.placed.y : q.y, D = Math.hypot(x - x0, y0);
    return { x, D, x0, y0, aim: Math.atan2(-y0, x - x0), near: D <= CONFIG.assist.simple.shot };
  }
  driveSimple(q, m, I, dt) {
    const e = this.e, S = CONFIG.assist.simple, M = e.match, A = I.pressed('handpass'), B = I.pressed('high'), moving = Math.hypot(m.x, m.y) > 0.05;
    if (this.run) this.run = q.stamina > S.dashOff; else this.run = q.stamina > S.dashOn; q.intent.dash = moving && (this.run || I.isDown('dash'));      // ダッシュは、疲れたら休み、戻ったらまた走る
    if (e.matchMode && M === e.training && M.drill === 'combo') { if (A) this.ask(q, 'bounce'); if (B) this.ask(q, 'solo'); if (this.queue) this.retry(q, I, dt); return; }
    if (e.canCall) { this.queue = null; if (A) q.requestPass(); else if (B) q.requestShot(); return; }
    const fixed = e.matchMode && M.scripted, coming = !q.ball && e.receiver === q && !e.ball.carriedBy;        // パスが届く直前に押したボタンは、捕ってから実行する
    if (q.ball || coming) { if (A && !fixed) this.ask(q, 'kick', 'handpass'); else if (B) this.ask(q, 'high'); }
    else if (A && !fixed) e.switchPlayer();
    if (this.queue) this.retry(q, I, dt);
    if (q.placed && !q.charge && !q.isBusy && I.isDown('high') && I.holdTime('high') < 1.2) this.start(q, 'high');
    if (!q.ball && !coming) this.defend(q, m, I, 'high');
    const offer = e.matchMode && M.offer && M.offer.player === q; this.still = offer && !moving && !q.charge && !q.action ? this.still + dt : 0; if (this.still > S.mark && M.declareMark(q)) { this.still = 0; return; }
    this.footwork(q, m, dt); if (!q.charge) { e.chargeKey = null; this.plan = null; return; }
    const c = q.charge, pass = e.chargeKey === 'handpass'; c.quiet = true;
    if (!fixed && !q.placed) { const g = this.goal(q), to = pass || !g.near ? (moving ? Math.atan2(m.y, m.x) : null) : g.aim; if (to !== null) q.facingAngle = turnTo(q.facingAngle, to, S.turn * dt); }   // 蹴る方向へ体を向ける
    if ((this.planT -= dt) <= 0) { this.planT = 0.08; this.plan = pass || !fixed ? this.solveSimple(q, m, pass, c) : null; c.ideal = this.plan ? this.plan.ideal : null; }
    if (!e.chargeKey || I.isDown(e.chargeKey)) return;
    const tap = c.t < S.tap, plan = !fixed || M !== e.training ? this.solveSimple(q, m, pass, c) : null, ratio = q.chargeRatio; e.chargeKey = null; this.plan = null;
    if (pass && tap && !q.placed) { const h = this.handTarget(q, m); if (h) { q.charge = null; q.startHandpass(e.home, h); return; } }
    if (!plan) { q.releaseCharge(); return; }
    if (plan.mate) e.nextReceiver = plan.mate; q.startKick(plan.type, plan.launch(), plan.type === 'high' ? Math.max(ratio, 0.4) : Math.max(ratio, 0.5));
  }
  /** ハンドパスの相手: 進む向き (止まっていれば体の向き) の近くで、相手に寄せられていない味方 */
  handTarget(q, m) {
    const e = this.e, S = CONFIG.assist.simple, A = CONFIG.action.handpass, dir = m && Math.hypot(m.x, m.y) > 0.05 ? Math.atan2(m.y, m.x) : q.facingAngle; let best = null;
    for (const p of e.home) {
      if (p === q || p.isKeeper || p.stunTimer > 0) continue; const D = Math.hypot(p.x - q.x, p.y - q.y); if (D < 2.5 || D > A.assistMax) continue;
      const t = D / 15.5, az = Math.atan2(p.y + p.vy * t * 0.85 - q.y, p.x + p.vx * t * 0.85 - q.x), off = Math.abs(wrapAngle(az - dir)); if (off > S.passAngle) continue;
      const s = off * 1.6 + D / 30 + (this.marked(p) ? 0.5 : 0); if (!best || s < best.s) best = { player: p, dir: az, dist: D, s };
    }
    return best;
  }
  marked(p) { return this.e.away.some(o => Math.hypot(o.x - p.x, o.y - p.y) < 1.8); }
  /** 長いパスの相手。長く押すほど遠くの味方を選ぶ */
  kickTarget(q, dir, R) {
    const e = this.e, S = CONFIG.assist.simple, x0 = q.placed ? q.placed.x : q.x, y0 = q.placed ? q.placed.y : q.y, own = e.matchMode && e.match.sp && e.match.sp.type === 'KICKOUT' && e.match.rules.on.longKickout; let best = null;
    for (const p of e.home) {
      if (p === q || p.isKeeper) continue; const L = Math.hypot(p.x - x0, p.y - y0), off = Math.abs(wrapAngle(Math.atan2(p.y - y0, p.x - x0) - dir)); if (L < 8 || L > 54 || off > S.passAngle || (own && RuleEngine.goalDist(p.x, p.y, -e.dir.home) < 41.5)) continue;
      const s = off * 1.8 + Math.abs(L - R) / 32 + (this.marked(p) ? 0.35 : 0); if (!best || s < best.s) best = { p, s };
    }
    return best && best.p;
  }
  /** { type, launch(), ideal, mate }。launch() は蹴る瞬間に 1 回だけ呼ぶ (シュートのばらつきを含む) */
  solveSimple(q, m, pass, c) {
    const e = this.e, S = CONFIG.assist.simple, g = this.goal(q), tap = c.t < S.tap, b = e.ball, x0 = q.placed ? g.x0 : q.x + Math.cos(q.facingAngle) * 0.5, y0 = q.placed ? g.y0 : q.y + Math.sin(q.facingAngle) * 0.5, z0 = q.placed ? b.r : 0.45, moving = Math.hypot(m.x, m.y) > 0.05;
    if (pass || !g.near) {
      const dir = moving && !q.placed ? Math.atan2(m.y, m.x) : q.facingAngle, k = q.chargeRatio, R = pass ? lerp(16, 46, k) : lerp(28, 50, k), t = this.kickTarget(q, dir, R); if (!t) return null;
      return { type: 'kick', ideal: null, mate: t, launch: () => KickSolver.launch(e.ai.solvePass(t, x0, y0, z0), 5) };
    }
    if (q.placed && Math.abs(wrapAngle(q.facingAngle - g.aim)) > 0.6) return null;           // セットプレーで横を向いたら、狙った向きへそのまま蹴る
    const press = !q.placed && e.away.some(o => Math.hypot(o.x - q.x, o.y - q.y) < 2) ? 1 : 0;
    if (tap && g.D <= S.low) return { type: 'kick', ideal: null, mate: null, launch: () => {     // ゴール狙い。方向キーの側、または GK から遠い側の隅
      const lim = CONFIG.goal.width / 2 - 0.9, keeper = e.away.find(p => p.isKeeper), side = q.placed ? 0 : Math.abs(m.y) > 0.3 ? Math.sign(m.y) : keeper && Math.abs(keeper.y) > 0.05 ? -Math.sign(keeper.y) : y0 > 0 ? -1 : 1, cy = q.placed ? clamp(y0 + Math.tan(q.facingAngle) * (g.x - x0), -lim, lim) : side * lim;
      const L0 = Math.abs(g.x - x0), ty = cy + gauss() * (S.lowErr + press * 0.02 + q.speed * 0.002) * Math.hypot(L0, cy - y0), az = Math.atan2(ty - y0, g.x - x0), L = Math.hypot(ty - y0, L0), T = L / (S.lowSpeed * 0.95); return { vx: Math.cos(az) * S.lowSpeed, vy: Math.sin(az) * S.lowSpeed, vz: (0.85 - z0 + 4.905 * T * T) / T, wx: 0, wy: 0, wz: 0 };
    } };
    const D = Math.hypot(g.x - x0, y0), elev = D < 16 ? 0.92 : lerp(0.84, 0.72, clamp((D - 16) / 30, 0, 1)), s = KickSolver.aim(e.weather, x0, y0, z0, g.x, 0, lerp(5.2, 4.6, clamp(D / 45, 0, 1)), elev, 20), ideal = clamp(0.3 + D / 80, 0.35, 0.85), timed = Math.abs(q.chargeRatio - ideal) < 0.12;
    return { type: 'high', ideal, mate: null, launch: () => { const err = (1.2 + Math.max(0, D - 20) / 6 + press * 1.4 + q.speed / 10) * (timed ? S.timed : 1); return KickSolver.launch({ az: s.az + gauss() * err * Math.PI / 180, elev: s.elev, v: s.v * (1 + gauss() * 0.02) }, 20); } };
  }

  /* ----- 先行入力 ----- */
  start(q, n, key = n) {
    if (n === 'solo') return q.startSolo();
    if (n === 'bounce') return this.e.assist.autoSolo && q.lastPlayAction === 'bounce' ? q.startSolo() : q.startBounce();   // 続けてのバウンスは反則なので、ソロに替える
    if (n === 'handpass') return q.startHandpass(this.e.home);
    if (n === 'tackle') return q.startTackle();
    if (!q.startCharge(n)) return false; this.e.chargeKey = key; this.planT = 0; return true;
  }
  ask(q, n, key = n) {
    if (this.start(q, n, key)) { this.queue = null; return; }
    if ((n === 'solo' || n === 'bounce') && (!q.ball || (q.action && q.action.type === n))) return;         // 連打で二重に出さない
    this.queue = { name: n, key, left: CONFIG.assist.buffer, hold: 0 };
  }
  retry(q, I, dt) {
    const Q = this.queue, kick = Q.name === 'kick' || Q.name === 'high', down = kick && I.isDown(Q.key); if (down && q.ball) Q.hold += dt; if (!down && (Q.left -= dt) <= 0) { this.queue = null; return; }
    if (!this.start(q, Q.name, Q.key)) return; if (kick) q.charge.t = Q.hold; this.queue = null;
  }

  /* ----- 守備 ----- */
  defend(q, m, I, key = 'tackle') {
    const e = this.e, b = e.ball, c = b.carriedBy && b.carriedBy.team === 'away' ? b.carriedBy : null, d = c ? Math.hypot(c.x - q.x, c.y - q.y) : 99, A = CONFIG.assist.tackle;
    if (I.pressed(key) && !(e.matchMode && e.keeperDive(q, m)) && !(e.matchMode && c && d > A.lunge)) {     // 遠い相手には踏み込まず、寄せるだけ
      if (c && d < A.lunge) { const off = wrapAngle(Math.atan2(c.y + c.vy * 0.12 - q.y, c.x + c.vx * 0.12 - q.x) - q.facingAngle); if (Math.abs(off) < A.turn) q.facingAngle = wrapAngle(q.facingAngle + off); }
      if (!q.startTackle() && !q.ball) this.queue = { name: 'tackle', left: CONFIG.assist.buffer, hold: 0 };
    }
    if (!e.matchMode || !e.match.live || e.match.scripted || q.ball || q.isBusy || I.holdTime(key) < A.hold || (b.carriedBy && !c)) return;
    const t = c || b, r = Math.hypot(t.x - q.x, t.y - q.y), lead = clamp(r / 9, 0, 0.8), dx = t.x + t.vx * lead - q.x, dy = t.y + t.vy * lead - q.y, l = Math.hypot(dx, dy) || 1, free = Math.hypot(m.x, m.y) > 0.05 ? 0.6 : 0;   // 方向キーを入れると、寄せる向きをずらせる
    if (c && r < 0.95) { const v = Math.hypot(c.vx, c.vy); q.intent = v > 0.5 ? { x: c.vx / v, y: c.vy / v, dash: v > 6 } : { x: 0, y: 0, dash: false }; return; }
    q.intent = { x: dx / l + m.x * free, y: dy / l + m.y * free, dash: I.isDown('dash') || (r > 3 && q.stamina > 25) };
  }

  /* ----- キックの補助 ----- */
  charge(q, I, dt) {
    const e = this.e; if (!q.charge) { e.chargeKey = null; this.plan = null; return; }
    if ((this.planT -= dt) <= 0) { this.planT = 0.08; this.plan = this.solve(q, q.charge.type, q.chargeRatio); q.charge.ideal = this.plan ? this.plan.ideal : null; }
    if (!e.chargeKey || I.isDown(e.chargeKey)) return;
    const plan = this.solve(q, q.charge.type, q.chargeRatio); if (q.releaseCharge(plan && plan.launch) && plan && plan.mate) e.nextReceiver = plan.mate; e.chargeKey = null; this.plan = null;
  }
  /** 補助が効くとき { launch, ideal: ちょうどよい強さ 0〜1, mate: 受け手 }。効かないときは null */
  solve(q, type, ratio) {
    const e = this.e, M = e.match; if (!e.assist.kick || !e.matchMode || (M === e.training && M.shooting)) return null;       // 記録を競う的当てでは使わない
    const K = CONFIG.assist.kick, A = CONFIG.action[type], b = e.ball, x0 = q.placed ? q.placed.x : q.x + Math.cos(q.facingAngle) * 0.5, y0 = q.placed ? q.placed.y : q.y + Math.sin(q.facingAngle) * 0.5, z0 = q.placed ? b.r : 0.45;
    const gx = CONFIG.pitch.hx * e.dir.home, D = Math.hypot(gx - x0, y0), aim = Math.atan2(-y0, gx - x0), off = Math.abs(wrapAngle(q.facingAngle - aim)), mouth = Math.atan(CONFIG.goal.width / 2 * Math.abs(gx - x0) / (D * D + 1)), vh = A.v0 + A.v1 * ratio, vz = A.vz0 + A.vz1 * ratio, v = Math.hypot(vh, vz);
    if (type === 'high') {
      if (D > K.range || off > mouth + K.goalAngle) return null;
      const elev = D < 16 ? 0.92 : lerp(0.84, 0.72, clamp((D - 16) / 30, 0, 1)), s = KickSolver.aim(e.weather, x0, y0, z0, gx, 0, lerp(5.2, 4.6, clamp(D / 45, 0, 1)), elev, 20), near = K.pull * (1 - smooth(K.power, K.power * 1.8, Math.abs(v - s.v)));
      let lo = 0, hi = 1; for (let i = 0; i < 9; i++) { const r = (lo + hi) / 2; if (Math.hypot(A.v0 + A.v1 * r, A.vz0 + A.vz1 * r) < s.v) lo = r; else hi = r; }
      return { ideal: hi, mate: null, launch: KickSolver.launch({ az: q.facingAngle + wrapAngle(s.az - q.facingAngle) * K.pull, elev: lerp(Math.atan2(vz, vh), s.elev, near), v: lerp(v, s.v, near) }, 20) };
    }
    if (D < K.lowRange && off < mouth + K.goalAngle) {      // ゴールを狙う低いシュート。枠の中へ寄せる
      const cy = y0 + Math.tan(q.facingAngle) * (gx - x0), lim = CONFIG.goal.width / 2 - 0.7, ty = lerp(cy, clamp(cy, -lim, lim), 0.85), az = Math.atan2(ty - y0, gx - x0), L = Math.hypot(ty - y0, gx - x0), sp = lerp(17, 30, ratio), T = L / (sp * 0.95);
      return { ideal: null, mate: null, launch: { vx: Math.cos(az) * sp, vy: Math.sin(az) * sp, vz: (0.85 - z0 + 4.905 * T * T) / T, wx: 0, wy: 0, wz: 0 } };
    }
    const own = M.sp && M.sp.type === 'KICKOUT' && M.rules.on.longKickout, R = lerp(12, 48, ratio); let best = null;
    for (const m of e.home) {
      if (m === q || m.isKeeper) continue; const L = Math.hypot(m.x - x0, m.y - y0), o = Math.abs(wrapAngle(Math.atan2(m.y - y0, m.x - x0) - q.facingAngle)); if (L < 7 || L > 54 || o > K.passAngle || (own && RuleEngine.goalDist(m.x, m.y, -e.dir.home) < 41.5)) continue;
      const s = o * 2.2 + Math.abs(L - R) / 40; if (!best || s < best.s) best = { m, s };
    }
    return best ? { ideal: null, mate: best.m, launch: KickSolver.launch(e.ai.solvePass(best.m, x0, y0, z0), 5) } : null;
  }
}

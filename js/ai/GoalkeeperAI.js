'use strict';
/* ---------------------------------------------------------------------
   GoalkeeperAI  (ゴールキーパー専用の判断)
   位置取り → シュートの到達点を予測 → 反応の遅れのあと移動・横っ飛び → 配球とキックアウト
   --------------------------------------------------------------------- */
class GoalkeeperAI {
  constructor(engine, ai) { this.e = engine; this.ai = ai; this.reset(); }
  reset() { this.shot = { home: null, away: null }; }

  /** ゴール中心とボールを結ぶ線の上。ゴールラインから 1.5〜4.5m 前 */
  spot(p) {
    const e = this.e, d = e.dir[p.team], gx = -CONFIG.pitch.hx * d, b = e.ball, dx = b.x - gx, dist = Math.hypot(dx, b.y) || 1, out = lerp(1.5, 4.5, smooth(9, 42, dist));
    return { x: gx + d * out, y: clamp(b.y / Math.max(Math.abs(dx), 1.5) * out, -2.7, 2.7), u: dist < 38 ? 1 : 0.7 };
  }
  think(p) {
    const m = this.e.match; if (m.sp && m.sp.type === 'PENALTY' && m.sp.team !== p.team) { p.target = this.ai.setPieceSpot(p, m.sp); return true; }
    if (m.state !== 'PLAYING') return false; if (p.hasBall) return false; const j = this.ai.jobs.get(p); if (j && j.kind === 'chase') return true; p.target = this.spot(p); return true;
  }

  /** 相手のキックや跳ね返りが、枠へ向かっているかを調べる */
  read(p) {
    const e = this.e, b = e.ball, d = e.dir[p.team], gx = -CONFIG.pitch.hx * d; if (b.carriedBy || b.vx * d > -6 || (b.x - gx) * d < 0 || Math.abs(b.x - gx) > 62) return null;
    const s = { x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz, wx: b.wx, wy: b.wy, wz: b.wz }, w = [0, 0], dt = 1 / 60, px = p.x; let at = null;
    for (let i = 1; i < 200; i++) {
      e.weather.windAt(s.z, false, w); BallPhysics.air(s, w, dt); if (s.z < b.r) { s.z = b.r; if (s.vz < 0) { s.vz *= -0.6; s.vx *= 0.8; s.vy *= 0.8; } if (Math.abs(s.vx) < 3) return null; }
      if (!at && (s.x - px) * d <= 0) at = { t: i * dt, y: s.y, z: s.z };
      if ((s.x - gx) * d <= 0) { if (Math.abs(s.y) > CONFIG.goal.width / 2 + 0.35 || s.z > CONFIG.goal.bar + 0.22) return null; return at || { t: i * dt, y: s.y, z: s.z }; }
    }
    return null;
  }

  act(p, dt) {
    const e = this.e, m = e.match, S = this.ai.skill(p.team), live = m.state === 'PLAYING' || m.finishing !== null; if (!live || p.ball) return false;
    if (p.action && p.action.type === 'dive') return true;
    const hit = this.read(p), k = p.team; if (!hit) { this.shot[k] = null; return false; }
    const pen = !!m.rules.flight && m.rules.flight.setPiece === 'PENALTY', s = this.shot[k] || (this.shot[k] = { wait: S.gkReact * (0.75 + Math.random() * 0.6) * (pen ? 1.5 : 1), miss: pen && Math.random() > CONFIG.ai.penaltyRead ? 2 * (p.y - hit.y) : gauss() * (1.12 - S.gkReach) * 0.55 });   // ペナルティは読みが外れると、逆へ跳ぶ
    if ((s.wait -= dt) > 0) { p.intent = { x: 0, y: 0, dash: false }; return true; }
    const y = hit.y + s.miss, off = y - p.y, need = Math.abs(off) - 0.75, D = CONFIG.action.dive;
    if (need > 0.1 && hit.t < 0.52 && (need / Math.max(hit.t, 0.1) > 3.2 || hit.t < 0.3)) { const v = clamp((Math.abs(off) - 1.35) / Math.max(hit.t, 0.14), 1.0, D.vMax * S.gkReach); p.startDive(0, Math.sign(off) * v, clamp(hit.z, 0.25, 2.3)); return true; }
    p.intent = Math.abs(off) > 0.12 ? { x: 0, y: Math.sign(off) * clamp(Math.abs(off) * 2.5, 0.3, 1), dash: Math.abs(off) > 1 } : { x: 0, y: 0, dash: false }; return true;
  }

  /** 手や体がボールに届いたか。物理の 1 ステップごとに調べる。戻り値 'catch' | 'parry' | null */
  save(p, b) {
    if (b.carriedBy || p.ball || p.catchCooldown > 0 || p.stunTimer > 0) return null; const S = this.ai.skill(p.team), D = CONFIG.action.dive, a = p.action, sp = b.speed;
    if (Math.abs(b.x - p.x) > 1.4 || Math.abs(b.y - p.y) > 3) return null;
    if (a && a.type === 'dive') {
      const u = a.t / a.dur, w = smooth(0.02, 0.26, u) * (1 - smooth(0.78, 1, u)), l = Math.hypot(a.vx, a.vy) || 1, ux = a.vx / l, uy = a.vy / l, L = D.reach * Math.max(Math.sin(Player.diveAngle(a.z)), 0.6) * w * (0.90 + 0.10 * S.gkReach), z1 = lerp(1.2, a.z, w), t = clamp(((b.x - p.x) * ux + (b.y - p.y) * uy) / (L || 1), 0, 1), q = Math.hypot(b.x - p.x - ux * L * t, b.y - p.y - uy * L * t, (b.z - lerp(0.65, z1, t)) * 0.8);
      if (q > D.radius) return null; return Math.random() < S.gkCatch * (1 - smooth(15, 30, sp) * 0.75) ? 'catch' : 'parry';
    }
    if (a) return null; const q = Math.hypot(b.x - p.x, b.y - p.y); if (b.z > CONFIG.hold.maxZ && b.z < 2.62 && q < 0.75) return sp > 13 ? 'parry' : 'catch';
    return null;                                           // それ以外は、選手共通の捕球で処理する
  }

  /** 保持したら落ち着いて配球する */
  hold(p, dt) {
    const e = this.e, S = this.ai.skill(p.team), d = e.dir[p.team], foes = this.ai.foes(p); if (p.plan) return false; const near = AIController.nearest(foes, p.x, p.y).d;
    if (p.holdTime > 0.35 && this.ai.answer(p, S, d, foes, 99, 9, 99)) return false;
    if (p.holdTime > 0.7 || near < 3) { const best = this.ai.bestPass(p, S, this.ai.tactic(p.team), d, foes, 46); if (best && (best.s > 0.35 || p.holdTime > 1.8 || near < 3)) { this.ai.planPass(p, best, S); return false; } }
    p.intent = { x: d * 0.35, y: 0, dash: false }; return true;
  }

  /** キックアウトの狙い: アークの外にいて、相手から離れている味方 */
  kickoutTarget(p, S) {
    const e = this.e, d = e.dir[p.team], long = e.match.rules.on.longKickout, foes = this.ai.foes(p); let best = null;
    for (const m of this.ai.mates(p)) {
      if (m === p) continue; const D = Math.hypot(m.x - p.x, m.y - p.y), own = RuleEngine.goalDist(m.x, m.y, -d); if (D > 56 || (long && own < 41.5) || D < 12) continue;
      const s = Math.min(AIController.nearest(foes, m.x, m.y).d, 9) + (m.role === 'MF' || m.role === 'HB' ? 1.6 : 0) - Math.max(0, D - 40) * 0.12 + gauss() * (1.4 - S.pass) * 2.2; if (!best || s > best.s) best = { player: m, s };
    }
    return best && best.player;
  }
  /** 20m ラインの中央から、必ずアークの外へ落ちる長いキック */
  kickout(p, S, to) {
    const e = this.e, sp = e.match.sp, d = e.dir[p.team], m = to || this.kickoutTarget(p, S), R = e.match.rules.on.longKickout ? 43.5 : 24, t = m ? { x: m.x + m.vx * 0.8, y: m.y + m.vy * 0.8 } : { x: -d * 14, y: (Math.random() < 0.5 ? -1 : 1) * 14 };
    this.ai.outsideArc(t, -d, R); t.x = clamp(t.x, -CONFIG.pitch.hx + 3, CONFIG.pitch.hx - 3); const D = Math.hypot(t.x - sp.x, t.y - sp.y), k = KickSolver.aim(e.weather, sp.x, sp.y, e.ball.r, t.x, t.y, 1.4, lerp(0.56, 0.72, clamp((D - 22) / 26, 0, 1)), 8);
    if (!to) { k.az += gauss() * S.passErr * 0.55 * Math.PI / 180; k.v *= 1 + Math.abs(gauss()) * S.powerErr * 0.5; } p.startKick('high', KickSolver.launch(k, 8), clamp((k.v - 14) / 18, 0.2, 1)); return m;
  }
}

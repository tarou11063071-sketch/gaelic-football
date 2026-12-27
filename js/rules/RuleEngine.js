'use strict';
/* ---------------------------------------------------------------------
   RuleEngine  (ルールの判定)
   ボールに誰がどう触れたかを記録し、得点・ライン・反則・マークを判定する。
   画面・音・試合の進行には触れない。結果を返すだけで、適用は MatchManager が行う。
   向き: dir[team] = そのチームが攻める方向 (+1 = 右)
   --------------------------------------------------------------------- */
const otherTeam = t => t === 'home' ? 'away' : 'home';

/** 反則の名前。practice は練習モードの警告に使う補足 */
const MATCH_FOULS = {
  overcarry: 'OVERCARRYING（4歩超過）', doubleBounce: 'DOUBLE BOUNCE（連続バウンス）', tackle: 'FOUL TACKLE（反則タックル）',
  shortKickout: 'SHORT KICKOUT（40mアークの内側で味方が接触）', keeperPass: 'BACK PASS TO GK（GKへの戻し）', squareBall: 'SQUARE BALL（スクエアボール）',
  numbersBack: '4v3 BREACH（自陣の人数不足）', numbersFront: '4v3 BREACH（敵陣の人数不足）', delay: 'DELAYING（再開の妨害）'
};

class RuleEngine {
  constructor() { this.preset = CONFIG.rules.preset; this.hooterMode = null; this.size = CONFIG.match.size; this.reset(); }
  /** 今のプリセットで有効な規則 */
  get on() { return CONFIG.rules.presets[this.preset]; }
  /** 時間切れの終わり方。hooterMode が空ならプリセットの値 */
  get hooter() { return this.hooterMode || this.on.hooter; }
  /** プレーが止まるたびに呼ぶ */
  reset() { this.lastTouch = null; this.flight = null; this.early = new Set(); this.ballInSquare = false; this.numbersT = { home: 0, away: 0 }; }

  /* ----- 位置 ----- */
  /** side 側のゴールラインから見た長方形の中か */
  static inRect(x, y, side, rect, margin = 0) { return x * side > CONFIG.pitch.hx - rect.depth - margin && Math.abs(y) < rect.width / 2 + margin; }
  static goalDist(x, y, side) { return Math.hypot(CONFIG.pitch.hx - x * side, y); }

  /* ----- ボールの記録 ----- */
  /** 選手がボールを放した。kind = 'kick' | 'handpass' | 'loose' */
  release(p, kind, x, y, dir, setPiece) {
    this.lastTouch = p;
    this.flight = {
      team: p.team, player: p, kind, x, y, setPiece: setPiece || null, own: false, opp: false, bounced: false,
      two: ScoreJudge.zone(x, y, dir[p.team]).two,                                          // 蹴った瞬間に 40m アーク上か外側
      outside45: x * dir[p.team] < CONFIG.pitch.hx - CONFIG.rules.markLine,                 // 敵陣 45m ラインの外から
      inOwnRect: RuleEngine.inRect(x, y, -dir[p.team], CONFIG.pitch.largeRect),
      kickout: setPiece === 'KICKOUT', cleared: false
    };
  }
  /** 捕球・ブロック・セーブなど、ボールに触れた */
  touch(p) {
    const f = this.flight; this.lastTouch = p; if (!f) return;
    if (p.team !== f.team) f.opp = true; else if (p !== f.player) f.own = true;
  }
  bounce() { if (this.flight) this.flight.bounced = true; }

  /** 物理の 1 ステップごとに、キックアウトの距離とスモールレクタングルへの先入りを追う */
  track(b, players, dir) {
    const f = this.flight, P = CONFIG.pitch;
    if (f && f.kickout && !f.cleared) {
      const side = -dir[f.team]; f.cleared = this.on.longKickout ? RuleEngine.goalDist(b.x, b.y, side) >= P.arcRadius : b.x * side < P.hx - 20.5;
    }
    if (Math.abs(b.x) < P.hx - 9) { if (this.early.size) this.early.clear(); this.ballInSquare = false; return; }
    const side = Math.sign(b.x), inside = RuleEngine.inRect(b.x, b.y, side, P.smallRect);
    if (inside && !this.ballInSquare) { this.early.clear(); for (const p of players) if (dir[p.team] === side && p !== b.carriedBy && RuleEngine.inRect(p.x, p.y, side, P.smallRect)) this.early.add(p); }
    if (!inside) this.early.clear();
    this.ballInSquare = inside;
  }

  /* ----- ラインと得点 ----- */
  /** 前の位置 → 今の位置で、ボール全体がラインを越えたか */
  crossing(px, py, pz, b) {
    const P = CONFIG.pitch, G = CONFIG.goal, r = b.r;
    for (const side of [1, -1]) {
      const a = px * side - P.hx - r, c = b.x * side - P.hx - r; if (a >= 0 || c < 0) continue;
      const t = a / (a - c), y = lerp(py, b.y, t), z = lerp(pz, b.z, t), x = side * P.hx;
      if (Math.abs(y) > P.hy + r) return { line: 'side', side, x: b.x, y };
      return { line: 'end', side, x, y, z, between: Math.abs(y) < G.width / 2, under: z < G.bar };
    }
    if (Math.abs(b.y) > P.hy + r && Math.abs(b.x) < P.hx) return { line: 'side', side: Math.sign(b.x) || 1, x: b.x, y: b.y };
    return null;
  }

  /**
   * ラインを越えたボールの扱い。戻り値 { type, team, points, side, x, y }
   * type: goal / point / twoPoint / wide / fortyFive / sideline。team = 得点または次のプレーを得るチーム
   */
  judgeOut(c, dir, carrier) {
    const f = this.flight, last = this.lastTouch ? this.lastTouch.team : 'home', attack = dir.home === c.side ? 'home' : 'away', defend = otherTeam(attack);
    if (c.line === 'side') return { type: 'sideline', team: otherTeam(last), side: c.side, x: c.x, y: c.y, points: 0 };
    if (c.between && !carrier && !(f && f.kickout && f.team === attack && !f.opp && !f.own)) {
      if (c.under && f && f.kind === 'handpass' && f.team === attack && !f.opp) return { type: 'wide', team: defend, side: c.side, x: c.x, y: c.y, points: 0, handpass: true };   // ハンドパスはゴールにならない
      if (c.under) return { type: 'goal', team: attack, side: c.side, x: c.x, y: c.y, points: 3 };
      const two = this.on.twoPointer && f && f.kind === 'kick' && f.team === attack && f.two && !f.own && !f.bounced && f.setPiece !== 'FORTY_FIVE' && f.setPiece !== 'SIDELINE';
      return { type: two ? 'twoPoint' : 'point', team: attack, side: c.side, x: c.x, y: c.y, points: two ? 2 : 1 };
    }
    if (last === defend) return { type: 'fortyFive', team: attack, side: c.side, x: c.x, y: c.y, points: 0 };
    return { type: 'wide', team: defend, side: c.side, x: c.x, y: c.y, points: 0, carried: !!carrier && c.between };
  }

  /* ----- 捕球の瞬間 ----- */
  /** 戻り値 { foul } | { mark: 'kickout' | 'forward' } | null。touch() より前に呼ぶ */
  judgeCatch(p, b, dir) {
    const f = this.flight, d = dir[p.team], P = CONFIG.pitch, R = CONFIG.rules;
    if (this.early.has(p) && this.ballInSquare && (!f || f.team === p.team)) return { foul: 'squareBall' };
    if (!f || f.player === p) return null;
    if (f.kickout && f.team === p.team && !f.cleared && !f.opp) return { foul: 'shortKickout' };
    if (this.on.keeperPass && p.isKeeper && f.team === p.team && !f.opp && f.kind !== 'loose' && !(f.inOwnRect && RuleEngine.inRect(p.x, p.y, -d, P.largeRect)) && p.x * d < 0) return { foul: 'keeperPass' };
    if (f.kind !== 'kick' || f.bounced || f.own || f.opp || b.onGround) return null;                       // マークは、蹴られてから誰にも触れず、弾んでもいないボールだけ
    if (f.kickout) return RuleEngine.goalDist(b.x, b.y, -dir[f.team]) >= (this.on.longKickout ? P.arcRadius : R.markLine) ? { mark: 'kickout' } : null;
    if (f.team === p.team && !f.setPiece && f.outside45 && p.x * d >= P.hx - R.markCatch) return { mark: 'forward' };
    return null;
  }

  /* ----- 4v3 ----- */
  /** 残すべき人数。退場者がいるチームは、その人数だけ自陣の数を減らす */
  required(count) { const R = CONFIG.rules, short = Math.max(0, this.size - count); return { back: Math.max(2, R.minBack[this.size] - short), front: Math.max(1, R.minFront[this.size] - Math.max(0, short - 1)) }; }
  static halves(players, d) { let back = 0, front = 0; for (const p of players) if (p.x * d <= 0.4) { back++; if (p.x * d >= -0.4 && !p.isKeeper) front++; } else if (!p.isKeeper) front++; return { back, front }; }
  /** 違反が続き、人数の余っている側にボールがある (= プレーに関与している) ときだけ反則にする */
  numbers(dt, teams, b, dir) {
    if (!this.on.numbers) return null;
    for (const team of ['home', 'away']) {
      const list = teams[team], h = RuleEngine.halves(list, dir[team]), need = this.required(list.length), own = b.x * dir[team] < 0;
      const kind = h.front < need.front && own ? 'numbersFront' : h.back < need.back && !own ? 'numbersBack' : null;
      this.numbersT[team] = kind ? this.numbersT[team] + dt : 0;
      if (this.numbersT[team] >= CONFIG.rules.numbersGrace) { this.numbersT[team] = 0; return { foul: kind, team }; }
    }
    return null;
  }

  /* ----- タックル ----- */
  /** 後ろからの接触ほど反則になりやすい。win = 反則でないときにボールを奪える確率 */
  judgeTackle(t, v, win, discipline, rnd = Math.random) {
    if (v.protect) return { result: 'foul', foul: 'delay', card: this.on.advance ? null : 'black' };   // 再開直後の妨害。2026年は 50m 前進、クラシックはブラックカード
    const T = CONFIG.rules.tackle, dx = v.x - t.x, dy = v.y - t.y, d = Math.hypot(dx, dy) || 1, behind = (dx * Math.cos(v.facingAngle) + dy * Math.sin(v.facingAngle)) / d > T.behind;
    if (rnd() < (behind ? T.foulBehind : T.foulFront) * (1.35 - discipline * 0.6)) {
      const r = rnd(), fast = behind && v.speed > T.cynicalSpeed; t.fouls++;
      const card = fast && r < T.black ? 'black' : r < T.yellow || t.fouls >= T.persistent ? 'yellow' : null; if (card === 'yellow') t.fouls = 0;
      return { result: 'foul', foul: 'tackle', card };
    }
    return { result: rnd() < win ? 'win' : 'miss' };
  }
  /** 反則の場所と種類から、再開の方法を決める */
  restartFor(foul, offender, x, y, dir) {
    const P = CONFIG.pitch, own = -dir[offender], side = dir[offender];                       // own = 反則した側が守るゴールの向き
    if (foul === 'numbersBack' || foul === 'numbersFront') return { type: 'FREE_KICK', x: own * (P.hx - 20), y: 0 };
    if ((foul === 'tackle' || foul === 'delay') && RuleEngine.inRect(x, y, own, P.largeRect)) return { type: 'PENALTY', x: own * (P.hx - P.penaltySpot), y: 0 };
    let fx = x; if (fx * own > P.hx - CONFIG.rules.freeMin) fx = own * (P.hx - CONFIG.rules.freeMin);   // 攻撃側のフリーキックは 13m ラインより前では蹴らない
    if (fx * side > P.hx - 5) fx = side * (P.hx - 5);
    return { type: 'FREE_KICK', x: clamp(fx, -P.hx + 5, P.hx - 5), y: clamp(y, -P.hy + 1, P.hy - 1) };
  }
}

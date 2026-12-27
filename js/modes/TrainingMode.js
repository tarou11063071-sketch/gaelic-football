'use strict';
/* ---------------------------------------------------------------------
   TrainingMode  (トレーニング)
     free    : 味方 3 人とのフリー練習。相手は なし / GK のみ / ディフェンダー 3 人と GK
     combo   : ソロとバウンスを、反則せずに何回続けられるか
     target  : 40m アークの外から 10 本。ゴールの上の的に当てると加点
     kickout : 20m ラインから 10 本。アークの外の的へ、どれだけ近くに落とせるか
   反則や得点のあとも止まらず、すぐ続けられる。記録は SettingsStorage に残す。
   --------------------------------------------------------------------- */
const DRILLS = {
  free: { title: 'FREE PRACTICE', name: 'フリー練習' }, combo: { title: 'SOLO & BOUNCE COMBO', name: 'ソロ＆バウンス連続記録' },
  target: { title: '2PT TARGET', name: '40mアーク 2ポイントの的当て' }, kickout: { title: 'LONG KICKOUT', name: 'ロングキックアウト' }
};

class TrainingMode extends MatchManager {
  constructor(engine, rules, tv) { super(engine, rules, tv); this.full = false; this.drill = 'free'; this.foes = 'gk'; this.autoTake = Infinity; this.rings = [{ y: -1.9, z: 4.6, r: 1.0 }, { y: 1.9, z: 4.6, r: 1.0 }, { y: 0, z: 7.6, r: 0.9 }]; }
  get shooting() { return this.drill === 'target' || this.drill === 'kickout'; }
  /** 決まった場所から蹴る練習では、全員の立ち位置を固定する */
  get scripted() { return this.shooting; }

  rosters() {
    const P = (number, role, x, y) => ({ number, role, x, y, lookIndex: number - 1 }), mates = this.drill === 'free' ? [P(8, 'MF', 14, -12), P(13, 'FF', 44, -14), P(15, 'FF', 44, 14)] : [];
    const home = this.drill === 'kickout' ? [P(1, 'GK', -50, 0)] : [P(14, 'HF', this.drill === 'combo' ? -30 : 27, 0), ...mates], gk = this.foes === 'none' ? [] : [P(1, 'GK', -66, 0)], df = this.foes === 'defenders' ? [P(3, 'FB', -48, 0), P(2, 'FB', -44, -13), P(6, 'HB', -36, 8)] : [];
    return { home, away: [...gk, ...df] };
  }

  start() {
    const e = this.e; this.active = true; this.resetNumbers(); this.combo = 0; this.bestNow = 0; this.shots = 0; this.points = 0; this.wait = 0; this.waiting = null; this.target = null; this.land = null; this.flag = 0; this.lastSpot = null; this.isBest = false;
    e.setSide(1); e.buildTeams(this.rosters()); this.tv.hideCard(); this.tv.hideBanner(); this.place(); this.tv.prompt('');
    this.tv.banner(DRILLS[this.drill].title, DRILLS[this.drill].name, 'info', 1.8); if (this.shooting) this.nextShot(); else this.restartFrom(e.home[0].home);
  }
  /** 全員を最初の位置へ */
  place() { const e = this.e; for (const p of e.players) { const d = e.dir[p.team]; p.reset(p.home.x * d, p.home.y, d > 0 ? 0 : Math.PI); } }
  /** やり直し (R) */
  reset() { if (this.state === 'FULLTIME') { this.e.cardAction(0); return; } this.start(); }
  /** 操作選手にボールを持たせて再開する */
  restartFrom(q) {
    const e = this.e, p = e.home.includes(e.active) ? e.active : e.home[0]; e.dropAll(); e.clearGoals(); this.rules.reset(); this.flag = 0; this.wait = 0; this.sp = null; p.reset(clamp(q.x, -66, 66), clamp(q.y, -39, 39), Math.atan2(-q.y, CONFIG.pitch.hx - q.x)); p.give(e.ball); this.setState('PLAYING'); e.phase = 'flight'; e.shotLive = false; Player.separate(e.players);
  }

  /* ----- 決まった場所からのキック ----- */
  nextShot() {
    const e = this.e, P = CONFIG.pitch, p = e.home[0]; e.dropAll(); e.clearGoals(); this.rules.reset(); this.flag = 0; this.land = null; this.wait = 0; let x, y;
    if (this.drill === 'kickout') { const a = (Math.random() - 0.5) * 1.2, R = 44 + Math.random() * 13; this.target = { x: -P.hx + Math.cos(a) * R, y: Math.sin(a) * R }; x = 20 - P.hx; y = 0; }
    else { const a = (Math.random() - 0.5) * 1.3, R = 41 + Math.random() * 4; x = P.hx - Math.cos(a) * R; y = Math.sin(a) * R; }
    const f = this.drill === 'kickout' ? 0 : Math.atan2(-y, P.hx - x); p.reset(x - Math.cos(f) * 0.95, y - Math.sin(f) * 0.95, f); this.setPiece(this.drill === 'kickout' ? 'KICKOUT' : 'FREE_KICK', 'home', x, y, { delay: 0.1, taker: p }); e.ball.place(x, y); e.camera.update(0, e.focus(), true);
  }
  promptFor() { return this.drill === 'kickout' ? `<b>ロングキックアウト</b> 方向キーで狙い、${this.e.assist.simple ? '' : keyCap('kick') + ' '}${keyCap('high')} 長押しの長さで距離を合わせる` : `<b>2ポイントの的当て</b> 方向キーで狙い、${keyCap('high')} 長押しで高く蹴る`; }
  get canGo() { return false; }
  score10(points, title, sub, kind) {
    if (this.wait > 0) return; this.shots++; this.points += points; this.tv.prompt(''); this.tv.banner(title, sub, kind, 1.7); this.wait = 1.9; this.waiting = () => this.shots >= 10 ? this.finish() : this.nextShot(); if (points) { this.e.pitch.cheer = Math.max(this.e.pitch.cheer, points / 6); this.e.sound.playCheer(Math.min(1, points / 6)); }
  }
  finish() { const e = this.e; this.isBest = e.store.record(this.drill === 'target' ? 'targetBest' : 'kickoutBest', this.points); e.dropAll(); e.phase = 'dead'; this.sp = null; this.setState('FULLTIME'); this.tv.showCard('full', this); e.sound.playWhistle('long'); }

  update(dt) {
    if (!this.active || this.state === 'FULLTIME') return; this.t += dt; const e = this.e, b = e.ball;
    if (this.wait > 0) { if ((this.wait -= dt) <= 0) { const f = this.waiting; this.waiting = null; if (f) f(); } return; }
    if (this.sp) { this.updateSetPiece(dt); return; }
    if (this.shooting) { if (b.carriedBy) this.missed('GK がキャッチ'); else if (this.drill === 'target' && (b.speed < 0.6 || this.t > 7)) this.missed('枠に届かなかった'); return; }
    if (b.carriedBy && b.carriedBy.team === 'away') { this.pause('TURNOVER', '相手に渡った', 1.4); return; }
    if (this.drill === 'combo' && !e.active.ball) { this.breakCombo('ボールを手放した'); this.wait = 0.9; this.waiting = () => this.restartFrom(e.active); }
  }
  missed(sub) { this.score10(0, 'MISS', sub, 'wide'); }
  /** 少し間を置いて、その場から再開する */
  pause(title, sub, sec, spot, kind) { this.tv.banner(title, sub, kind || 'info', sec); this.breakCombo(); const q = spot || this.lastSpot || this.e.active; const at = { x: q.x, y: q.y }; this.e.phase = 'dead'; this.setState('RESET'); this.wait = sec; this.waiting = () => { this.place(); this.restartFrom(at); }; }

  /* ----- 連続記録 ----- */
  onTouch(p, type) {
    if (this.drill !== 'combo' || p !== this.e.active || (p.action && p.action.foul)) return; if (p.speed < 2) { if (this.combo === 0) this.tv.prompt('<b>連続記録</b> 走りながらのソロとバウンスだけを数えます'); return; }
    this.combo++; this.tv.prompt(''); this.bestNow = Math.max(this.bestNow, this.combo); if (this.e.store.record('comboBest', this.combo)) this.isBest = true; if (this.combo % 10 === 0) this.tv.banner(`${this.combo} COMBO`, type === 'solo' ? 'ソロ' : 'バウンス', 'two', 1);
  }
  breakCombo(why) { if (this.drill === 'combo' && this.combo > 2 && why) this.tv.banner(`${this.combo} COMBO`, why, 'info', 1.4); this.combo = 0; }

  /* ----- 出来事の受け口 ----- */
  onRelease(p, kind, launch) { super.onRelease(p, kind, launch); this.setState('PLAYING'); if (kind === 'kick') this.lastSpot = { x: p.x, y: p.y }; }
  onCatch(p) { if (this.wait > 0) return; this.rules.touch(p); if (this.shooting) this.missed('GK がキャッチ'); }
  onBounce(b) {
    if (this.drill !== 'kickout' || this.state !== 'PLAYING' || this.wait > 0 || this.sp) return; const d = Math.hypot(b.x - this.target.x, b.y - this.target.y), pts = d < 2.5 ? 5 : d < 5.5 ? 3 : d < 9 ? 1 : 0; this.land = { x: b.x, y: b.y };
    const inside = RuleEngine.goalDist(b.x, b.y, -1) < CONFIG.pitch.arcRadius; this.score10(pts, pts ? `${pts} PTS` : inside ? 'SHORT' : 'OFF TARGET', `的の中心から ${d.toFixed(1)}m${inside ? '。アークを越えていない' : ''}`, pts >= 5 ? 'goal' : pts ? 'two' : 'wide');
  }
  onOut(c, carrier) {
    if (this.wait > 0 || !this.live) return; const e = this.e, end = c.line === 'end'; e.phase = 'dead';
    if (this.drill === 'kickout') { this.missed('ラインの外へ出た'); return; }
    if (this.drill === 'target') {
      if (!end || c.side !== 1 || !c.between || c.under) { if (end) e.signal(c.side, 'wide'); this.missed(c.between && c.under ? 'クロスバーの下' : '枠の外'); return; }
      const hit = this.rings.some(r => Math.hypot(c.y - r.y, c.z - r.z) < r.r + 0.1); e.signal(1, 'twoPoint'); this.score10(hit ? 5 : 2, hit ? 'BULLSEYE! (5 PTS)' : '2-POINTER!', hit ? '的に命中' : 'クロスバーの上を通過', hit ? 'goal' : 'two'); return;
    }
    if (!end || carrier) { this.pause(end ? 'OUT OF PLAY' : 'SIDELINE', 'ラインの外', 1.3, { x: clamp(c.x, -62, 62), y: clamp(c.y, -36, 36) }, 'wide'); return; }
    const r = this.rules.judgeOut(c, e.dir, carrier), N = { goal: ['GOAL! (3 PTS)', '緑の旗', 'goal'], twoPoint: ['2-POINTER! (40m ARC)', 'オレンジの旗', 'two'], point: ['POINT! (1 PT)', '白の旗', 'point'] }[r.type] || ['WIDE', '枠の外', 'wide'];
    e.signal(c.side, r.points ? r.type : 'wide'); this.points += r.points; if (r.points) { e.pitch.cheer = Math.max(e.pitch.cheer, r.points / 3); e.sound.playCheer(r.points / 3); } this.pause(N[0], N[1], 2.4, null, N[2]); this.flag = c.side;
  }
  /** 反則は警告だけ。歩数を戻して、そのまま続ける */
  foul(f) {
    if (this.wait > 0 || !this.live) return; const human = f.player && f.player.team === 'home'; this.e.sound.playWhistle('short'); this.tv.banner(human ? 'FOUL' : 'FREE KICK', MATCH_FOULS[f.type] || '', 'foul', 1.4); if (human) { this.breakCombo(); if (f.player.ball) f.player.clearSteps(); } if (f.victim) f.victim.stunTimer = 0;
  }

  /* ----- 表示 ----- */
  score() { return { g: 0, p: this.points || 0, total: this.points || 0 }; }
  scoreText(team) { return team === 'home' ? String(this.drill === 'combo' ? this.combo : this.points || 0) : '-'; }
  totalText() { return ''; }
  clockView() { return { half: 'TRAINING', text: this.shooting ? `${Math.min((this.shots || 0) + 1, 10)}/10` : this.drill === 'combo' ? `x${this.combo || 0}` : 'FREE', late: false }; }
  get signalSide() { return this.flag && this.wait > 0 && this.wait < 2 ? this.flag : 0; }
  get viewNear() { return this.drill === 'target' ? 20 : 0; }
  hud() {
    const R = this.e.store.data.records, D = DRILLS[this.drill], rows = this.drill === 'combo' ? [['連続', this.combo], ['今回の最高', this.bestNow], ['自己ベスト', R.comboBest]] : this.drill === 'free' ? [['得点', this.points]] : [['本数', `${this.shots} / 10`], ['得点', this.points], ['自己ベスト', this.drill === 'target' ? R.targetBest : R.kickoutBest]];
    return { title: D.name, rows };
  }
  summary() { const best = this.drill === 'target' ? this.e.store.data.records.targetBest : this.e.store.data.records.kickoutBest; return { title: DRILLS[this.drill].title, sub: this.isBest ? '自己ベスト更新' : '10 本終了', big: `${this.points} 点`, rows: [['自己ベスト', best + ' 点', '']] }; }

  /** 地面の的 */
  drawGround(br, time) {
    if (this.drill !== 'kickout' || !this.target) return; const t = this.target, v = this.e.playerView, k = 0.75 + 0.25 * Math.sin(time * 4);
    v.band(br, t.x, t.y, 8.7, 9, 0, TAU, 'rgba(255,255,255,.55)'); v.band(br, t.x, t.y, 5.1, 5.5, 0, TAU, `rgba(${HUD.cyan},.75)`); v.band(br, t.x, t.y, 0, 2.5, 0, TAU, `rgba(${HUD.amber},${(k * 0.55).toFixed(2)})`); v.band(br, t.x, t.y, 2.3, 2.6, 0, TAU, `rgba(${HUD.amber},.95)`);
    if (this.land) v.band(br, this.land.x, this.land.y, 0, 0.55, 0, TAU, 'rgba(255,255,255,.95)');
  }
  /** ゴールの上の的 */
  drawAir(br, time) {
    const { ctx, cam } = br, a = {}; if (this.drill === 'kickout' && this.target && cam.project(this.target.x, this.target.y, 7 + Math.sin(time * 3) * 0.4, a)) { const s = clamp(a.s * 0.9, 7, 16); ctx.fillStyle = `rgba(${HUD.amber},.95)`; ctx.beginPath(); ctx.moveTo(a.x - s, a.y - s); ctx.lineTo(a.x + s, a.y - s); ctx.lineTo(a.x, a.y + s * 0.6); ctx.fill(); }
    if (this.drill !== 'target') return; const X = CONFIG.pitch.hx;
    for (const r of this.rings) for (const [k, w, col] of [[1, 3, HUD.amber], [0.55, 2, '255,255,255']]) { ctx.beginPath(); for (let i = 0; i <= 28; i++) { const t = i / 28 * TAU; if (!cam.project(X, r.y + Math.cos(t) * r.r * k, r.z + Math.sin(t) * r.r * k, a)) return; i ? ctx.lineTo(a.x, a.y) : ctx.moveTo(a.x, a.y); } ctx.strokeStyle = `rgba(${col},.92)`; ctx.lineWidth = clamp(a.s * 0.06, 1.2, w); ctx.stroke(); }
  }
}

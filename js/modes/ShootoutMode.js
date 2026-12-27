'use strict';
/* ---------------------------------------------------------------------
   ShootoutMode  (交互に蹴り合う 5 本勝負)
   奇数本目 = 11m ペナルティ (ゴール 3 点、バーの上は 1 点)、偶数本目 = 40m アークの外から (枠を通れば 2 点)。
   5 本で並んだら、同じ順番で 1 本ずつのサドンデス。
   置いたボールの蹴り方・GK の動き・狙いの操作は、MatchManager と AI のものをそのまま使う。
   相手が蹴る番では、ホームの GK を動かして横っ飛びで止める。
   --------------------------------------------------------------------- */
class ShootoutMode extends MatchManager {
  constructor(engine, rules, tv) { super(engine, rules, tv); this.full = false; this.scripted = true; this.decider = false; this.autoTake = 20; }
  get kinds() { return ['PEN', 'ARC']; }
  kindOf(n) { return this.kinds[n % 2]; }
  worth(n) { return this.kindOf(n) === 'PEN' ? 3 : 2; }

  /** 1 チーム 6 人: GK と、順番に蹴る 5 人 */
  rosters() { const make = s => [{ number: 1, role: 'GK', x: -66, y: 0, lookIndex: 0 }, ...[14, 13, 15, 11, 10].map((number, i) => ({ number, role: 'FF', x: 24, y: s * (13 + i * 3.4), lookIndex: number - 1 }))]; return { home: make(-1), away: make(1) }; }

  start() {
    const e = this.e; this.active = true; this.resetNumbers(); this.kicks = { home: [], away: [] }; this.turn = 'home'; this.wait = 0; this.done = null; e.setSide(1); e.buildTeams(this.rosters()); this.tv.hideCard(); this.tv.hideBanner();
    for (const t of ['home', 'away']) e[t].forEach((p, i) => { const q = this.bench(t, i); p.reset(q.x, q.y, 0); }); this.next();
  }
  /** 蹴らない選手の待つ場所。どちらの番でも右のゴールを使う */
  bench(team, i) { const s = team === 'home' ? -1 : 1; return i === 0 ? { x: 64, y: s * 13.5 } : { x: 46, y: s * (16.5 + i * 3.2) }; }
  spot(n) { if (this.kindOf(n) === 'PEN') return { x: CONFIG.pitch.hx - CONFIG.pitch.penaltySpot, y: 0 }; const a = [0.30, -0.42, 0, 0.42, -0.30][(n >> 1) % 5], R = 41.4; return { x: CONFIG.pitch.hx - Math.cos(a) * R, y: Math.sin(a) * R }; }

  next() {
    const e = this.e, t = this.turn, n = this.kicks[t].length, foe = otherTeam(t); this.n = n; this.kind = this.kindOf(n); e.setSide(t === 'home' ? 1 : -1); e.dropAll(); e.clearGoals(); this.rules.reset();
    this.keeper = e[foe][0]; this.kicker = e[t][1 + n % 5]; this.keeper.isKeeper = true; const q = this.spot(n), a = Math.atan2(-q.y, CONFIG.pitch.hx - q.x); this.kicker.reset(q.x - Math.cos(a) * 3.2, q.y - Math.sin(a) * 3.2, a); this.keeper.reset(CONFIG.pitch.hx - 0.15, 0, Math.PI);
    e[t].forEach((p, i) => { if (p !== this.kicker) { const b = this.bench(t, i); p.reset(b.x, b.y, 0); } }); e[foe].forEach((p, i) => { if (p !== this.keeper) { const b = this.bench(foe, i); p.reset(b.x, b.y, 0); } });
    this.setPiece(this.kind === 'PEN' ? 'PENALTY' : 'FREE_KICK', t, q.x, q.y, { delay: 0.35, taker: this.kicker }); this.sp.wait = 1.5 + Math.random() * 0.5; this.sp.corner = Math.random() < 0.5 ? 1 : -1; if (t === 'away') e.control(this.keeper);
    e.ball.place(q.x, q.y); e.camera.update(0, e.focus(), true);                    // 1 本ごとに、中継のように画面を切り替える
    this.tv.banner(n >= 5 ? 'SUDDEN DEATH' : `${CONFIG.teams[t].abbr} - KICK ${n + 1}`, this.kind === 'PEN' ? '11m ペナルティ。ゴールで 3 点、バーの上は 1 点' : '40m アークの外から。枠を通れば 2 点', this.kind === 'PEN' ? 'info' : 'two', 1.7);
  }
  promptFor() {
    if (this.e.assist.simple) return this.kind === 'PEN' ? `<b>ペナルティ</b> 方向キーで狙い、${keyCap('high')} を短く押すとゴール、長く押すとバーの上` : `<b>2ポイントキック</b> ${keyCap('high')} を押し、矢印の目印で離すと正確に蹴る`;
    return this.kind === 'PEN' ? `<b>ペナルティ</b> 方向キーで狙い、${keyCap('kick')} 長押しで低く、${keyCap('high')} 長押しで高く蹴る` : `<b>2ポイントキック</b> 方向キーで狙い、${keyCap('high')} を長く押して高く蹴る`;
  }
  get canGo() { return false; }
  canTouch(p) { return p === this.keeper; }
  spotFor(p) { if (p === this.keeper || p === this.kicker) return null; const i = this.e[p.team].indexOf(p), q = this.bench(p.team, i); return { x: q.x, y: q.y, u: 0.6 }; }

  update(dt) {
    if (!this.active) return; this.t += dt; const e = this.e, b = e.ball; if (this.state === 'FULLTIME') return;
    if (this.wait > 0) { if ((this.wait -= dt) <= 0) this.after(); return; }
    if (this.keeper === e.active && e.humanControls(this.keeper) && !this.keeper.action) { const k = this.keeper; k.x = clamp(k.x, CONFIG.pitch.hx - 1.6, CONFIG.pitch.hx - 0.1); k.y = clamp(k.y, -2.4, 2.4); }
    if (this.sp) {
      const sp = this.sp; this.updateSetPiece(dt); if (!this.sp) return;
      if (sp.ready && !e.humanControls(sp.taker) && this.kind === 'PEN' && sp.readyT > sp.wait - 0.75) { const a = Math.atan2(sp.corner * 2.6 - sp.y, CONFIG.pitch.hx - sp.x); sp.lean = { x: Math.cos(a), y: Math.sin(a), dash: false }; }   // 蹴る少し前に、狙う側へ体が向く。GK はこれを読む
      if (sp.ready && e.active === this.keeper && !e.autoPlay) this.tv.prompt(`<b>GK</b> ${this.kind === 'PEN' ? `キッカーの向きを読み、方向キー + ${keyCap('tackle')} で横っ飛び` : '相手の 2 ポイントキック。枠の下に来たら止められる'}`); return;
    }
    const stop = b.carriedBy || b.speed < 0.7 || this.t > 5.5 || (b.vx < 1 && b.x < CONFIG.pitch.hx - 14 && this.t > 0.6); if (stop) { if (this.rules.lastTouch === this.keeper) this.settle(0, 'SAVED!', `${CONFIG.teams[this.keeper.team].abbr} の GK が止めた`, 'info'); else this.settle(0, 'NO SCORE', '枠に届かなかった'); }
  }
  /** 1 本の結果を記録する */
  settle(points, title, sub, kind) {
    if (this.wait > 0 || this.done) return; const t = this.turn; this.kicks[t].push(points); this.tv.prompt(''); this.tv.banner(title, sub, kind || 'wide', 1.7); this.wait = 1.9; this.e.shotLive = false;
    if (points) { this.tv.bump(t); this.e.pitch.cheer = Math.max(this.e.pitch.cheer, points / 3); this.e.sound.playCheer(points / 3); }
  }
  after() {
    this.turn = this.kicks.home.length > this.kicks.away.length ? 'away' : 'home'; this.done = this.decided(); if (!this.done) { this.next(); return; }
    const e = this.e, R = e.store.data.records; e.dropAll(); e.phase = 'dead'; this.setState('FULLTIME'); this.sp = null; this.tv.showCard('full', this); e.sound.playWhistle('long'); if (e.style === 'watch' || this.decider) return;
    e.store.record('shootoutBest', this.score('home').total); if (this.done === 'home') { R.shootoutWins++; e.store.save(); }
  }
  /** 勝負が決まったら勝者。残りを全部決めても届かないときも決まり */
  decided() {
    const K = this.kicks, s = { home: this.score('home').total, away: this.score('away').total }, left = t => { let v = 0; for (let i = K[t].length; i < 5; i++) v += this.worth(i); return v; };
    if (K.home.length >= 5 && K.away.length >= 5) return K.home.length === K.away.length && s.home !== s.away ? s.home > s.away ? 'home' : 'away' : null;
    return s.home > s.away + left('away') ? 'home' : s.away > s.home + left('home') ? 'away' : null;
  }

  /* ----- 出来事の受け口 ----- */
  onRelease(p, kind, launch) { super.onRelease(p, kind, launch); if (kind === 'kick' && this.rules.flight) this.rules.flight.shot = true; this.setState('PLAYING'); }
  onOut(c) {
    if (this.wait > 0 || this.state !== 'PLAYING') return; const e = this.e, who = CONFIG.teams[this.turn].abbr; e.phase = 'dead';
    if (c.line === 'end' && c.side === 1 && c.between) { const pts = this.kind === 'ARC' ? 2 : c.under ? 3 : 1; e.signal(1, pts === 3 ? 'goal' : pts === 2 ? 'twoPoint' : 'point'); this.settle(pts, pts === 3 ? 'GOAL! (3 PTS)' : pts === 2 ? '2-POINTER!' : 'OVER THE BAR (1 PT)', `${who} が ${pts} 点`, pts === 3 ? 'goal' : pts === 2 ? 'two' : 'point'); }
    else if (this.rules.lastTouch === this.keeper) this.settle(0, 'SAVED!', `${CONFIG.teams[this.keeper.team].abbr} の GK が弾いた`, 'info');
    else { if (c.line === 'end') e.signal(c.side, 'wide'); this.settle(0, 'WIDE', `${who} は枠を外した`); }
  }
  onCatch(p) { this.rules.touch(p); this.settle(0, 'SAVED!', `${CONFIG.teams[p.team].abbr} の GK が止めた`, 'info'); }
  foul() {}

  /* ----- 表示 ----- */
  score(team) { const total = ((this.kicks && this.kicks[team]) || []).reduce((a, v) => a + v, 0); return { g: 0, p: total, total }; }
  scoreText(team) { return String(this.score(team).total); }
  totalText() { return ''; }
  clockView() { return { half: this.n >= 5 ? 'SD' : `${Math.min(this.n + 1, 5)}/5`, text: this.state === 'FULLTIME' ? 'END' : this.kind === 'PEN' ? '11m PEN' : '40m ARC', late: this.n >= 5 }; }
  get signalSide() { return 0; }
  get viewSide() { return 1; }
  get viewNear() { return this.kind === 'PEN' ? 13 : 20; }
  hud() {
    const n = Math.max(5, this.kicks.home.length, this.kicks.away.length + (this.turn === 'away' ? 1 : 0)), from = Math.max(0, n - 5), row = t => `<div class="kicks" style="--team:${CONFIG.teams[t].color}"><b>${CONFIG.teams[t].abbr}</b>${Array.from({ length: 5 }, (_, i) => { const k = from + i, v = this.kicks[t][k], now = this.turn === t && k === this.kicks[t].length && !this.done; return `<i class="${v === undefined ? now ? 'now' : '' : v ? 'in' : 'miss'}" title="${k + 1}本目">${v === undefined ? this.worth(k) : v || '-'}</i>`; }).join('')}</div>`;
    return { title: this.decider ? 'ペナルティ戦（同点決着）' : 'SHOOTOUT', rows: [], extra: row('home') + row('away') };
  }
  summary() {
    const T = CONFIG.teams, K = this.kicks, sum = (t, w) => K[t].filter((v, i) => this.kindOf(i) === w && v > 0).length, n = (t, w) => K[t].filter((v, i) => this.kindOf(i) === w).length, cell = w => ['home', 'away'].map(t => `${sum(t, w)} / ${n(t, w)}`);
    return { title: 'SHOOTOUT', sub: this.done ? `${T[this.done].name} の勝利` : '', rows: [['11m ペナルティ', ...cell('PEN')], ['40m アーク', ...cell('ARC')], ...(this.decider ? [] : [['自己ベスト', this.e.store.data.records.shootoutBest + ' 点', '']])] };
  }
}

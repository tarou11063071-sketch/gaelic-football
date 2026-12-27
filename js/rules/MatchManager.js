'use strict';
/* ---------------------------------------------------------------------
   MatchManager  (試合の進行)
   状態: THROW_IN → PLAYING → SCORE_CELEBRATION → KICKOUT → PLAYING …
         FREE_KICK / PENALTY / SIDELINE / FORTY_FIVE / MARK / HALFTIME / FULLTIME
   RuleEngine の判定を受け取り、得点・時計・カード・再開の配置へ反映する。
   時間・得点・スタッツはここだけが書き換える。
   シュートアウトとトレーニングは、このクラスを継いで進行だけを差し替える (js/modes/)。
   --------------------------------------------------------------------- */
class MatchManager {
  constructor(engine, rules, tv) {
    this.e = engine; this.rules = rules; this.tv = tv; this.halfMinutes = CONFIG.match.halfMinutes; this.active = false;
    this.full = true;                                      // 通常の試合か。false なら、チーム単位の AI と 4v3 を使わない
    this.autoTake = CONFIG.match.autoTake; this.lastPass = null;
    this.state = 'THROW_IN'; this.resetNumbers();
  }

  resetNumbers() {
    const side = () => ({ goals: 0, points: 0, twos: 0, shots: 0, wides: 0, possession: 0, fouls: 0, yellow: 0, black: 0, red: 0 });
    this.stats = { home: side(), away: side() }; this.subs = { home: 0, away: 0 }; this.half = 1; this.clock = 0; this.sp = null; this.offer = null; this.t = 0; this.finishing = null; this.lastKick = false; this.hooted = false; this.horned = false; this.overtime = 0; this.lastPass = null;
  }
  get halfLength() { return this.halfMinutes * 60; }
  get timeUp() { return this.clock >= this.halfLength; }
  get live() { return this.active && this.state === 'PLAYING' && !this.finishing; }
  /** GAA 形式: ゴール数と、ポイント数 (2 ポイントは 2 と数える)、合計 */
  score(team) { const s = this.stats[team], p = s.points + s.twos * 2; return { g: s.goals, p, total: s.goals * 3 + p }; }
  scoreText(team) { const s = this.score(team); return `${s.g}-${String(s.p).padStart(2, '0')}`; }
  totalText(team) { return `(${this.score(team).total})`; }

  /* ----- 画面とカメラが読む値。モードごとに差し替えられる ----- */
  /** スコアボードの時計 { half, text, late } */
  clockView() {
    const L = this.halfLength, on = this.rules.on, over = this.timeUp, clock = BroadcastUI.clockText;
    return { half: this.half === 1 ? '1ST' : '2ND', late: over || (on.countdown && L - this.clock <= 10), text: this.state === 'FULLTIME' ? 'FT' : this.state === 'HALFTIME' ? 'HT' : on.countdown ? over ? '+' + clock(this.clock - L) : clock(Math.ceil(L - this.clock)) : clock(this.clock + (this.half - 1) * L) };
  }
  /** 旗を振る審判を映すゴール (±1)。映さないときは 0 */
  get signalSide() { return this.state === 'SCORE_CELEBRATION' && this.t > 0.35 ? -this.e.dir[this.conceded] : 0; }
  /** 縦視点で画面の上に置く、攻める方向 */
  get viewSide() { return this.e.dir.home; }
  /** この選手がボールに触れてよいか */
  canTouch() { return true; }
  /** 決まった立ち位置がある選手の行き先。null なら AI に任せる */
  spotFor() { return null; }
  /** ソロとバウンスが成立した / ボールが弾んだ */
  onTouch() {}
  onBounce() {}
  /** ピッチの上に重ねる目印 */
  drawGround() {}
  drawAir() {}

  /* ----- 開始と区切り ----- */
  start() {
    this.active = true; this.resetNumbers(); this.e.setSide(1); this.e.buildTeams(); this.tv.hideCard(); this.tv.hideBanner(); this.throwIn();
  }
  stop() { this.active = false; this.sp = null; this.offer = null; this.finishing = null; this.tv.hideCard(); this.tv.hideBanner(); this.tv.prompt(''); }
  setState(s) { this.state = s; this.t = 0; }

  /** スローイン: 中盤の選手が中央に並び、審判が放り上げる */
  throwIn() {
    const e = this.e; this.sp = null; this.offer = null; this.finishing = null; this.lastKick = false; this.hooted = false; this.horned = false; this.overtime = 0; this.clock = 0; this.rules.reset(); this.setState('THROW_IN'); e.lineUp(); e.phase = 'idle';
    e.referee.reset(0, 0.9, -Math.PI / 2); e.referee.give(e.ball);
    this.tv.banner(this.half === 1 ? 'THROW-IN' : 'SECOND HALF', this.half === 1 ? 'スローインで試合開始' : '陣地を交代して後半開始', 'info', 1.6);
  }
  endHalf() {
    const e = this.e; this.finishing = null; this.sp = null; this.offer = null; this.tv.prompt(''); e.dropAll(); e.phase = 'dead'; e.pitch.cheer = Math.max(e.pitch.cheer, 0.5);
    if (this.half === 1) { this.setState('HALFTIME'); this.tv.banner('HALF TIME', '前半終了。陣地を交代します', 'info', 2.6); this.tv.showCard('half', this); }
    else { this.setState('FULLTIME'); this.tv.banner('FULL TIME', '試合終了', 'info', 3); if (e.style === 'pro') e.store.record('ratingBest', Math.round(e.active.rating * 10) / 10); this.tv.showCard('full', this); e.sound.playCheer(0.8); }
  }
  secondHalf() { if (this.state !== 'HALFTIME') return; this.half = 2; this.tv.hideCard(); this.restCarded(); this.e.setSide(-this.e.side); this.throwIn(); }
  /** CPU は後半の頭に、警告を受けた選手を最大 3 人まで下げる */
  restCarded() { for (const team of this.e.autoPlay ? ['home', 'away'] : ['away']) for (const p of [...this.e[team]].filter(q => q.cards > 0 && !q.isKeeper).slice(0, 3)) this.e.substitute(p); }

  /* ----- 毎フレーム ----- */
  update(dt) {
    if (!this.active) return; this.t += dt; const e = this.e, M = CONFIG.match;
    this.updateSinBin(dt);
    if (this.state === 'HALFTIME') { if (this.t >= M.halftime) this.secondHalf(); return; }
    if (this.state === 'FULLTIME') return;
    if (this.finishing !== null) { if ((this.finishing -= dt) <= 0) this.endHalf(); return; }

    if (this.state === 'THROW_IN') {
      if (this.t >= M.throwIn) {
        const b = e.ball, r = e.referee; r.loseBall(1); r.action = { type: 'throwup', t: 0, dur: 0.9 }; b.x = 0; b.y = 0; b.z = 1.6; b.release({ vx: (Math.random() - 0.5) * 1.6, vy: (Math.random() - 0.5) * 1.6, vz: 9.4, wx: 3, wy: 2, wz: 0 });
        this.rules.reset(); this.setState('PLAYING'); e.phase = 'flight'; e.sound.playWhistle('long');
      }
      return;
    }
    if (this.state === 'SCORE_CELEBRATION') {
      if (this.t >= M.celebration) { if (this.hooted) this.endHalf(); else this.setPiece('KICKOUT', this.conceded, 0, 0, { delay: 0 }); }
      return;
    }
    if (this.state !== 'PENALTY') this.tick(dt);
    if (this.finishing !== null) return;
    if (this.sp) { this.updateSetPiece(dt); return; }

    /* PLAYING */
    const b = e.ball, holder = b.carriedBy; if (holder && this.stats[holder.team]) this.stats[holder.team].possession += dt;
    if (this.offer) { this.offer.t -= dt; if (this.offer.t <= 0 || !this.offer.player.hasBall) this.offer = null; }
    const v = this.rules.numbers(dt, { home: e.home, away: e.away }, b, e.dir); if (v) this.foul({ type: v.foul, team: v.team, x: b.x, y: b.y });
    else if (!e.autoPlay) { const N = this.rules.required(e.home.length); this.tv.prompt(this.rules.numbersT.home > 0.5 ? `<b>4v3 注意</b> ${b.x * e.side < 0 ? `敵陣に ${N.front} 人` : `自陣に GK を含めて ${N.back} 人`}残っていないと反則になります` : ''); }
  }
  /** 時計。時間切れの終わり方は rules.hooter ('now' = ホーンで即終了 / 'dead' = ボールが止まるのを待つ) */
  tick(dt) {
    const was = this.timeUp, now = this.rules.hooter === 'now'; this.clock += dt; if (!this.timeUp) return;
    if (!was) {
      const flying = !this.sp && now && this.goalBound(); if (this.sp ? !this.canFinishWith(this.sp) : now && !flying) { this.hooter(); return; }
      if (now) this.soundHorn(); this.tv.banner('TIME UP', now ? 'このキックで終了' : 'ボールが止まった時点で終了', 'info', 1.8); if (this.sp || flying) this.lastKick = true;
    }
    if (this.sp) return; const b = this.e.ball, f = this.rules.flight;
    if (now && (b.carriedBy || (f && f.own) || b.speed < 0.4)) { this.hooter(); return; }     // 最後のキックが取られた、攻撃側が触れた、止まった
    if ((this.overtime += dt) > CONFIG.match.overtimeLimit) this.hooter();
  }
  /** 蹴られた (打たれた) ボールが、ゴールの近くへ向かって飛んでいるか */
  goalBound() {
    const f = this.rules.flight, b = this.e.ball; if (!f || f.kind === 'loose' || f.own || f.kickout || b.carriedBy) return false;
    const d = this.e.dir[f.team], G = CONFIG.pitch.hx * d; return b.vx * d > 2 && Math.abs(b.y + b.vy / b.vx * (G - b.x)) < 8 && Math.hypot(G - b.x, b.y) < 60;
  }
  soundHorn() { if (this.horned) return false; this.horned = true; this.e.sound.playHorn(); return true; }
  /** 時間切れのあとでも最後まで行うセットプレー: ペナルティと、ゴールを狙える位置のキック */
  canFinishWith(sp) { return sp.type === 'PENALTY' || (['FREE_KICK', 'FORTY_FIVE', 'MARK'].includes(sp.type) && RuleEngine.goalDist(sp.x, sp.y, this.e.dir[sp.team]) < 56); }
  /** ホーンを鳴らして、前半または後半を閉じる */
  hooter() {
    if (this.hooted) return; this.hooted = true; this.sp = null; this.offer = null; this.tv.prompt(''); this.e.phase = 'dead'; if (!this.soundHorn()) this.e.sound.playWhistle('long');
    if (this.state !== 'SCORE_CELEBRATION') this.finishing = 1.4;
  }
  /** ボールが止まった。時間切れなら終了して true を返す */
  deadBall() { if (!this.timeUp) return false; this.hooter(); return true; }

  /* ----- セットプレー ----- */
  setPiece(type, team, x, y, o = {}) {
    const e = this.e, P = CONFIG.pitch, d = e.dir[team];
    if (type === 'KICKOUT') { x = -d * (P.hx - 20); y = 0; } else if (type === 'FORTY_FIVE') { x = d * (P.hx - 45); y = clamp(y, -P.hy + 4, P.hy - 4); }
    this.sp = { type, team, x, y, t: 0, delay: o.delay === undefined ? CONFIG.match.delay.foul : o.delay, taker: null, victim: o.taker || null, placed: false, ready: false, readyT: 0, wait: lerp(...CONFIG.match.cpuWait, Math.random()), solo: false };
    this.offer = null; this.setState(type); e.phase = 'dead'; e.receiver = null; const h = e.ball.carriedBy; if (h && h.team !== team) { h.loseBall(0.5); h.action = null; e.ball.release({ vx: h.vx * 0.4, vy: h.vy * 0.4, vz: 0.5, wx: 0, wy: 0, wz: 0 }); }   // 反則した側はボールを放す
    e.shotLive = false; e.cancelCharges();
    if (this.timeUp) this.lastKick = true;
    this.pickTaker();
  }
  /** 蹴る選手。キックアウトは GK、45 とペナルティは前線の選手、ほかは最も近い選手 */
  pickTaker() {
    const sp = this.sp, e = this.e, list = e[sp.team], near = l => l.reduce((a, p) => Math.hypot(p.x - sp.x, p.y - sp.y) < Math.hypot(a.x - sp.x, a.y - sp.y) ? p : a), field = list.filter(p => !p.isKeeper), front = field.filter(p => p.role === 'HF' || p.role === 'FF');
    sp.taker = sp.type === 'KICKOUT' ? list.find(p => p.isKeeper) || near(list) : sp.victim && list.includes(sp.victim) ? sp.victim : (sp.type === 'FORTY_FIVE' || sp.type === 'PENALTY') && front.length ? near(front) : near(field.length ? field : list);
    if (sp.team === 'home') e.control(sp.taker);
  }
  /** 置いたボールに対して最初に向く方向 */
  aimAngle(sp) { const d = this.e.dir[sp.team], G = CONFIG.pitch.hx * d; return sp.type === 'KICKOUT' ? (d > 0 ? 0 : Math.PI) : sp.type === 'SIDELINE' ? Math.atan2(-Math.sign(sp.y) * 0.8, d) : Math.atan2(-sp.y, G - sp.x); }

  updateSetPiece(dt) {
    const sp = this.sp, e = this.e, b = e.ball; sp.t += dt;
    if (!e[sp.team].includes(sp.taker)) this.pickTaker();
    if (sp.type === 'FREE_KICK' && !e.humanControls(sp.taker) && e.ai.quickFree(sp)) return;
    if (!sp.placed) { if (sp.t < sp.delay) return; e.dropAll(); e.clearGoals(); b.place(sp.x, sp.y); e.phase = 'idle'; sp.placed = true; e.referee.target = null; }
    if (!sp.ready) {
      const a = this.aimAngle(sp), bx = sp.x - Math.cos(a) * 0.95, by = sp.y - Math.sin(a) * 0.95, near = Math.hypot(sp.taker.x - bx, sp.taker.y - by);
      if (near < 0.9 || sp.t > sp.delay + CONFIG.match.takerLimit) { sp.taker.setPlaced(b, a); sp.ready = true; if (e.humanControls(sp.taker)) this.tv.prompt(this.promptFor(sp)); } else return;
    }
    sp.readyT += dt; const auto = !e.humanControls(sp.taker);
    if (sp.taker.action || sp.taker.charge) return;                                        // すでに蹴り始めている
    if (sp.readyT >= (auto ? sp.wait : this.autoTake) && (sp.readyT > sp.wait + 1.2 || !e.ai.shouldWait(sp))) { sp.readyT = 0; e.ai.takeSetPiece(sp); }
  }
  promptFor(sp) {
    if (this.e.autoPlay) return ''; const solo = sp.type === 'FREE_KICK' && this.canGo ? `、${keyCap('solo')} でソロ＆ゴー` : '', easy = this.e.assist.simple, N = { FREE_KICK: 'フリーキック', PENALTY: 'ペナルティ', SIDELINE: 'サイドラインキック', FORTY_FIVE: '45mキック', MARK: 'マークのキック', KICKOUT: 'キックアウト' }[sp.type];
    if (easy) return `<b>${N}</b> ` + (sp.type === 'KICKOUT' ? `${keyCap('handpass')} で印の味方へ、${keyCap('high')} で大きく蹴る` : sp.type === 'PENALTY' ? `方向キーで狙い、${keyCap('high')} を短く押すとゴール、長く押すとバーの上` : `${keyCap('handpass')} で印の味方へ、${keyCap('high')} で${this.e.helper.goal(sp.taker).near ? 'シュート' : '大きく蹴る'}`);
    if (sp.type === 'KICKOUT') return `<b>キックアウト</b> 方向キーで狙い、${keyCap('handpass')} で印の味方へ、または ${keyCap('kick')} ${keyCap('high')} 長押し`;
    return `<b>${{ FREE_KICK: 'フリーキック', PENALTY: 'ペナルティ', SIDELINE: 'サイドラインキック', FORTY_FIVE: '45mキック', MARK: 'マークのキック' }[sp.type]}</b> 方向キーで狙い、${keyCap('kick')} ${keyCap('high')} 長押しで蹴る${solo}`;
  }
  /** ソロ＆ゴーで始められるか。即終了のルールでは、時間切れのあとは蹴るしかない */
  get canGo() { return this.rules.on.soloAndGo && !(this.timeUp && this.rules.hooter === 'now'); }
  /** ソロ＆ゴー: 待たずに、その場から再開する */
  soloAndGo(p) {
    const sp = this.sp; if (!sp || sp.type !== 'FREE_KICK' || !this.canGo || p !== sp.taker || Math.hypot(p.x - sp.x, p.y - sp.y) > CONFIG.rules.protect.dist || p.action || p.stunTimer > 0.2) return false;
    this.e.dropAll(); p.give(this.e.ball); this.beginPlay(); p.protect = { x: p.x, y: p.y, t: CONFIG.rules.protect.time }; p.startSolo(); this.tv.banner('SOLO AND GO', 'その場からすぐ再開', 'info', 1.2); return true;
  }
  beginPlay() { this.sp = null; this.setState('PLAYING'); this.e.phase = 'flight'; this.tv.prompt(''); this.rules.numbersT = { home: 0, away: 0 }; }

  /* ----- マーク ----- */
  declareMark(p) {
    const o = this.offer; if (!o || o.player !== p || this.state !== 'PLAYING') return false;
    this.e.sound.playWhistle('short'); this.tv.banner('MARK', o.kind === 'kickout' ? 'キックアウトのクリーンキャッチ。フリーキック' : '前線でのクリーンキャッチ。フリーキック', 'info', 1.6);
    const x = p.x, y = p.y; this.setPiece('MARK', p.team, x, y, { delay: CONFIG.match.delay.mark, taker: p }); return true;
  }

  /* ----- 出来事の受け口 (GameEngine から) ----- */
  /** 選手がボールを放した */
  onRelease(p, kind, launch) {
    const e = this.e, sp = this.sp, type = sp && sp.taker === p ? sp.type : null, x = type ? sp.x : p.x, y = type ? sp.y : p.y;   // 置いたボールはその位置、手からのキックは選手の位置で測る
    this.offer = null; this.rules.release(p, kind, x, y, e.dir, type);
    if (type) { const last = this.lastKick; this.beginPlay(); this.lastKick = last; }
    if (kind === 'kick' && type !== 'KICKOUT' && MatchManager.isShot(x, y, launch, e.dir[p.team])) { this.stats[p.team].shots++; this.rules.flight.shot = true; }
  }
  /** ゴールの枠の近くへ向かうキックか */
  static isShot(x, y, v, d) {
    const G = CONFIG.pitch.hx * d, D = (G - x) * Math.sign(v.vx || d); if (v.vx * d <= 0 || Math.hypot(G - x, y) > 58) return false;
    const land = v.vx * d * (v.vz + Math.sqrt(v.vz * v.vz + 4)) / 9.81; return Math.abs(y + v.vy / v.vx * (G - x)) < 7.5 && land * 0.92 > D;
  }
  /** 捕球。反則とマークを調べる */
  onCatch(p) {
    if (!this.live) return; const e = this.e, r = this.rules.judgeCatch(p, e.ball, e.dir), t = this.rules.flight, kicked = t && t.team; this.ratePass(t, p); this.rules.touch(p);
    if (r && r.foul) { this.foul({ type: r.foul, player: p, x: p.x, y: p.y }); return; }
    if (this.lastKick && kicked) { this.hooter(); return; }                                // 時間切れ後の最後のキックが止められた
    if (r && r.mark) { this.offer = { player: p, kind: r.mark, t: CONFIG.rules.markWindow }; p.protect = { x: p.x, y: p.y, t: CONFIG.rules.protect.time }; if (e.humanControls(p)) this.tv.banner('MARK', this.e.assist.simple ? '立ち止まるとフリーキック。そのまま走ってもよい' : `${keyCap('mark')} でフリーキック。そのまま走ってもよい`, 'info', CONFIG.rules.markWindow); }
  }
  /** パスの成否を評価に反映し、アシストの候補を覚える */
  ratePass(f, p) {
    if (!f || f.kind === 'loose' || f.own || f.opp || f.player === p || !f.player.rate) return;
    if (f.team === p.team) { f.player.rate(f.kind === 'kick' ? 'kickPass' : 'pass'); this.lastPass = { from: f.player, to: p, clock: this.clock }; } else if (!f.shot) { p.rate('intercept'); f.player.rate('turnover'); }
  }
  onOut(c, carrier) {
    if (!this.live) return; const e = this.e, r = this.rules.judgeOut(c, e.dir, carrier), D = CONFIG.match.delay, T = CONFIG.teams, S = this.stats; e.phase = 'dead';
    if (r.points) { this.onScore(r); return; }
    if (r.type === 'wide') {
      const att = otherTeam(r.team), kicked = this.rules.flight && this.rules.flight.team === att; if (kicked || carrier) S[att].wides++; if (kicked && this.rules.flight.shot) this.rules.flight.player.rate('wide');
      e.signal(r.side, 'wide'); this.tv.banner('WIDE', r.carried ? '持ったまま越えても得点にならない' : r.handpass ? 'ハンドパスはゴールにならない' : `${T[r.team].abbr} のキックアウト`, 'wide', 1.8); e.sound.playWhistle('short');
      if (!this.deadBall()) this.setPiece('KICKOUT', r.team, 0, 0, { delay: D.wide });
    } else if (r.type === 'fortyFive') { this.tv.banner('45m KICK', `${T[r.team].abbr} ボール。守備側が最後に触れた`, 'foul', 1.8); e.sound.playWhistle('short'); if (!this.deadBall()) this.setPiece('FORTY_FIVE', r.team, 0, r.y, { delay: D.fortyFive }); }
    else { this.tv.banner('SIDELINE', `${T[r.team].abbr} ボール`, 'wide', 1.4); if (!this.deadBall()) this.setPiece('SIDELINE', r.team, clamp(r.x, -CONFIG.pitch.hx + 1, CONFIG.pitch.hx - 1), Math.sign(r.y) * (CONFIG.pitch.hy - 0.1), { delay: D.sideline }); }
  }
  onScore(r) {
    const e = this.e, S = this.stats[r.team], T = CONFIG.teams[r.team], text = () => `${T.abbr} ${this.scoreText(r.team)}`; S[r.type === 'goal' ? 'goals' : r.type === 'point' ? 'points' : 'twos']++;
    if (!this.rules.flight || !this.rules.flight.shot || this.rules.flight.team !== r.team) S.shots++;                 // シュートと数えていなかったキックやハンドパスが入った
    const by = this.rules.flight && this.rules.flight.team === r.team ? this.rules.flight.player : null, L = this.lastPass; if (by) { by.rate(r.type); if (L && L.to === by && L.from !== by && this.clock - L.clock < 8) L.from.rate('assist'); } this.lastPass = null;
    this.conceded = otherTeam(r.team); this.offer = null; this.setState('SCORE_CELEBRATION'); e.phase = 'dead'; e.signal(r.side, r.type);
    const B = { goal: ['GOAL! (3 PTS)', 'goal', 1], twoPoint: ['2-POINTER! (40m ARC)', 'two', 0.85], point: ['POINT! (1 PT)', 'point', 0.55] }[r.type];
    this.tv.banner(B[0], text(), B[1], CONFIG.match.celebration - 0.2); this.tv.bump(r.team); e.pitch.cheer = Math.max(e.pitch.cheer, B[2]); e.sound.playCheer(B[2]); this.deadBall();
  }

  /** 反則。f = { type, player | team, victim, x, y } */
  foul(f) {
    if (!this.live) return; const e = this.e, off = f.player ? f.player.team : f.team, team = otherTeam(off), T = CONFIG.teams, verdict = f.player && f.player.verdict; if (f.player) f.player.verdict = null;
    const kind = f.type === 'tackle' && verdict ? verdict.foul : f.type, r = this.rules.restartFor(kind, off, f.x, f.y, e.dir), far = kind === 'delay' && r.type === 'FREE_KICK' ? this.rules.on.advance : 0;
    if (far) r.x = clamp(r.x + e.dir[team] * far, CONFIG.rules.freeMin - CONFIG.pitch.hx, CONFIG.pitch.hx - CONFIG.rules.freeMin); this.stats[off].fouls++; if (f.player) f.player.rate('foul'); e.recordFoul({ ...f, type: kind, player: f.player || null });
    e.sound.playWhistle('short'); e.phase = 'dead'; const card = verdict && verdict.card, pen = r.type === 'PENALTY';
    if (card) this.card(f.player, card, kind); else this.tv.banner(pen ? 'PENALTY' : far ? `${far}m ADVANCE` : 'FREE KICK', `${T[team].abbr} ボール。${MATCH_FOULS[kind]}`, 'foul', 2.2);
    const sp = { type: r.type, team, x: r.x, y: r.y }; if (this.timeUp && !this.canFinishWith(sp)) { this.hooter(); return; }
    this.setPiece(r.type, team, r.x, r.y, { delay: card ? CONFIG.match.delay.card : pen ? CONFIG.match.delay.penalty : CONFIG.match.delay.foul, taker: pen ? null : f.victim || null });
  }

  /* ----- カード ----- */
  card(p, color, kind) {
    const S = this.stats[p.team], e = this.e; S[color]++; p.cardColor = color; p.rate('card'); let type = color; if (color !== 'red' && ++p.cards >= 2) { type = 'red'; S.red++; }   // 2 枚目は、色の組み合わせによらず退場
    e.showCard(p, type === 'red' ? 'red' : color); const who = `${CONFIG.teams[p.team].abbr} ${p.number}番`;
    if (type === 'yellow') { this.tv.banner('YELLOW CARD', `${who}。${MATCH_FOULS[kind]}`, 'yellow', 2.4); return; }
    if (type === 'black') { const s = Math.round(this.halfLength * CONFIG.rules.sinBin); this.tv.banner('BLACK CARD - SIN BIN', `${who}。${s}秒間の退場`, 'black', 2.6); p.out = { type, t: s }; } else { this.tv.banner('RED CARD', `${who}。${color === 'red' ? '' : '2枚目のカードで'}退場`, 'red', 2.8); p.out = { type, t: Infinity }; }
    e.sendOff(p);
  }
  /** 退場時間は、時計が動いている間だけ減る */
  updateSinBin(dt) {
    if (['HALFTIME', 'FULLTIME', 'SCORE_CELEBRATION', 'THROW_IN', 'PENALTY'].includes(this.state) || this.finishing !== null) return;
    for (const p of [...this.e.bench]) if (p.out && p.out.type === 'black' && (p.out.t -= dt) <= 0) { p.out = null; this.e.bringBack(p); this.tv.banner('SIN BIN OVER', `${CONFIG.teams[p.team].abbr} ${p.number}番が復帰`, 'info', 1.4); }
  }
}

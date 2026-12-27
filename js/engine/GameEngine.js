'use strict';
/* ---------------------------------------------------------------------
   GameEngine  (全体の更新と描画の順番)
   --------------------------------------------------------------------- */
class GameEngine {
  constructor() {
    this.canvas = $('fxCanvas'); this.ctx = this.canvas.getContext('2d');
    this.pitch = new PitchRenderer($('glCanvas')); this.camera = new Camera(); this.weather = new WeatherSystem(); this.light = new LightingSystem();
    this.brush = new Brush(this.ctx, this.camera, this.light); this.ball = new BallPhysics(this.weather); this.ballView = new BallRenderer();
    this.goals = [new Goal(1), new Goal(-1)]; this.umpires = [1, -1].flatMap(s => [new Umpire(s, true), new Umpire(s, false)]);
    this.flags = [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([a, b]) => new CornerFlag(a * (CONFIG.pitch.hx + 0.1), b * (CONFIG.pitch.hy + 0.1)));
    this.particles = new ParticleSystem(); this.judge = new ScoreJudge();
    this.ball.capsules = this.goals.flatMap(g => g.capsules);
    this.side = 1; this.spot = { d: 42, a: 0 }; this.phase = 'idle'; this.time = 0; this.acc = 0; this.deadT = 0; this.result = null; this.origin = { x: 28, y: 0 };
    this.mode = 'mouse'; this.sound = new SoundManager(); this.input = new InputManager(); this.playerView = new PlayerRenderer(); this.createPlayers();
    this.kicker = new KickController(this, this.canvas); this.ui = new UIPanel(this);
    this.ball.onBounce = v => { if (v > 1.2) this.sound.playSoloBounce(clamp(v / 12, 0.15, 0.8)); const b = this.ball, h = Math.hypot(b.vx, b.vy) || 1; if (v > 1.4) this.particles.burst(b.x, b.y, b.vx / h, b.vy / h, clamp((v - 1) / 17, 0, 0.8), this.weather.wet, TextureFactory.wear(b.x, b.y)); };
    this.ball.onHit = (name, v) => { this.sound.playPostHit(clamp(v / 14, 0.2, 1)); if (this.phase === 'flight' && v > 2) this.ui.toast(name === 'bar' ? 'CROSSBAR（クロスバー直撃）' : 'POST（ポスト直撃）', '跳ね返りはそのまま続行', '#e8e6dc', 1.5); };
    addEventListener('resize', () => this.resize());
    for (const type of ['keydown', 'pointerdown']) addEventListener(type, () => this.sound.unlock(), { capture: true });
  }

  async start() {
    const bar = $('bar').firstElementChild;
    await this.pitch.init((p, msg) => { bar.style.width = (p * 100).toFixed(0) + '%'; $('loadMsg').textContent = msg; });
    this.set('time', 'day'); this.set('weather', 'clear'); this.set('camera', 'broadcast');
    this.ui.syncKick(); this.ui.syncWind(); this.ui.syncScore(); this.ui.syncSound(); this.resize();
    this.set('control', matchMedia('(any-hover: hover)').matches ? 'player' : 'mouse'); this.settle();             // キーボードの無いタッチ端末では、指で試せるマウステストから始める
    $('loading').classList.add('done');
    let last = performance.now();
    const loop = now => { const dt = clamp((now - last) / 1000, 0, 0.1); last = now; if (!this.paused) { this.watchSpeed(dt); this.update(dt); this.render(); } requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }
  /** 光・天候・カメラを目標値へ即座に合わせる */
  settle() { this.weather.update(0, true); this.light.update(0, this.weather, true); this.camera.update(0, this.focus(), true); }

  resize() {
    const W = innerWidth, H = innerHeight, d = Math.min(devicePixelRatio || 1, (this.quality || 0) > 1 ? 1 : 2);
    const panel = $('panel'), inset = W > 900 && !panel.classList.contains('closed') ? panel.offsetWidth + 14 : 0;
    this.dpr = d; this.camera.resize(W, H, inset); $('app').style.setProperty('--cx', (W - inset) / 2 + 'px'); if (this.ui) this.ui.layout(); this.canvas.width = Math.round(W * d); this.canvas.height = Math.round(H * d);
    this.glRatio = Math.min(d, Math.sqrt(3.0e6 / (W * H)));
  }
  /** 重い端末では地面の解像度と草の計算回数を自動で下げる */
  watchSpeed(dt) {
    if (document.hidden) return;
    this.avg = lerp(this.avg || 0.016, dt, 0.06); this.slow = this.avg > 0.026 ? (this.slow || 0) + dt : 0;
    if (this.slow > 1.2 && (this.quality || 0) < 3) {
      this.quality = (this.quality || 0) + 1; [this.pitch.scale, this.pitch.steps] = [[1, 9], [0.8, 6], [0.62, 4], [0.45, 3]][this.quality];
      this.slow = 0; this.avg = 0.016; this.resize();
    }
  }

  set(group, v) {
    if (group === 'time') this.light.time = v; else if (group === 'weather') this.weather.set(v); else if (group === 'camera') this.camera.mode = v; else if (group === 'control') this.setControl(v);
    this.ui.syncGroup(group, v);
  }
  placeSpot(d, a) {
    this.spot = { d, a }; const r = a * Math.PI / 180, x = this.side * (CONFIG.pitch.hx - Math.cos(r) * d), y = Math.sin(r) * d;
    if (!this.playerMode) { this.placeBall(x, y); return; }
    this.formation(); const p = this.active; p.reset(x, y, Math.atan2(-y, this.side * CONFIG.pitch.hx - x)); p.give(this.ball); Player.separate(this.players);   // 操作選手がボールを持って構える
  }
  placeBall(x, y) { this.origin = { x, y }; this.resetBall(); }
  /** R キー。マウステストではボールを元の位置へ、選手操作では全員を最初の配置へ戻す */
  resetBall() { if (this.playerMode) { this.formation(); return; } this.ball.place(this.origin.x, this.origin.y); this.clearPlay(); }
  /** 得点やアウトの状態を消して、プレー再開できるようにする */
  clearPlay() {
    this.phase = 'idle'; this.result = null; this.ballView.trail.length = 0; this.kicker.cancel(); this.ui.hideToast(); this.ui.hideFoul();
    this.goals.forEach(g => { g.inside = false; g.contact = null; g.touching = false; }); this.umpires.forEach(u => u.reset());
  }
  canKick() { return this.phase === 'idle' || (this.phase === 'flight' && this.ball.onGround && this.ball.speed < 4); }

  kick(s) {
    const b = this.ball; this.origin = { x: b.x, y: b.y }; Object.assign(b, s.launch); b.z = Math.max(b.z, b.r + 0.02); b.onGround = false; this.phase = 'flight'; this.kickSide = s.side; this.ballView.trail.length = 0;
    this.particles.burst(b.x, b.y, s.dir.x, s.dir.y, 0.18 + s.power * 0.75, this.weather.wet, TextureFactory.wear(b.x, b.y)); this.sound.playKick(s.power);
  }

  finish(r) {
    const R = RESULTS[r.type]; this.phase = 'dead'; this.deadT = 0; this.result = { ...r, ...R }; this.outAt = { x: this.ball.x, y: this.ball.y };
    this.ui.toast(R.title, R.sub, R.flag, Math.min(R.hold - 0.4, 4.4)); this.ui.syncScore();
    this.pitch.cheer = Math.max(this.pitch.cheer, R.cheer);
    if (this.isGoalEnd(r.type)) this.umpires.filter(u => u.side === r.side).forEach(u => u.signal(r.type));
  }

  isGoalEnd(type) { return type === 'goal' || type === 'point' || type === 'twoPoint' || type === 'wide'; }

  /* ----- 選手 ----- */
  get playerMode() { return this.mode === 'player'; }
  createPlayers() {
    const make = team => CONFIG.teams[team].players.map(o => { const p = new Player({ ...o, team, id: `${team}-${o.number}` }); p.onEvent = (type, who, data) => this.onPlayerEvent(type, who, data); return p; });
    this.home = make('home'); this.away = make('away'); this.players = [...this.home, ...this.away];
    this.active = this.home.find(p => p.number === CONFIG.teams.home.start); this.receiver = null; this.shotLive = false; this.chargeKey = null; this.fouls = [];
    this.posts = [...this.goals.flatMap(g => g.capsules.filter(c => c.name === 'post').map(c => ({ x: c.ax, y: c.ay, r: c.r }))), ...this.umpires.map(u => ({ x: u.x, y: u.y, r: 0.30 }))];
    /** Phase 3 用の接続口。ここに関数を入れると、反則のたびに { type, player, x, y, time } が届く */
    this.foulHandler = null;
  }
  setControl(mode) {
    this.mode = mode; this.ballView.visual = mode === 'player' ? CONFIG.ball.visualHeld : CONFIG.ball.visual; this.input.enabled = mode === 'player'; this.input.clear(); this.ui.syncControl(mode); this.ui.setPlacing(false);
    for (const p of this.players) p.loseBall(); this.ball.carriedBy = null;
    if (mode === 'player') this.formation(); else this.placeSpot(this.spot.d, this.spot.a);
  }
  /** 全員を最初の配置へ。狙うゴールが左なら左右を入れ替える */
  formation() {
    const s = this.side;
    for (const p of this.players) { const o = CONFIG.teams[p.team].players.find(q => q.number === p.number); p.reset(o.x * s, o.y, (p.team === 'home') === (s > 0) ? 0 : Math.PI); }
    this.active = this.home.find(p => p.number === CONFIG.teams.home.start); this.receiver = null; this.shotLive = false; this.chargeKey = null;
    this.ball.carriedBy = null; this.ball.place(CONFIG.startBall.x * s, CONFIG.startBall.y); this.origin = { x: this.ball.x, y: this.ball.y }; this.clearPlay();
  }
  /** 得点・ワイドのあとは最初の配置、ラインを割っただけなら出た場所のすぐ内側から再開 */
  restart() {
    if (!this.playerMode || this.isGoalEnd(this.result.type)) { this.resetBall(); return; }
    const P = CONFIG.pitch, b = this.ball, o = this.outAt; b.place(clamp(o.x, 1.5 - P.hx, P.hx - 1.5), clamp(o.y, 1.5 - P.hy, P.hy - 1.5)); this.origin = { x: b.x, y: b.y }; this.shotLive = false; this.clearPlay();
  }
  /** ボールに最も近いホームの選手へ切り替える */
  switchPlayer() {
    if (this.active.ball) return;
    const b = this.ball, d = p => Math.hypot(p.x - b.x, p.y - b.y); this.control(this.home.reduce((a, p) => d(p) < d(a) ? p : a));
  }
  control(p) { if (p === this.active) return; const old = this.active; old.charge = null; old.intent = { x: 0, y: 0, dash: false }; this.active = p; this.chargeKey = null; if (this.receiver === p) this.receiver = null; }
  /** タックルの練習用: 近くのアウェイ選手にボールを持たせる */
  giveToOpponent() {
    if (!this.playerMode) return;
    const a = this.active, d = p => Math.hypot(p.x - a.x, p.y - a.y), t = this.away.filter(p => p.role !== 'GK').reduce((m, p) => d(p) < d(m) ? p : m);
    for (const p of this.players) p.loseBall(); this.clearPlay(); this.shotLive = false; t.stunTimer = 0; t.give(this.ball); this.phase = 'flight';
  }

  handleInput(dt) {
    const I = this.input, p = this.active; I.update(dt);
    if (I.pressed('reset')) this.resetBall();
    if (!this.playerMode) {
      if (I.pressed('camera')) this.set('camera', this.camera.mode === 'broadcast' ? 'overview' : 'broadcast');
      if (I.pressed('cancel')) { this.kicker.cancel(); this.ui.setPlacing(false); }
      I.endFrame(); return;
    }
    if (I.pressed('switch')) this.switchPlayer();
    const q = this.active, m = I.moveVector(); q.intent = { x: m.x, y: m.y, dash: I.isDown('dash') }; q.lookAt = null;
    if (I.pressed('cancel')) { q.charge = null; this.chargeKey = null; }
    if (I.pressed('solo')) q.startSolo();
    if (I.pressed('bounce')) q.startBounce();
    if (I.pressed('handpass')) q.startHandpass(this.home);
    if (I.pressed('tackle')) q.startTackle();
    for (const key of ['kick', 'high']) if (I.pressed(key) && q.startCharge(key)) this.chargeKey = key;
    if (!q.charge) this.chargeKey = null; else if (this.chargeKey && !I.isDown(this.chargeKey)) { q.releaseCharge(); this.chargeKey = null; }
    this.ui.syncGuide(I, q); I.endFrame();
  }

  /** 選手を 1 ステップ進め、ルーズボールの捕球を調べる */
  stepPlayers(dt) {
    const b = this.ball, look = { x: b.x, y: b.y };
    for (const p of this.players) {
      if (p !== this.active) { p.lookAt = p.ball ? null : look; p.intent = { x: 0, y: 0, dash: false }; if (p === this.receiver) this.runToPass(p, dt); }
      p.step(dt, p.team === 'home' ? this.away : this.home);
    }
    Player.separate(this.players); for (const p of this.players) p.constrain(this.posts);
    if (b.carriedBy || this.phase === 'dead') return;
    let best = null, bd = 1e9; for (const p of this.players) if (p.canCatch(b)) { const d = Math.hypot(p.x - b.x, p.y - b.y); if (d < bd) { bd = d; best = p; } }
    if (best) best.catchBall(b);
  }
  /** ハンドパスの受け手は、ボールの進路に最も近い点へ寄る */
  runToPass(p, dt) {
    const b = this.ball; this.receiveT -= dt; if (b.carriedBy || this.receiveT <= 0 || this.phase === 'dead') { this.receiver = null; return; }
    const v2 = b.vx * b.vx + b.vy * b.vy, t = v2 > 1 ? clamp(((p.x - b.x) * b.vx + (p.y - b.y) * b.vy) / v2, 0, 1.2) : 0, dx = b.x + b.vx * t - p.x, dy = b.y + b.vy * t - p.y, d = Math.hypot(dx, dy);
    if (d > 0.45) p.intent = { x: dx / d, y: dy / d, dash: false };
  }
  checkCarryOut(b) {
    const P = CONFIG.pitch, r = b.r; if (this.phase === 'dead' || (Math.abs(b.x) < P.hx + r && Math.abs(b.y) < P.hy + r)) return;
    const p = b.carriedBy; p.loseBall(0.6); p.action = null; b.release({ vx: p.vx * 0.5, vy: p.vy * 0.5, vz: 0, wx: 0, wy: 0, wz: 0 }); this.shotLive = false; this.finish({ type: 'carryOut', side: Math.sign(b.x) || 1 });
  }

  /** 選手に起きたことを、音・芝の飛沫・通知・試合の状態へ反映する */
  onPlayerEvent(type, p, d) {
    const b = this.ball, S = this.sound, wet = this.weather.wet, puff = (x, y, dx, dy, k) => this.particles.burst(x, y, dx, dy, k, wet, TextureFactory.wear(x, y)), fx = Math.cos(p.facingAngle), fy = Math.sin(p.facingAngle);
    const loose = () => { this.phase = 'flight'; this.origin = { x: b.x, y: b.y }; this.kickSide = b.vx >= 0 ? 1 : -1; this.ballView.trail.length = 0; };
    if (type === 'pickup') { S.playSoloBounce(0.35); puff(b.x, b.y, fx, fy, 0.06); if (p.team === 'home') this.control(p); }   // すくい始めた時点で操作を移す
    else if (type === 'possession') { this.phase = 'flight'; this.shotLive = false; this.receiver = null; if (p.team === 'home') this.control(p); }
    else if (type === 'touch') { S.playSoloBounce(d.type === 'bounce' ? 1 : 0.8); puff(b.x, b.y, fx, fy, d.type === 'bounce' ? 0.12 : 0.05); }
    else if (type === 'handpass') { S.playHandpass(); loose(); this.shotLive = false; this.receiver = d.target || null; this.receiveT = CONFIG.action.handpass.receive; }
    else if (type === 'kick') { S.playKick(0.35 + 0.65 * d.ratio); loose(); this.shotLive = true; puff(b.x, b.y, fx, fy, 0.30 + 0.60 * d.ratio); }
    else if (type === 'lunge') puff(p.x, p.y, fx, fy, 0.05);
    else if (type === 'tackle') { S.playTackle(); loose(); this.shotLive = false; puff(d.victim.x, d.victim.y, fx, fy, 0.22); }
    else if (type === 'foul') this.onFoul({ type: d.type, player: p, x: p.x, y: p.y, time: this.time });
  }
  /** 反則の入口。今は警告と笛だけ。フリーキックは foulHandler に接続する */
  onFoul(foul) {
    this.fouls.push(foul); if (this.fouls.length > 50) this.fouls.shift();
    this.ui.foulToast(FOULS[foul.type].title, FOULS[foul.type].sub); this.sound.playWhistle('short');
    if (this.foulHandler) this.foulHandler(foul);
  }

  /** 物理 1 ステップ */
  stepPhysics(dt) {
    const b = this.ball, x = b.x, y = b.y, z = b.z;
    if (this.playerMode) this.stepPlayers(dt);
    if (b.carriedBy) { this.checkCarryOut(b); return; }
    if (this.phase === 'idle' && b.speed === 0) return;
    b.step(dt);
    for (const g of this.goals) { const hit = g.interact(b, x * g.side - CONFIG.pitch.hx, dt); if (hit && this.weather.wet > 0.4) for (let i = 0; i < 26; i++) this.particles.add('water', b.x, b.y, b.z, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4, Math.random() * 2, 0.5, 0.012, 0); }
    if (this.phase === 'flight') {
      const r = this.judge.check(x, y, z, b, this.origin);
      if (r) this.finish(r); else if (b.onGround && b.speed < 0.08) { b.place(b.x, b.y); this.phase = 'idle'; this.origin = { x: b.x, y: b.y }; }
    }
  }

  update(dt) {
    this.time += dt; this.dt = dt; this.handleInput(dt); this.weather.update(dt); this.light.update(dt, this.weather);
    this.acc += dt; const h = CONFIG.physics.step; let n = 0;
    while (this.acc >= h && n < 40) { this.stepPhysics(h); this.netAcc = (this.netAcc || 0) + h; if (this.netAcc >= h * 2) { this.goals.forEach(g => g.step(this.netAcc, this.weather)); this.netAcc = 0; } this.acc -= h; n++; }
    if (n === 40) this.acc = 0;
    if (this.phase === 'dead') { this.deadT += dt; if (this.deadT > this.result.hold) this.restart(); }
    this.pitch.cheer *= Math.exp(-dt * 0.32); if (this.ball.onGround) this.particles.spray(this.ball, this.weather.wet, dt);
    this.particles.update(dt, this.weather); this.umpires.forEach(u => u.update(dt, this.time)); if (this.ball.carriedBy) this.ballView.trail.length = 0; else this.ballView.pushTrail(this.ball, dt);
    if (this.playerMode) for (const p of this.players) this.playerView.update(p, dt, this.time);
    this.camera.update(dt, this.focus()); this.ui.frame(this.camera, this.weather);
  }

  focus() {
    const b = this.ball, s = this.kicker.shot; let phase = this.phase, side = this.side;
    if (this.kicker.drag) phase = 'aim'; if (s) side = s.side; if (phase === 'flight') side = this.kickSide;
    if (phase === 'dead') { const goalEnd = this.isGoalEnd(this.result.type); side = this.result.side; phase = goalEnd && this.deadT > 0.75 ? 'signal' : 'flight'; }
    const f = { ball: [b.x, b.y, b.z], vel: [b.vx, b.vy, b.vz], phase, side, target: s ? s.land : null };
    if (this.playerMode) { const p = this.active, gx = this.side * CONFIG.pitch.hx; f.player = p; f.aiming = !!p.charge && Math.abs(wrapAngle(Math.atan2(-p.y, gx - p.x) - p.facingAngle)) < 0.7;
      if (phase === 'flight' && (!this.shotLive || (b.z < 0.8 && b.speed < 7))) f.phase = 'play'; if (f.phase === 'play' || f.phase === 'idle') f.side = this.side; }   // 蹴ったボールが飛んでいる間だけボールを追い、それ以外は選手も画面に残す
    return f;
  }

  render() {
    const { ctx, camera: cam, light, weather, brush: br, ball: b } = this, W = cam.W, H = cam.H;
    this.pitch.render(cam, light, weather, this.time, this.glRatio);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    /* 地面の影 */
    const inView = side => { const a = {}; return cam.project(side * 71, 0, 2, a) && a.x > -W * 0.6 && a.x < W * 1.6; };
    const goals = this.goals.filter(g => inView(g.side)), umps = this.umpires.filter(u => inView(u.side));
    goals.forEach(g => g.drawShadow(br)); umps.forEach(u => u.drawShadow(br)); this.flags.forEach(f => f.drawShadow(br)); 
    const players = this.playerMode ? this.players : [], P = this.active; players.forEach(p => this.playerView.drawShadow(br, p)); this.ballView.drawShadow(br, b);
    if (this.playerMode) this.playerView.drawGroundHud(br, P, this.time, P.hasBall && !P.charge ? P.passTarget(this.home) : null);
    /* 奥から順に描く */
    const vis = light.sunVisible(b.x - light.cur.sunDir[0] / light.cur.sunDir[2] * b.z, b.y - light.cur.sunDir[1] / light.cur.sunDir[2] * b.z), depth = (x, y) => (x - cam.px) * cam.F[0] + (y - cam.py) * cam.F[1];
    const drawBall = () => { this.ballView.drawTrail(ctx, cam, light); this.ballView.draw(ctx, cam, light, b, vis); };
    const items = [...umps.map(u => ({ d: depth(u.x, u.y), f: () => u.draw(br) })), ...this.flags.map(f => ({ d: depth(f.x, f.y), f: () => f.draw(br, weather) })),
      ...players.map(p => ({ d: depth(p.x, p.y), f: () => this.playerView.draw(br, p, p.ball ? drawBall : null) }))];
    let bd = depth(b.x, b.y), inGoal = false;
    for (const g of goals) {
      const s = b.x * g.side > 0 ? g.slotOf(b, cam) : 3, gd = depth(g.side * 70.6, 0);
      if (s === 1 || s === 2) inGoal = true; else if (b.x * g.side > 62) bd = s === 0 ? Math.max(bd, gd + 0.5) : Math.min(bd, gd - 0.5);
      items.push({ d: gd, f: () => g.draw(br, s === 1 || s === 2 ? s : 0, drawBall) });
    }
    if (!inGoal && !b.carriedBy) items.push({ d: bd, f: drawBall });
    items.sort((p, q) => q.d - p.d).forEach(i => i.f());
    this.particles.draw(br); if (this.playerMode) this.playerView.drawOverlay(br, P, this.time); else this.kicker.draw(br);
    weather.drawWind(ctx, cam, { x: b.x, y: b.y }, this.dt || 0, light); weather.drawSplashes(ctx, cam, W, H, this.dt || 0, light); weather.drawMist(ctx, cam, W, H, light); weather.drawRain(ctx, cam, W, H, light); this.drawLampGlow(W, H);
  }

  /** 照明塔のにじみ */
  drawLampGlow(W, H) {
    const { ctx, camera: cam, light } = this, k = light.cur.lamps, a = {}; if (k < 0.1) return;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (const [x, y, z] of CONFIG.floods) {
      if (!cam.project(x, y, z, a) || a.x < -300 || a.x > W + 300 || a.y < -300 || a.y > H + 300) continue;
      const haze = clamp(light.cur.fogDen * 60, 0, 0.8), R = a.s * (24 + haze * 40), g = ctx.createRadialGradient(a.x, a.y, 0, a.x, a.y, R), c = v => `rgba(222,234,255,${(v * k).toFixed(3)})`;
      g.addColorStop(0, c(0.75)); g.addColorStop(0.12, c(0.34)); g.addColorStop(0.4, c(0.09 + haze * 0.06)); g.addColorStop(1, c(0));
      ctx.fillStyle = g; ctx.fillRect(a.x - R, a.y - R, R * 2, R * 2);
      const s = ctx.createLinearGradient(a.x - R * 1.3, 0, a.x + R * 1.3, 0); s.addColorStop(0, c(0)); s.addColorStop(0.5, c(0.26)); s.addColorStop(1, c(0)); ctx.fillStyle = s; ctx.fillRect(a.x - R * 1.3, a.y - 1.2, R * 2.6, 2.4);
    }
    ctx.restore();
  }
}

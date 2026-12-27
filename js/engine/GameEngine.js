'use strict';
/* ---------------------------------------------------------------------
   GameEngine  (全体の更新と描画の順番、モードの起動と切り替え)
     mode    : 画面の種類。'match' (試合・シュートアウト・トレーニング) / 'player' (基本練習) / 'mouse' (キック実験室)
     session : 今遊んでいるもの。'demo' / 'quick' / 'cup' / 'shootout' / 'training' / 'lab'
     style   : 操作スタイル。'team' (近い選手へ切り替え) / 'pro' (1 人だけ) / 'watch' (観戦)
   --------------------------------------------------------------------- */
class GameEngine {
  constructor() {
    this.store = new SettingsStorage(); this.teams = new TeamBook(this.store); InputManager.applyKeys(this.store.data.keys);
    this.canvas = $('fxCanvas'); this.ctx = this.canvas.getContext('2d');
    this.pitch = new PitchRenderer($('glCanvas')); this.camera = new Camera(); this.weather = new WeatherSystem(); this.light = new LightingSystem();
    this.brush = new Brush(this.ctx, this.camera, this.light); this.ball = new BallPhysics(this.weather); this.ballView = new BallRenderer();
    this.goals = [new Goal(1), new Goal(-1)]; this.umpires = [1, -1].flatMap(s => [new Umpire(s, true), new Umpire(s, false)]);
    this.flags = [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([a, b]) => new CornerFlag(a * (CONFIG.pitch.hx + 0.1), b * (CONFIG.pitch.hy + 0.1)));
    this.particles = new ParticleSystem(); this.judge = new ScoreJudge();
    this.ball.capsules = this.goals.flatMap(g => g.capsules);
    this.side = 1; this.spot = { d: 42, a: 0 }; this.phase = 'idle'; this.time = 0; this.acc = 0; this.deadT = 0; this.result = null; this.origin = { x: 28, y: 0 };
    this.mode = 'mouse'; this.sound = new SoundManager(); this.input = new InputManager(); this.playerView = new PlayerRenderer(); this.bench = [];
    this.size = CONFIG.match.size; this.difficulty = CONFIG.match.difficulty; this.tactic = CONFIG.match.tactic; this.awayTactic = 'auto'; this.autoPlay = false;      // autoPlay = ホームも CPU が動かす (観戦)
    this.style = 'team'; this.lockNumber = this.store.data.match.number; this.locked = null; this.speedScale = 1; this.frozen = false; this.session = 'lab'; this.assist = this.store.data.assist;   // locked = 個人操作で固定した選手
    this.dir = { home: 1, away: -1 }; this.fm = new FormationManager(this.size); this.rules = new RuleEngine(); this.tv = new BroadcastUI(this); this.league = new MatchManager(this, this.rules, this.tv); this.shootout = new ShootoutMode(this, this.rules, this.tv); this.training = new TrainingMode(this, this.rules, this.tv); this.match = this.league; this.cup = new TournamentManager(this.store, this.teams); this.ai = new AIController(this, this.fm); this.minimap = new MinimapRenderer($('minimap'));
    this.referee = new Player({ id: 'ref', team: 'ref', number: '', role: 'REF', x: 0, y: 4 }); this.createPlayers();
    this.kicker = new KickController(this, this.canvas); this.touch = new TouchControls(this); this.helper = new ControlAssist(this); this.ui = new UIPanel(this); this.menu = new MenuUI(this);
    this.ball.onBounce = v => { if (v > 1.2) this.sound.playSoloBounce(clamp(v / 12, 0.15, 0.8)); this.rules.bounce(); if (this.matchMode) this.match.onBounce(this.ball); const b = this.ball, h = Math.hypot(b.vx, b.vy) || 1; if (v > 1.4) this.particles.burst(b.x, b.y, b.vx / h, b.vy / h, clamp((v - 1) / 17, 0, 0.8), this.weather.wet, TextureFactory.wear(b.x, b.y)); };
    this.ball.onHit = (name, v) => { this.sound.playPostHit(clamp(v / 14, 0.2, 1)); if (this.phase === 'flight' && v > 2 && this.matchMode) this.tv.banner(name === 'bar' ? 'CROSSBAR' : 'POST', '跳ね返りはそのまま続行', 'info', 1.2); else if (this.phase === 'flight' && v > 2) this.ui.toast(name === 'bar' ? 'CROSSBAR（クロスバー直撃）' : 'POST（ポスト直撃）', '跳ね返りはそのまま続行', '#e8e6dc', 1.5); };
    addEventListener('resize', () => this.resize()); document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause(true); });
    for (const type of ['keydown', 'pointerdown']) addEventListener(type, () => this.sound.unlock(), { capture: true });
  }

  async start() {
    const bar = $('bar').firstElementChild;
    await this.pitch.init((p, msg) => { bar.style.width = (p * 100).toFixed(0) + '%'; $('loadMsg').textContent = msg; });
    const A = this.store.data.audio; this.sound.setVolume(A.volume); this.sound.setMuted(A.muted);
    this.set('time', 'day'); this.set('weather', 'clear'); this.set('camera', 'broadcast');
    this.ui.syncKick(); this.ui.syncWind(); this.ui.syncScore(); this.ui.syncSound(); this.resize();
    this.syncAssist(); this.toTitle(); this.settle();
    $('loading').classList.add('done');
    let last = performance.now();
    const loop = now => { const dt = clamp((now - last) / 1000, 0, 0.1); last = now; if (!this.paused) { this.watchSpeed(dt); this.advance(dt); this.render(); } requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }
  /** 1 フレーム分進める。ポーズ中は光・天候・カメラだけ動かし、観戦の倍速は 2 回に分けて進める */
  advance(dt) {
    this.input.poll(); this.padCommands();
    this.menu.frame(dt); if (this.frozen) { this.idle(dt); return; }
    const k = this.autoPlay ? this.speedScale : 1, n = k > 1 ? 2 : 1; for (let i = 0; i < n; i++) this.update(dt * k / n);
  }
  /** ゲームパッドのスタートと、メニュー・集計表での操作 */
  padCommands() {
    const L = this.input.padMenu; if (!L.length) return;
    for (const c of L.splice(0)) { if (this.menu.screen) this.menu.padInput(c); else if (c === 'pause') this.pause(true); else if (c === 'ok' && this.matchMode && ['HALFTIME', 'FULLTIME'].includes(this.match.state)) this.cardAction(0); }
  }
  idle(dt) { this.dt = 0; this.light.update(dt, this.weather); this.weather.update(dt); this.camera.update(dt, this.focus()); this.ui.frame(this.camera, this.weather); if (this.matchMode) this.tv.hud(this.match, 0); this.input.endFrame(); }

  /* ----- モードの起動 ----- */
  /** 通常の試合。c = { home, away, size, half, difficulty, rules, hooter, weather, time, style, number, tactic, awayTactic, camera } */
  startMatch(kind, c) {
    this.begin(kind, this.league); this.teams.apply(c.home, c.away); this.tv.syncTeams();
    for (const g of ['weather', 'time', 'rules', 'hooter', 'difficulty', 'tactic', 'awayTactic', 'camera', 'speed']) if (g === 'speed' || c[g] !== undefined) this.set(g, g === 'speed' ? '1' : c[g]);
    this.match.halfMinutes = +c.half; this.size = +c.size; this.fm.setSize(this.size); this.rules.size = this.size; for (const [g, v] of [['half', c.half], ['size', c.size]]) this.ui.syncGroup(g, String(v));
    this.setStyle(kind === 'demo' ? 'watch' : c.style, c.number); this.setControl('match'); this.enter();
  }
  startQuick() { this.startMatch('quick', this.store.data.match); }
  /** タイトルの裏で流す、CPU 同士の試合 */
  startDemo() {
    const ids = CONFIG.counties.map(c => c.id).sort(() => Math.random() - 0.5), m = this.store.data.match;
    this.startMatch('demo', { ...m, home: ids[0], away: ids[1], size: 11, half: 3, difficulty: 'county', rules: '2026', hooter: 'now', tactic: 'attacking', awayTactic: 'attacking', camera: 'broadcast', weather: 'clear' });
  }
  /** 選手権の、自分の次の試合 */
  startCupMatch() {
    const f = this.cup.fixture; if (!f) return; const c = this.cup.data.cfg, m = this.store.data.match;
    this.startMatch('cup', { ...c, home: this.cup.data.team, away: f.foe, tactic: m.tactic, awayTactic: 'auto', camera: m.camera, weather: f.weather, time: f.time });
  }
  /** ペナルティと 2 ポイントの対決。o = { home, away, difficulty, decider: 選手権の同点決着か } */
  startShootout(o) {
    this.begin(o.decider ? 'cup' : 'shootout', this.shootout); this.teams.apply(o.home, o.away); this.tv.syncTeams(); const m = this.store.data.match; if (!o.decider) { this.set('weather', m.weather); this.set('time', m.time); }
    this.set('difficulty', o.difficulty); this.set('camera', 'endline'); this.shootout.decider = !!o.decider; this.setStyle(o.style === 'watch' ? 'watch' : 'team'); this.setControl('match'); this.enter();
  }
  startTraining(o) {
    if (o.drill === 'dummy' || o.drill === 'lab') { this.startLab(o.drill === 'lab' ? 'mouse' : 'player'); return; }
    this.begin('training', this.training); const m = this.store.data.match; this.teams.apply(m.home, m.away === m.home ? 'KER' : m.away); this.tv.syncTeams(); this.set('weather', m.weather); this.set('time', m.time); this.set('rules', m.rules); this.set('difficulty', m.difficulty); this.set('camera', o.drill === 'target' || o.drill === 'kickout' ? 'endline' : m.camera);
    this.training.drill = o.drill; this.training.foes = o.foes; this.setStyle('team'); this.setControl('match'); this.enter();
  }
  /** Phase 1 と 2 の練習: 'player' = 5 対 5 のダミー、'mouse' = ドラッグで蹴る */
  startLab(mode) { this.begin('lab', this.league); this.set('camera', 'broadcast'); this.setStyle('team'); this.set('control', mode); this.enter(); }
  begin(kind, match) {
    if (this.matchMode) this.match.stop(); this.session = kind; this.frozen = false; this.match = match; $('app').dataset.session = kind; this.sound.setScene(kind === 'demo' ? CONFIG.audio.demo : 1);
  }
  /** 起動の仕上げ。メニューを閉じて、カメラを最初の構図へ合わせる */
  enter() { if (this.session !== 'demo') this.menu.hide(); this.ui.closePanel(); this.camera.update(0, this.focus(), true); this.resize(); }
  toTitle() { this.startDemo(); this.menu.show('title'); }
  /** ポーズ。メニューを開いている間は、試合が止まる */
  pause(v) {
    if (v === this.frozen || (v && (this.session === 'demo' || this.menu.screen))) return; this.frozen = v; this.input.clear();
    if (v) { for (const p of this.home) if (this.humanControls(p)) p.charge = null; this.chargeKey = null; this.kicker.cancel(); this.ui.setPlacing(false); this.menu.show('pause'); } else this.menu.hide();
  }
  /** 集計表のボタン。戻り値 [{ label, run }]。最初のものは R キーでも押せる */
  cardActions(kind) {
    if (kind === 'half') return [{ label: '後半を始める', run: () => this.match.secondHalf() }];
    if (this.session === 'cup') return [{ label: this.cupDraw() ? '同点。ペナルティ戦へ' : 'トーナメント表へ', run: () => this.reportCup() }];
    const again = { label: this.session === 'training' ? 'もう一度' : '再試合（REMATCH）', run: () => this.match.start() }, title = { label: 'タイトルへ', run: () => this.toTitle() };
    return this.session === 'training' ? [again, { label: '練習を選び直す', run: () => { this.toTitle(); this.menu.show('training'); } }] : [again, title];
  }
  cardAction(i) { const a = this.cardActions(this.match.state === 'HALFTIME' ? 'half' : 'full')[i]; if (a && (this.match.state === 'HALFTIME' || this.match.state === 'FULLTIME')) a.run(); }
  cupDraw() { return this.match === this.league && this.match.score('home').total === this.match.score('away').total; }
  /** 選手権の試合が終わった。同点ならペナルティ戦で決める */
  reportCup() {
    const L = this.league, c = this.cup, f = c.fixture; if (!f) { this.toTitle(); return; }
    if (this.cupDraw()) { this.startShootout({ home: c.data.team, away: f.foe, difficulty: c.data.cfg.difficulty, decider: true, style: this.style }); return; }
    const s = t => { const q = L.score(t); return [q.g, q.p]; }; c.report(s('home'), s('away'), this.match === this.shootout ? [this.shootout.score('home').total, this.shootout.score('away').total] : null);
    this.toTitle(); this.menu.show(c.data.champion === c.data.team ? 'trophy' : 'cup');
  }
  /** 光・天候・カメラを目標値へ即座に合わせる */
  settle() { this.weather.update(0, true); this.light.update(0, this.weather, true); this.camera.update(0, this.focus(), true); }

  resize() {
    const W = innerWidth, H = innerHeight, d = Math.min(devicePixelRatio || 1, (this.quality || 0) > 1 ? 1 : 2);
    const panel = $('panel'), inset = W > 900 && !panel.classList.contains('closed') ? panel.offsetWidth + 14 : 0;
    this.dpr = d; this.camera.resize(W, H, inset); $('app').style.setProperty('--cx', (W - inset) / 2 + 'px'); $('app').style.setProperty('--inset', inset + 'px'); if (this.ui) this.ui.layout(); this.canvas.width = Math.round(W * d); this.canvas.height = Math.round(H * d);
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
    if (group === 'time') this.light.time = v; else if (group === 'weather') this.weather.set(v); else if (group === 'camera') { if (this.camera.setMode(v) && !this.menu.screen && this.session !== 'demo') this.tv.viewName(VIEWS[this.camera.mode]); v = $('app').dataset.view = this.camera.mode; } else if (group === 'control') this.setControl(v);
    else if (group === 'rules') { this.rules.preset = v; this.rules.numbersT = { home: 0, away: 0 }; this.tv.refresh(); }
    else if (group === 'difficulty') this.difficulty = v; else if (group === 'tactic') this.tactic = v; else if (group === 'awayTactic') this.awayTactic = v; else if (group === 'hooter') this.rules.hooterMode = v; else if (group === 'speed') this.speedScale = +v; else if (group === 'style') this.setStyle(v);
    else if (group === 'half') { this.match.halfMinutes = +v; if (this.matchMode) this.match.start(); }
    else if (group === 'size') { this.size = +v; this.fm.setSize(this.size); this.rules.size = this.size; if (this.matchMode) this.match.start(); }
    this.ui.syncGroup(group, v);
  }
  /** 画面の操作で変えた値を、次回のために覚える */
  choose(group, v) {
    this.set(group, v); const m = this.store.data.match; if (!(group in m) || (group === 'style' && this.session !== 'quick')) return;
    if (['camera', 'time', 'weather'].includes(group) || this.session === 'quick' || this.session === 'cup') { m[group] = typeof m[group] === 'number' ? +v : v; this.store.save(); }
  }
  /** V キーとボタン: 次の視点へ */
  nextView() { this.choose('camera', this.camera.nextMode()); }
  /** キーボードを使える端末か。無ければ観戦から始める */
  get hasKeys() { return !InputManager.touch; }

  /* ----- 操作スタイル ----- */
  setStyle(v, number) {
    if (number) this.lockNumber = +number; if (v === 'pro' && !number && this.home.includes(this.active) && this.style === 'team' && this.matchMode) this.lockNumber = this.active.number;
    this.style = v; $('app').dataset.style = v; if (v !== 'watch') { this.speedScale = 1; this.ui.syncGroup('speed', '1'); } this.setAutoPlay(v === 'watch'); this.lockActive(); this.ui.syncGroup('style', v);
  }
  /** 個人操作なら、選んだ背番号の選手に操作を固定する */
  lockActive() {
    this.locked = null; for (const p of this.home) p.request = null; if (this.style !== 'pro' || !this.matchMode || !this.match.full) return;
    const n = this.lockNumber, p = this.home.find(q => q.number === n) || this.bench.find(q => q.team === 'home' && q.number === n && q.out && q.out.type === 'black') || this.home[this.home.length - 1]; this.control(p); this.locked = p; this.lockNumber = p.number;
  }
  /** 個人操作で、自分がボールを持っておらず、味方が持っている (パスやシュートを要求できる) か */
  get canCall() { const h = this.ball.carriedBy; return this.style === 'pro' && this.matchMode && this.match.full && this.home.includes(this.active) && !this.active.ball && ((!!h && h.team === 'home') || (!!this.match.sp && this.match.sp.team === 'home' && this.match.sp.taker !== this.active)); }
  /** GK の横っ飛び。飛んでくるボールへ、無ければ方向キーの向きへ跳ぶ */
  keeperDive(p, m) {
    const d = this.dir[p.team], D = CONFIG.action.dive, sp = this.match.sp; if (!p.isKeeper || p.ball || p.isBusy || RuleEngine.goalDist(p.x, p.y, -d) > 9) return false;
    const hit = this.ai.keeper.read(p); if (hit && hit.t < 0.95) { const off = hit.y - p.y; if (Math.abs(off) > 0.45) return p.startDive(0, Math.sign(off) * clamp((Math.abs(off) - 1.2) / Math.max(hit.t, 0.14), 1, D.vMax), clamp(hit.z, 0.25, 2.3)); }
    const duel = this.match === this.shootout; if (Math.abs(m.y) > 0.3 && ((sp && sp.type === 'PENALTY') || hit || duel)) return p.startDive(0, Math.sign(m.y) * 4.6, 1.0);
    return duel;                                           // シュートアウトの GK は、タックルしない
  }

  placeSpot(d, a) {
    this.spot = { d, a }; const r = a * Math.PI / 180, x = this.side * (CONFIG.pitch.hx - Math.cos(r) * d), y = Math.sin(r) * d;
    if (!this.playerMode) { this.placeBall(x, y); return; }
    this.formation(); const p = this.active; p.reset(x, y, Math.atan2(-y, this.side * CONFIG.pitch.hx - x)); p.give(this.ball); Player.separate(this.players);   // 操作選手がボールを持って構える
  }
  placeBall(x, y) { this.origin = { x, y }; this.resetBall(); }
  /** R キー。マウステストではボールを元の位置へ、選手操作では全員を最初の配置へ戻す */
  resetBall() { if (this.matchMode) { if (this.match.reset) this.match.reset(); else this.cardAction(0); return; } if (this.playerMode) { this.formation(); return; } this.ball.place(this.origin.x, this.origin.y); this.clearPlay(); }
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
  /** 選手がいるモード (試合と練習)。マウステストだけ false */
  get playerMode() { return this.mode !== 'mouse'; }
  get matchMode() { return this.mode === 'match'; }
  /** この選手を今、人が動かしているか */
  humanControls(p) { return p === this.active && !(this.matchMode && this.autoPlay); }
  createPlayers() {
    const make = team => CONFIG.teams[team].players.map((o, i) => { const p = new Player({ ...o, team, id: `${team}-${o.number}`, lookIndex: i }); p.onEvent = (type, who, data) => this.onPlayerEvent(type, who, data); return p; });
    this.home = make('home'); this.away = make('away'); this.players = [...this.home, ...this.away];
    this.active = this.home.find(p => p.number === CONFIG.teams.home.start); this.receiver = null; this.shotLive = false; this.chargeKey = null; this.fouls = [];
    this.posts = [...this.goals.flatMap(g => g.capsules.filter(c => c.name === 'post').map(c => ({ x: c.ax, y: c.ay, r: c.r }))), ...this.umpires.map(u => ({ x: u.x, y: u.y, r: 0.30 }))];
    /** 反則の接続口。ここに関数を入れると、反則のたびに { type, player, x, y, time } が届く。試合では MatchManager につながる */
    this.foulHandler = null; this.bench = [];
  }

  /* ----- 試合用のチーム ----- */
  setSide(s) { this.side = s; this.dir = { home: s, away: -s }; }
  /** rosters = { home, away }。無ければ、選んだ人数のフォーメーションで作る */
  buildTeams(rosters) {
    const make = team => (rosters ? rosters[team] : this.fm.roster()).map(o => this.makePlayer(o, team));
    this.home = make('home'); this.away = make('away'); this.players = [...this.home, ...this.away]; this.bench = []; this.fouls = []; this.receiver = null; this.shotLive = false; this.chargeKey = null;
    this.locked = null; this.active = this.home.find(p => p.number === this.fm.starter) || this.home[0]; this.ai.reset(); this.foulHandler = f => this.match.foul(f); this.lockActive();
  }
  makePlayer(o, team) {
    const p = new Player({ ...o, team, id: `${team}-${o.number}` }); p.onEvent = (type, who, data) => this.onPlayerEvent(type, who, data);
    p.judgeTackle = (t, v) => { const human = this.humanControls(t), S = this.ai.skill(t.team), r = this.rules.judgeTackle(t, v, human ? 0.88 : S.win, human ? 0.8 : S.discipline); t.verdict = r.result === 'foul' ? r : null; return r.result; };
    return p;
  }
  /* ----- 選手交代 ----- */
  canSubstitute(p) { const M = this.match, sp = M.sp; return this.matchMode && M.full && M.subs[p.team] < CONFIG.match.subs && this[p.team].includes(p) && !p.ball && !(sp && sp.taker === p) && M.state !== 'FULLTIME'; }
  /** p を下げて、同じポジションに控えを入れる。控えは 16 番から順に、ベンチ側から走って入る */
  substitute(p) {
    if (!this.canSubstitute(p)) return null; const team = p.team, M = this.match, s = team === 'home' ? -1 : 1, number = Math.max(16, ...[...this.home, ...this.away, ...this.bench].filter(o => o.team === team).map(o => o.number + 1)), q = this.makePlayer({ number, role: p.role, x: p.home.x, y: p.home.y, lookIndex: number - 1 }, team);
    M.subs[team]++; q.isKeeper = p.isKeeper; q.reset(s * 12, CONFIG.pitch.hy + 0.8, -Math.PI / 2); for (const l of [this[team], this.players]) l[l.indexOf(p)] = q; p.plan = null; p.charge = null; p.action = null; p.request = null; this.bench.push(p); this.ai.jobs.delete(p); this.fm.locks.delete(p);
    p.target = { x: s * (12.5 + this.bench.filter(o => o.team === team).length * 1.4), y: 45.2, u: 0.9 }; if (this.receiver === p) this.receiver = null;
    if (this.active === p) { const lock = this.locked === p; if (lock) this.locked = null; this.active = q; this.chargeKey = null; if (lock) { this.locked = q; this.lockNumber = q.number; } } return q;
  }
  /** スローインの並び。中盤の 1〜2 人だけが中央で向かい合う */
  lineUp() {
    this.dropAll(); this.clearGoals(); this.receiver = null; this.shotLive = false; this.kickSide = this.side; this.ai.reset(); this.kicker.cancel(); this.ui.hideToast(); this.ui.hideFoul();
    for (const team of ['home', 'away']) {
      const d = this.dir[team], face = d > 0 ? 0 : Math.PI; let n = 0;
      for (const p of this[team]) { const mid = p.role === 'MF' && n < 2 ? n++ : -1, q = mid === 0 ? { x: -1.5 * d, y: 0.2 } : mid === 1 ? { x: -4.5 * d, y: -3.4 * d } : { x: p.home.x * d, y: p.home.y * d }; p.reset(q.x, q.y, face); p.target = { x: q.x, y: q.y, u: 0.5 }; }
    }
    this.active = this.locked || this.home.find(p => p.role === 'MF') || this.home.find(p => !p.isKeeper) || this.home[0];
  }
  dropAll() { for (const p of [...this.players, this.referee]) { p.loseBall(); p.plan = null; p.protect = null; if (p.action && (p.action.launch || p.action.type === 'pickup' || p.action.type === 'solo' || p.action.type === 'bounce')) p.action = null; } this.ball.carriedBy = null; this.chargeKey = null; }
  cancelCharges() { for (const p of this.players) { p.charge = null; p.plan = null; } this.chargeKey = null; }
  clearGoals() { this.ballView.trail.length = 0; this.goals.forEach(g => { g.inside = false; g.contact = null; g.touching = false; }); this.umpires.forEach(u => u.reset()); }
  signal(side, type) { this.umpires.filter(u => u.side === side).forEach(u => u.signal(type)); }
  recordFoul(f) { this.fouls.push({ ...f, time: this.time }); if (this.fouls.length > 50) this.fouls.shift(); }
  showCard(p, color) { this.referee.action = { type: 'card', t: 0, dur: 2.0, color }; this.referee.target = { x: p.x + (p.x > 0 ? -2.6 : 2.6), y: p.y + (p.y > 0 ? -1.6 : 1.6), u: 1.3 }; this.referee.lookAt = { x: p.x, y: p.y }; }
  /** 退場。ベンチへ歩かせ、GK なら代わりを立てる */
  sendOff(p) {
    p.loseBall(); p.action = null; p.plan = null; p.charge = null; for (const l of [this[p.team], this.players]) { const i = l.indexOf(p); if (i >= 0) l.splice(i, 1); }
    this.bench.push(p); p.target = { x: (p.team === 'home' ? -1 : 1) * (12.5 + this.bench.filter(q => q.team === p.team).length * 1.4), y: 45.2, u: 0.9 }; this.ai.jobs.delete(p);
    if (p.isKeeper) { const q = this[p.team].reduce((a, o) => o.home.x < a.home.x ? o : a); p.isKeeper = false; q.isKeeper = true; p.deputy = q; }
    if (this.active !== p) return; if (this.locked === p && p.out && p.out.type === 'black') return;                                                  // 個人操作でシンビンに入ったら、戻るまで待つ
    const was = !!this.locked; this.locked = null; this.control(AIController.nearest(this.home, this.ball.x, this.ball.y).p); if (was) { this.locked = this.active; this.lockNumber = this.active.number; }
  }
  bringBack(p) { this.bench.splice(this.bench.indexOf(p), 1); this[p.team].push(p); this.players.push(p); if (p.deputy) { p.deputy.isKeeper = false; p.isKeeper = true; p.deputy = null; } p.target = null; p.stamina = CONFIG.stamina.max; }
  /** 審判とベンチの選手 */
  stepOthers(dt) {
    const r = this.referee, b = this.ball, m = this.match;
    if (!r.target || r.action === null || r.action.type !== 'card') { const s = this.refSide = Math.abs(b.y) > 24 ? -Math.sign(b.y) : this.refSide || 1, x = b.x - this.side * 5, y = b.y + s * 11; r.target = { x: clamp(x, -62, 62), y: clamp(y, -39, 39) }; r.lookAt = b; }
    const go = (p, t, u) => { const dx = t.x - p.x, dy = t.y - p.y, d = Math.hypot(dx, dy); p.intent = d < 0.6 ? { x: 0, y: 0, dash: false } : { x: dx / d * Math.min(1, d / 6 + 0.25) * u, y: dy / d * Math.min(1, d / 6 + 0.25) * u, dash: false }; };
    if (m.state === 'THROW_IN') r.intent = { x: 0, y: 0, dash: false }; else go(r, r.target, 1); r.step(dt, null);
    for (const p of this.bench) { go(p, p.target, 0.8); p.lookAt = b; p.step(dt, null); p.constrain(this.posts); }
  }
  setControl(mode) {
    if (this.matchMode && mode !== 'match') this.match.stop();
    this.mode = mode; this.ballView.visual = mode !== 'mouse' ? CONFIG.ball.visualHeld : CONFIG.ball.visual; this.input.enabled = mode !== 'mouse'; this.input.clear(); this.ui.syncControl(mode); this.ui.setPlacing(false);
    this.dropAll();
    if (mode === 'match') { this.clearPlay(); this.match.start(); this.ui.syncSide(); return; }
    this.setSide(this.side); if (this.players.length !== 10 || this.foulHandler) this.createPlayers();
    if (mode === 'player') this.formation(); else this.placeSpot(this.spot.d, this.spot.a); this.ui.syncSide(); this.ui.syncScore();
  }
  /** 観戦: ホームも CPU が動かす */
  setAutoPlay(v) { this.autoPlay = v; if (v !== (this.style === 'watch')) this.style = $('app').dataset.style = v ? 'watch' : 'team'; for (const p of this.home) { p.charge = null; p.plan = null; p.thinkTimer = 0; } this.chargeKey = null; this.tv.prompt(''); this.ui.syncAuto(); }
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
  /** 観戦から、チーム操作に乱入する */
  takeControl() { if (!this.autoPlay || this.session === 'demo') return; this.setStyle('team'); if (this.matchMode && this.match.full) { const b = this.ball, h = b.carriedBy; this.control(h && h.team === 'home' ? h : AIController.nearest(this.home, b.x, b.y).p); } this.tv.banner('TAKE CONTROL', `${CONFIG.teams.home.abbr} の操作を開始`, 'info', 1.6); }
  /** 操作方法 (かんたん / くわしい) を画面と入力へ反映する */
  syncAssist() { const s = this.assist.simple; $('app').classList.toggle('easy', s); InputManager.pad = s ? CONFIG.padSimple : CONFIG.pad; this.helper.clear(); this.active.charge = null; this.chargeKey = null; this.ui.layout(); }
  /** ボールに最も近いホームの選手へ切り替える。すでに最も近ければ、2 番目の選手へ */
  switchPlayer() {
    if (this.locked || this.active.ball || (this.match.sp && this.match.sp.taker === this.active)) return;
    const b = this.ball, d = p => Math.hypot(p.x - b.x, p.y - b.y) + (this.matchMode && p.isKeeper ? 9 : 0); const L = [...this.home].sort((a, p) => d(a) - d(p)); this.control(L[0] === this.active && this.assist.simple && L[1] ? L[1] : L[0]);
  }
  control(p) { if (p === this.active || (this.locked && p !== this.locked)) return; const old = this.active; old.charge = null; old.intent = { x: 0, y: 0, dash: false }; this.active = p; this.chargeKey = null; if (this.receiver === p) this.receiver = null; }
  /** タックルの練習用: 近くのアウェイ選手にボールを持たせる */
  giveToOpponent() {
    if (!this.playerMode) return;
    const a = this.active, d = p => Math.hypot(p.x - a.x, p.y - a.y), t = this.away.filter(p => p.role !== 'GK').reduce((m, p) => d(p) < d(m) ? p : m);
    for (const p of this.players) p.loseBall(); this.clearPlay(); this.shotLive = false; t.stunTimer = 0; t.give(this.ball); this.phase = 'flight';
  }

  handleInput(dt) {
    const I = this.input, p = this.active; I.update(dt);
    if (this.session === 'demo') { I.endFrame(); return; }
    if (I.pressed('reset')) this.resetBall(); if (I.pressed('view')) this.nextView();
    if (!this.playerMode) {
      if (I.pressed('switch')) this.choose('camera', this.camera.mode === 'broadcast' ? 'tactical' : 'broadcast');
      if (I.pressed('cancel')) { this.kicker.cancel(); this.ui.setPlacing(false); }
      I.endFrame(); return;
    }
    if (I.pressed('switch') && !this.assist.simple) this.switchPlayer();
    if (this.matchMode && this.handleMatchInput(I)) { this.helper.clear(); this.ui.syncGuide(I, this.active); I.endFrame(); return; }
    const q = this.active, m = this.camera.toPitch(I.moveVector()); q.intent = { x: m.x, y: m.y, dash: I.isDown('dash') }; q.lookAt = null;
    if (I.pressed('cancel')) { q.charge = null; this.chargeKey = null; }
    this.helper.drive(q, m, I, dt);
    this.ui.syncGuide(I, q); I.endFrame();
  }

  /** 試合だけの操作。true を返すと、通常の選手操作は行わない */
  handleMatchInput(I) {
    const M = this.match, p = this.active, sp = M.sp; if (this.autoPlay) { this.handleWatchInput(I); return true; } if (!this.home.includes(p)) return true;       // 退場中
    if (sp && sp.taker === p) {                            // 自分のセットプレー
      if (!this.assist.simple && I.pressed('solo') && M.soloAndGo(p)) return true; if (!sp.ready) return true;
      if (I.pressed('handpass') && !M.full) return true;
      if (I.pressed('handpass')) { const t = this.ai.assistTarget(p, sp), S = this.ai.skill('home'); if (sp.type === 'KICKOUT') { const to = this.ai.keeper.kickout(p, S, t && t.player || this.ai.keeper.kickoutTarget(p, S)); if (to) this.nextReceiver = to; } else if (t && sp.type !== 'PENALTY') { this.nextReceiver = t.player; this.ai.kickPass(p, t.player, S, sp.x, sp.y, this.ball.r, true); } return true; }
      return false;
    }
    if (!this.assist.simple && I.pressed('mark') && M.declareMark(p)) return true;
    return M.state === 'THROW_IN' || M.state === 'HALFTIME' || M.state === 'FULLTIME';
  }

  /** 観戦のキー: 倍速、戦術、天候、時間帯、乱入 */
  handleWatchInput(I) {
    const next = (list, v) => list[(list.indexOf(v) + 1) % list.length], T = Object.keys(CONFIG.ai.tactic);
    ['1', '1.5', '2'].forEach((v, i) => { if (I.pressed('speed' + (i + 1))) this.set('speed', v); });
    if (I.pressed('tacticHome')) this.choose('tactic', next(T, this.tactic)); if (I.pressed('tacticAway')) this.choose('awayTactic', next(['auto', ...T], this.awayTactic));
    if (I.pressed('nextWeather')) this.choose('weather', next(['clear', 'rain', 'fog', 'wind'], this.weather.type)); if (I.pressed('nextTime')) this.choose('time', next(['day', 'dusk', 'night'], this.light.time));
    if (I.pressed('takeover')) this.takeControl();
  }

  /** 選手を 1 ステップ進め、ルーズボールの捕球を調べる */
  stepPlayers(dt) {
    if (this.matchMode) { this.stepMatchPlayers(dt); return; }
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
  stepMatchPlayers(dt) {
    const b = this.ball, M = this.match; for (const p of this.players) p.step(dt, M.live ? (p.team === 'home' ? this.away : this.home) : null);
    this.stepOthers(dt); Player.separate(this.players); const sp = M.sp;
    for (const p of this.players) { p.constrain(this.posts); if (sp && sp.placed && p.team !== sp.team && !(sp.type === 'PENALTY' && p.isKeeper)) { const dx = p.x - sp.x, dy = p.y - sp.y, d = Math.hypot(dx, dy) || 1, R = CONFIG.rules.freeDistance - 1; if (d < R) { p.x += dx / d * Math.min(7 * dt, R - d); p.y += dy / d * Math.min(7 * dt, R - d); } } }   // 相手はボールから離れる
    if (b.carriedBy || !M.live) return;
    for (const p of this.players) if (p.isKeeper && M.canTouch(p)) { const r = this.ai.keeper.save(p, b); if (r) { this.keeperTouch(p, r); if (b.carriedBy || !M.live) return; } }
    const f = this.rules.flight, early = f && f.kickout && !f.cleared && !f.opp;           // CPU の味方は、アークを越える前のキックアウトに触らず見送る
    let best = null, bd = 1e9; for (const p of this.players) if (p.canCatch(b) && M.canTouch(p) && !(early && p.team === f.team && !this.humanControls(p))) { const d = Math.hypot(p.x - b.x, p.y - b.y) - (this.humanControls(p) ? 0.12 : this.ai.skill(p.team).hands); if (d < bd) { bd = d; best = p; } }
    if (!best) return; const s = Math.hypot(b.vx - best.vx, b.vy - best.vy, b.vz), own = f && f.team === best.team;
    const miss = best.isKeeper ? smooth(20, 34, s) * 0.55 : own ? smooth(20, 32, s) * 0.8 : smooth(13, 24, s) * 0.82;                                    // 速いボールほど、捕れずに弾く
    if (Math.random() < miss) this.deflect(best, 0.30); else this.catchFor(best);
  }
  catchFor(p) { const low = this.ball.z < CONFIG.hold.groundZ; if (!low) this.caught = p; p.catchBall(this.ball); if (low) this.match.onCatch(p); }
  /** 体や手に当たって向きが変わる。keep = 残る速さの割合 */
  deflect(p, keep) {
    const b = this.ball, v = Math.hypot(b.vx, b.vy), a = Math.atan2(b.y - p.y, b.x - p.x) * 0.5 + (Math.random() - 0.5) * 1.6 + (Math.cos(Math.atan2(b.y - p.y, b.x - p.x)) < 0 ? Math.PI * 0.5 : 0); p.catchCooldown = 0.32; this.rules.touch(p); this.shotLive = false; this.sound.playTackle();
    b.release({ vx: b.vx * keep * 0.4 + Math.cos(a) * v * keep * 0.7, vy: b.vy * keep * 0.4 + Math.sin(a) * v * keep * 0.7, vz: 1.5 + Math.random() * 2.5, wx: 4, wy: -3, wz: 2 }); if (this.match.lastKick) this.match.hooter();
  }
  keeperTouch(p, r) {
    const b = this.ball, d = this.dir[p.team]; p.catchCooldown = 0; p.rate('save'); if (r === 'catch') { p.action = null; this.tv.banner('SAVE!', `${CONFIG.teams[p.team].abbr} の GK がキャッチ`, 'info', 1.2); this.catchFor(p); return; }
    const gap = Math.abs(b.x + d * CONFIG.pitch.hx), tip = Math.abs(b.y) > 1.7 && Math.abs(b.y) + gap * 2.6 > 4.2 && Math.random() < 0.5;                                      // ポストの外へかき出す (45m キックになる)
    const wide = Math.abs(b.y) > 1.2 || Math.random() < 0.6; this.rules.touch(p); this.shotLive = false; p.catchCooldown = 0.45; this.sound.playTackle(); this.tv.banner('SAVE!', `${CONFIG.teams[p.team].abbr} の GK が弾いた`, 'info', 1.2);
    const side = tip ? Math.sign(b.y) : Math.sign(b.y - p.y) || 1; if (tip) b.release({ vx: -d * 3.2, vy: side * 9.5, vz: 1.2, wx: 5, wy: 4, wz: 0 }); else b.release({ vx: d * (2 + Math.random() * 5) * (wide ? 0.5 : 1), vy: side * (wide ? 6 + Math.random() * 4 : 2 + Math.random() * 3), vz: 2 + Math.random() * 3, wx: 5, wy: 4, wz: 0 }); if (this.match.lastKick) this.match.hooter();
  }
  /** ハンドパスの受け手は、ボールの進路に最も近い点へ寄る */
  runToPass(p, dt) {
    const b = this.ball; this.receiveT -= dt; if (b.carriedBy || this.receiveT <= 0 || this.phase === 'dead') { this.receiver = null; return; }
    const v2 = b.vx * b.vx + b.vy * b.vy, t = v2 > 1 ? clamp(((p.x - b.x) * b.vx + (p.y - b.y) * b.vy) / v2, 0, 1.2) : 0, dx = b.x + b.vx * t - p.x, dy = b.y + b.vy * t - p.y, d = Math.hypot(dx, dy);
    if (d > 0.45) p.intent = { x: dx / d, y: dy / d, dash: false };
  }
  checkCarryOut(b) {
    const P = CONFIG.pitch, r = b.r; if (this.phase === 'dead' || (Math.abs(b.x) < P.hx + r && Math.abs(b.y) < P.hy + r)) return;
    const p = b.carriedBy; if (p.placed) return;
    if (this.matchMode) { if (!this.match.live) return; const s = Math.sign(b.x) || 1, end = Math.abs(b.x) >= P.hx + r; this.rules.lastTouch = p; p.loseBall(0.6); p.action = null; b.release({ vx: p.vx * 0.5, vy: p.vy * 0.5, vz: 0, wx: 0, wy: 0, wz: 0 }); this.match.onOut(end ? { line: 'end', side: s, x: s * P.hx, y: b.y, z: b.z, between: Math.abs(b.y) < CONFIG.goal.width / 2, under: true } : { line: 'side', side: s, x: b.x, y: b.y }, p); return; }
    p.loseBall(0.6); p.action = null; b.release({ vx: p.vx * 0.5, vy: p.vy * 0.5, vz: 0, wx: 0, wy: 0, wz: 0 }); this.shotLive = false; this.finish({ type: 'carryOut', side: Math.sign(b.x) || 1 });
  }

  /** 選手に起きたことを、音・芝の飛沫・通知・試合の状態へ反映する */
  onPlayerEvent(type, p, d) {
    const b = this.ball, S = this.sound, wet = this.weather.wet, puff = (x, y, dx, dy, k) => this.particles.burst(x, y, dx, dy, k, wet, TextureFactory.wear(x, y)), fx = Math.cos(p.facingAngle), fy = Math.sin(p.facingAngle);
    const loose = () => { this.phase = 'flight'; this.origin = { x: b.x, y: b.y }; this.kickSide = b.vx >= 0 ? 1 : -1; this.ballView.trail.length = 0; };
    if (type === 'pickup') { S.playSoloBounce(0.35); puff(b.x, b.y, fx, fy, 0.06); if (p.team === 'home') this.control(p); if (this.matchMode) this.receiver = null; }   // すくい始めた時点で操作を移す
    else if (type === 'possession') { this.phase = 'flight'; this.shotLive = false; this.receiver = null; if (p.team === 'home') this.control(p); if (this.caught === p) { this.caught = null; this.match.onCatch(p); } else if (this.matchMode && p.team === 'away') this.autoSwitch(); }
    else if (type === 'touch') { S.playSoloBounce(d.type === 'bounce' ? 1 : 0.8); puff(b.x, b.y, fx, fy, d.type === 'bounce' ? 0.12 : 0.05); if (this.matchMode) this.match.onTouch(p, d.type); }
    else if (type === 'handpass') { S.playHandpass(); loose(); if (this.matchMode) this.match.onRelease(p, 'handpass', b); this.shotLive = false; this.receiver = d.target || null; this.receiveT = CONFIG.action.handpass.receive; }
    else if (type === 'kick') { S.playKick(0.35 + 0.65 * d.ratio); loose(); this.shotLive = true; puff(b.x, b.y, fx, fy, 0.30 + 0.60 * d.ratio); if (this.matchMode) this.afterKick(p, d); }
    else if (type === 'lunge') puff(p.x, p.y, fx, fy, 0.05);
    else if (type === 'tackle') { S.playTackle(); p.rate('tackle'); d.victim.rate('turnover'); loose(); if (this.matchMode) this.match.onRelease(p, 'loose', b); this.shotLive = false; puff(d.victim.x, d.victim.y, fx, fy, 0.22); }
    else if (type === 'foul') this.onFoul({ type: d.type, player: p, victim: d.victim, x: p.x, y: p.y, time: this.time });
  }
  /** 蹴ったあと: 記録し、キックアウトとセットプレーのパスでは受け手へ操作を移す */
  afterKick(p, d) {
    this.match.onRelease(p, 'kick', d.launch); this.shotLive = !!(this.rules.flight && this.rules.flight.shot) || this.rules.flight.kickout; const to = this.nextReceiver; this.nextReceiver = null; if (p.team !== 'home' || this.autoPlay) return;
    const r = to || (p.isKeeper ? this.home.filter(q => q !== p).map(q => ({ q, d: Math.hypot(q.x - this.ball.x - d.launch.vx * 1.6, q.y - this.ball.y - d.launch.vy * 1.6) })).sort((a, b) => a.d - b.d).map(o => o.q)[0] : null); if (r && this.home.includes(r)) { this.control(r); this.receiver = r; this.receiveT = 4; }
  }
  /** 相手に渡ったとき、操作選手が遠い (または GK) なら、近い味方へ移す */
  autoSwitch() { const b = this.ball, a = this.active; if (this.autoPlay || this.locked || !this.assist.autoSwitch || !this.match.full || this.match.sp) return; if (a.isKeeper || Math.hypot(a.x - b.x, a.y - b.y) > 16) { const n = AIController.nearest(this.home.filter(p => !p.isKeeper), b.x, b.y); if (n.p) this.control(n.p); } }
  /** 反則の入口。練習では警告と笛だけ。試合では foulHandler から MatchManager へ渡る */
  onFoul(foul) {
    if (this.matchMode) { if (this.foulHandler) this.foulHandler(foul); return; }
    this.fouls.push(foul); if (this.fouls.length > 50) this.fouls.shift();
    this.ui.foulToast(FOULS[foul.type].title, FOULS[foul.type].sub); this.sound.playWhistle('short');
    if (this.foulHandler) this.foulHandler(foul);
  }

  /** 物理 1 ステップ */
  stepPhysics(dt) {
    const b = this.ball, x = b.x, y = b.y, z = b.z;
    if (this.playerMode) this.stepPlayers(dt);
    if (b.carriedBy) { if (this.matchMode && this.match.live) this.rules.track(b, this.players, this.dir); this.checkCarryOut(b); return; }
    if (this.phase === 'idle' && b.speed === 0) return;
    b.step(dt);
    for (const g of this.goals) { const hit = g.interact(b, x * g.side - CONFIG.pitch.hx, dt); if (hit && this.weather.wet > 0.4) for (let i = 0; i < 26; i++) this.particles.add('water', b.x, b.y, b.z, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4, Math.random() * 2, 0.5, 0.012, 0); }
    if (this.matchMode) { if (this.match.live) { this.rules.track(b, this.players, this.dir); const c = this.rules.crossing(x, y, z, b); if (c) this.match.onOut(c, null); } return; }
    if (this.phase === 'flight') {
      const r = this.judge.check(x, y, z, b, this.origin);
      if (r) this.finish(r); else if (b.onGround && b.speed < 0.08) { b.place(b.x, b.y); this.phase = 'idle'; this.origin = { x: b.x, y: b.y }; }
    }
  }

  update(dt) {
    this.time += dt; this.dt = dt; this.handleInput(dt); if (this.matchMode) { this.match.update(dt); this.ai.update(dt); } this.weather.update(dt); this.light.update(dt, this.weather);
    this.acc += dt; const h = CONFIG.physics.step; let n = 0;
    while (this.acc >= h && n < 40) { this.stepPhysics(h); this.netAcc = (this.netAcc || 0) + h; if (this.netAcc >= h * 2) { this.goals.forEach(g => g.step(this.netAcc, this.weather)); this.netAcc = 0; } this.acc -= h; n++; }
    if (n === 40) this.acc = 0;
    if (this.phase === 'dead' && !this.matchMode) { this.deadT += dt; if (this.deadT > this.result.hold) this.restart(); }
    this.pitch.cheer *= Math.exp(-dt * 0.32); if (this.ball.onGround) this.particles.spray(this.ball, this.weather.wet, dt);
    this.particles.update(dt, this.weather); this.umpires.forEach(u => u.update(dt, this.time)); if (this.ball.carriedBy) this.ballView.trail.length = 0; else this.ballView.pushTrail(this.ball, dt);
    if (this.playerMode) for (const p of this.drawn()) this.playerView.update(p, dt, this.time); if (this.style === 'pro') this.guideZone(dt);
    if (this.session === 'demo' && this.match.state === 'FULLTIME' && this.match.t > 4) { this.startDemo(); return; }
    this.touch.frame(); this.camera.update(dt, this.focus()); this.ui.frame(this.camera, this.weather); if (this.matchMode) this.tv.frame(this.match, dt);
  }
  /** 個人操作の担当エリア: ボールの位置と戦術から決まる、この選手がいるべき場所 */
  guideZone(dt) {
    const p = this.active, m = this.match; this.zone = null; if (!m.full || m.state !== 'PLAYING' || p.ball || !this.home.includes(p)) return;
    const d = this.dir.home, T = this.ai.tactic('home'), t = p.isKeeper ? this.ai.keeper.spot(p) : this.fm.anchor(p, this.ai.bx, this.ai.by, d, this.ai.attack.home, T), q = Math.hypot(t.x - p.x, t.y - p.y), R = CONFIG.rating.zoneRadius;
    this.zone = { x: t.x, y: t.y, d: q, inside: q < R }; if (q < R && p.speed > 0.5) p.rate('zone', dt);
  }
  /** 描く人の一覧。試合では審判とベンチの選手も含む */
  drawn() { return !this.playerMode ? [] : this.matchMode ? [...this.players, this.referee, ...this.bench] : this.players; }

  /** 観戦の個人カメラが追う選手: ボールを持つ選手。離れている間は、最後に持っていた選手 */
  get watched() { const h = this.ball.carriedBy; if (h && this.players.includes(h)) this.star = h; return this.players.includes(this.star) ? this.star : this.active; }
  /** 試合中の注視点。操作選手が遠いときは、ボールの近くまで引き寄せた点を使う */
  matchFocus() {
    const b = this.ball, M = this.match, p = this.autoPlay ? this.watched : this.active, f = this.rules.flight, holder = b.carriedBy && this.dir[b.carriedBy.team] ? b.carriedBy : null, sp = M.sp, team = sp ? sp.team : holder ? holder.team : f ? f.team : 'home', side = this.dir[team];
    const out = { ball: [b.x, b.y, b.z], vel: [b.vx, b.vy, b.vz], phase: 'play', side, target: null, wide: 36, self: this.players.includes(p) ? p : null, attack: M.viewSide, near: M.viewNear || 0 }, flag = M.signalSide;
    if (flag) { out.phase = 'signal'; out.side = flag; } else if (sp && sp.type === 'KICKOUT' && !sp.placed && sp.delay > 1 && sp.t > 0.2) { out.phase = 'signal'; out.side = -side; }
    else if (this.shotLive && !holder && b.z > 0.6) { out.phase = 'flight'; out.side = b.vx >= 0 ? 1 : -1; }
    const dx = p.x - b.x, dy = p.y - b.y, d = Math.hypot(dx, dy), far = sp ? 6 : 15, k = d > far ? far / d : 1; out.player = k < 1 ? { x: b.x + dx * k, y: b.y + dy * k, vx: p.vx * k, vy: p.vy * k } : p;
    if (sp && sp.type === 'KICKOUT' && out.phase === 'play') { out.player = { x: b.x + side * 26, y: 0, vx: 0, vy: 0 }; out.wide = 58; }            // キックアウトは、狙う先のアーク付近まで見せる
    out.aiming = (!!p.charge && Math.abs(wrapAngle(Math.atan2(-p.y, side * CONFIG.pitch.hx - p.x) - p.facingAngle)) < 0.7) || (sp && ['PENALTY', 'FORTY_FIVE', 'FREE_KICK', 'MARK'].includes(sp.type) && RuleEngine.goalDist(sp.x, sp.y, side) < 56);
    return out;
  }

  focus() {
    if (this.matchMode) return this.matchFocus();
    const b = this.ball, s = this.kicker.shot; let phase = this.phase, side = this.side;
    if (this.kicker.drag) phase = 'aim'; if (s) side = s.side; if (phase === 'flight') side = this.kickSide;
    if (phase === 'dead') { const goalEnd = this.isGoalEnd(this.result.type); side = this.result.side; phase = goalEnd && this.deadT > 0.75 ? 'signal' : 'flight'; }
    const f = { ball: [b.x, b.y, b.z], vel: [b.vx, b.vy, b.vz], phase, side, target: s ? s.land : null, attack: this.side };
    if (this.playerMode) { f.self = this.active; const p = this.active, gx = this.side * CONFIG.pitch.hx; f.player = p; f.aiming = !!p.charge && Math.abs(wrapAngle(Math.atan2(-p.y, gx - p.x) - p.facingAngle)) < 0.7;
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
    const players = this.drawn().filter(p => cam.project(p.x, p.y, 1, this.pv = this.pv || {}) && this.pv.x > -160 && this.pv.x < W + 160 && this.pv.y > -120 && this.pv.y < H + 160), P = this.active;   // 画面に入る人だけ描く
    if (cam.mode === 'tactical' && this.playerMode) for (const p of players) { const T = CONFIG.teams[p.team]; if (T) this.playerView.band(br, p.x, p.y, 0, 1.15, 0, TAU, T.color); }   // 俯瞰では選手が小さいので、足元にチームの色を置く
    players.forEach(p => this.playerView.drawShadow(br, p)); this.ballView.drawShadow(br, b);
    const mine = this.playerMode && this.session !== 'demo' && !(this.matchMode && this.autoPlay) && this.players.includes(P); if (this.matchMode) this.match.drawGround(br, this.time); if (this.style === 'pro' && this.zone && mine) this.playerView.drawZone(br, P, this.zone, this.time);
    if (mine) this.playerView.drawGroundHud(br, P, this.time, this.passHint(P));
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
    this.particles.draw(br); if (this.matchMode) this.match.drawAir(br, this.time); if (mine) { this.playerView.drawOverlay(br, P, this.time); if (P.request) this.playerView.drawCall(br, P, this.time); } else if (!this.playerMode) this.kicker.draw(br);
    if (this.playerMode && cam.mode === 'player' && !this.menu.screen) this.playerView.drawBallPointer(br, b, P, this.ui.safe);
    weather.drawWind(ctx, cam, { x: b.x, y: b.y }, this.dt || 0, light); weather.drawSplashes(ctx, cam, W, H, this.dt || 0, light); weather.drawMist(ctx, cam, W, H, light); weather.drawRain(ctx, cam, W, H, light); this.drawLampGlow(W, H); if (this.matchMode) this.minimap.draw(this);
  }

  /** パスの相手の目印。セットプレーでは J で蹴る相手 */
  passHint(P) { const plan = this.helper.plan; if (P.charge && plan && plan.mate) return { player: plan.mate }; if (!P.hasBall || P.charge || (this.matchMode && this.autoPlay)) return null; const sp = this.match.sp; if (P.placed) return sp && sp.ready && sp.type !== 'PENALTY' ? this.ai.assistTarget(P, sp) : null; return this.assist.simple ? this.helper.handTarget(P, P.intent) : P.passTarget(this.home); }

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

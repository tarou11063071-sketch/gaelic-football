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
    this.kicker = new KickController(this, this.canvas); this.ui = new UIPanel(this);
    this.ball.onBounce = v => { const b = this.ball, h = Math.hypot(b.vx, b.vy) || 1; if (v > 1.4) this.particles.burst(b.x, b.y, b.vx / h, b.vy / h, clamp((v - 1) / 17, 0, 0.8), this.weather.wet, TextureFactory.wear(b.x, b.y)); };
    this.ball.onHit = (name, v) => { if (this.phase === 'flight' && v > 2) this.ui.toast(name === 'bar' ? 'CROSSBAR（クロスバー直撃）' : 'POST（ポスト直撃）', '跳ね返りはそのまま続行', '#e8e6dc', 1.5); };
    addEventListener('resize', () => this.resize());
  }

  async start() {
    const bar = $('bar').firstElementChild;
    await this.pitch.init((p, msg) => { bar.style.width = (p * 100).toFixed(0) + '%'; $('loadMsg').textContent = msg; });
    this.set('time', 'day'); this.set('weather', 'clear'); this.set('camera', 'broadcast');
    this.ui.syncKick(); this.ui.syncWind(); this.ui.syncScore(); this.resize(); this.placeSpot(42, 0); this.settle();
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
    this.dpr = d; this.camera.resize(W, H, inset); $('app').style.setProperty('--cx', (W - inset) / 2 + 'px'); this.canvas.width = Math.round(W * d); this.canvas.height = Math.round(H * d);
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
    if (group === 'time') this.light.time = v; else if (group === 'weather') this.weather.set(v); else if (group === 'camera') this.camera.mode = v;
    this.ui.syncGroup(group, v);
  }
  placeSpot(d, a) { this.spot = { d, a }; const r = a * Math.PI / 180; this.placeBall(this.side * (CONFIG.pitch.hx - Math.cos(r) * d), Math.sin(r) * d); }
  placeBall(x, y) { this.origin = { x, y }; this.resetBall(); }
  resetBall() {
    this.ball.place(this.origin.x, this.origin.y); this.phase = 'idle'; this.result = null; this.ballView.trail.length = 0; this.kicker.cancel(); this.ui.hideToast();
    this.goals.forEach(g => { g.inside = false; g.contact = null; g.touching = false; }); this.umpires.forEach(u => u.reset());
  }
  canKick() { return this.phase === 'idle' || (this.phase === 'flight' && this.ball.onGround && this.ball.speed < 4); }

  kick(s) {
    const b = this.ball; this.origin = { x: b.x, y: b.y }; Object.assign(b, s.launch); b.z = Math.max(b.z, b.r + 0.02); b.onGround = false; this.phase = 'flight'; this.kickSide = s.side; this.ballView.trail.length = 0;
    this.particles.burst(b.x, b.y, s.dir.x, s.dir.y, 0.18 + s.power * 0.75, this.weather.wet, TextureFactory.wear(b.x, b.y));
  }

  finish(r) {
    const R = RESULTS[r.type]; this.phase = 'dead'; this.deadT = 0; this.result = { ...r, ...R };
    this.ui.toast(R.title, R.sub, R.flag, r.type === 'sideline' ? 2.2 : 4.4); this.ui.syncScore();
    this.pitch.cheer = Math.max(this.pitch.cheer, R.cheer);
    if (r.type !== 'sideline') this.umpires.filter(u => u.side === r.side).forEach(u => u.signal(r.type));
  }

  /** 物理 1 ステップ */
  stepPhysics(dt) {
    const b = this.ball, x = b.x, y = b.y, z = b.z;
    if (this.phase === 'idle' && b.speed === 0) return;
    b.step(dt);
    for (const g of this.goals) { const hit = g.interact(b, x * g.side - CONFIG.pitch.hx, dt); if (hit && this.weather.wet > 0.4) for (let i = 0; i < 26; i++) this.particles.add('water', b.x, b.y, b.z, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4, Math.random() * 2, 0.5, 0.012, 0); }
    if (this.phase === 'flight') {
      const r = this.judge.check(x, y, z, b, this.origin);
      if (r) this.finish(r); else if (b.onGround && b.speed < 0.08) { b.place(b.x, b.y); this.phase = 'idle'; this.origin = { x: b.x, y: b.y }; }
    }
  }

  update(dt) {
    this.time += dt; this.dt = dt; this.weather.update(dt); this.light.update(dt, this.weather);
    this.acc += dt; const h = CONFIG.physics.step; let n = 0;
    while (this.acc >= h && n < 40) { this.stepPhysics(h); this.netAcc = (this.netAcc || 0) + h; if (this.netAcc >= h * 2) { this.goals.forEach(g => g.step(this.netAcc, this.weather)); this.netAcc = 0; } this.acc -= h; n++; }
    if (n === 40) this.acc = 0;
    if (this.phase === 'dead') { this.deadT += dt; if (this.deadT > this.result.hold) this.resetBall(); }
    this.pitch.cheer *= Math.exp(-dt * 0.32); if (this.ball.onGround) this.particles.spray(this.ball, this.weather.wet, dt);
    this.particles.update(dt, this.weather); this.umpires.forEach(u => u.update(dt, this.time)); this.ballView.pushTrail(this.ball, dt);
    this.camera.update(dt, this.focus()); this.ui.frame(this.camera, this.weather);
  }

  focus() {
    const b = this.ball, s = this.kicker.shot; let phase = this.phase, side = this.side;
    if (this.kicker.drag) phase = 'aim'; if (s) side = s.side; if (phase === 'flight') side = this.kickSide;
    if (phase === 'dead') { const goalEnd = this.result.type !== 'sideline'; side = this.result.side; phase = goalEnd && this.deadT > 0.75 ? 'signal' : 'flight'; }
    return { ball: [b.x, b.y, b.z], vel: [b.vx, b.vy, b.vz], phase, side, target: s ? s.land : null };
  }

  render() {
    const { ctx, camera: cam, light, weather, brush: br, ball: b } = this, W = cam.W, H = cam.H;
    this.pitch.render(cam, light, weather, this.time, this.glRatio);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    /* 地面の影 */
    const inView = side => { const a = {}; return cam.project(side * 71, 0, 2, a) && a.x > -W * 0.6 && a.x < W * 1.6; };
    const goals = this.goals.filter(g => inView(g.side)), umps = this.umpires.filter(u => inView(u.side));
    goals.forEach(g => g.drawShadow(br)); umps.forEach(u => u.drawShadow(br)); this.flags.forEach(f => f.drawShadow(br)); this.ballView.drawShadow(br, b);
    /* 奥から順に描く */
    const vis = light.sunVisible(b.x - light.cur.sunDir[0] / light.cur.sunDir[2] * b.z, b.y - light.cur.sunDir[1] / light.cur.sunDir[2] * b.z), depth = (x, y) => (x - cam.px) * cam.F[0] + (y - cam.py) * cam.F[1];
    const drawBall = () => { this.ballView.drawTrail(ctx, cam, light); this.ballView.draw(ctx, cam, light, b, vis); };
    const items = [...umps.map(u => ({ d: depth(u.x, u.y), f: () => u.draw(br) })), ...this.flags.map(f => ({ d: depth(f.x, f.y), f: () => f.draw(br, weather) }))];
    let bd = depth(b.x, b.y), inGoal = false;
    for (const g of goals) {
      const s = b.x * g.side > 0 ? g.slotOf(b, cam) : 3, gd = depth(g.side * 70.6, 0);
      if (s === 1 || s === 2) inGoal = true; else if (b.x * g.side > 62) bd = s === 0 ? Math.max(bd, gd + 0.5) : Math.min(bd, gd - 0.5);
      items.push({ d: gd, f: () => g.draw(br, s === 1 || s === 2 ? s : 0, drawBall) });
    }
    if (!inGoal) items.push({ d: bd, f: drawBall });
    items.sort((p, q) => q.d - p.d).forEach(i => i.f());
    this.particles.draw(br); this.kicker.draw(br);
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

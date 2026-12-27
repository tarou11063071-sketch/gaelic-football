'use strict';
/* ---------------------------------------------------------------------
   WeatherSystem  (風・雨・霧)
   --------------------------------------------------------------------- */
class WeatherSystem {
  constructor() {
    this.type = 'clear'; this.preset = WEATHER_PRESETS.clear; this.dir = 20 * Math.PI / 180;
    this.speed = this.preset.wind; this.rain = 0; this.wet = 0; this.t = 0; this.gust = 0; this.cloudOff = [0, 0];
    const rnd = makeRng(21);
    this.drops = Array.from({ length: 900 }, () => ({ x: rnd(), y: rnd(), z: rnd() }));
    this.streaks = Array.from({ length: 26 }, () => ({ life: 0, max: 1, x: 0, y: 0, z: 0 }));
    this.splashes = Array.from({ length: 130 }, () => ({ life: 0, max: 1, x: 0, y: 0 }));
    this.mist = TextureFactory.mist();
  }
  set(type) { this.type = type; this.preset = WEATHER_PRESETS[type]; }
  get isWet() { return this.wet > 0.5; }

  update(dt, instant) {
    this.t += dt;
    const k = instant ? 1 : 1 - Math.exp(-dt * 1.8), p = this.preset;
    this.speed = lerp(this.speed, p.wind, k); this.rain = lerp(this.rain, p.rain, k);
    this.wet = lerp(this.wet, p.wet, instant ? 1 : 1 - Math.exp(-dt * (p.wet > this.wet ? 0.9 : 0.35)));
    this.gust = 1 + 0.16 * Math.sin(this.t * 0.9) + 0.11 * Math.sin(this.t * 2.3 + 1.7) + 0.06 * Math.sin(this.t * 5.1);
    const v = (0.004 + this.speed * 0.0018) * dt;
    this.cloudOff[0] += Math.cos(this.dir) * v; this.cloudOff[1] += Math.sin(this.dir) * v;
  }

  /** 高さ z での風ベクトル。地表付近は弱い */
  windAt(z, gusty, out) {
    const s = this.speed * (gusty ? this.gust : 1) * (0.42 + 0.58 * Math.min(1, Math.pow(Math.max(z, 0) / 9, 0.35)));
    out[0] = Math.cos(this.dir) * s; out[1] = Math.sin(this.dir) * s;
    return out;
  }

  /** 風で流れる筋 (強風時のみ) */
  drawWind(ctx, cam, focus, dt, light) {
    const vis = smooth(8, 13, this.speed);
    if (vis <= 0) return;
    const wx = Math.cos(this.dir), wy = Math.sin(this.dir), a = {}, b = {};
    ctx.lineCap = 'round';
    for (const s of this.streaks) {
      s.life += dt;
      if (s.life > s.max) { s.life = -Math.random() * 0.8; s.max = 0.7 + Math.random() * 0.7; s.x = focus.x + (Math.random() - 0.5) * 54; s.y = focus.y + (Math.random() - 0.5) * 34; s.z = 0.4 + Math.random() * 8; s.a = Math.random() * 6; }
      if (s.life < 0) continue;
      s.x += wx * this.speed * dt * 1.5; s.y += wy * this.speed * dt * 1.5;
      const f = Math.sin(Math.PI * s.life / s.max), L = this.speed * 0.26;
      ctx.beginPath();
      for (let i = 0; i <= 5; i++) {
        const u = i / 5 * L, w = Math.sin(s.a + u * 0.9 + s.life * 4) * 0.16;
        if (!cam.project(s.x - wx * u, s.y - wy * u, s.z + w, a)) break;
        i ? ctx.lineTo(a.x, a.y) : ctx.moveTo(a.x, a.y);
      }
      ctx.strokeStyle = `rgba(255,255,255,${(f * 0.24 * vis * (1 - light.cur.night * 0.45)).toFixed(3)})`; ctx.lineWidth = 1.3; ctx.stroke();
    }
  }

  /** 斜めに降る雨。奥行き 3 層 */
  drawRain(ctx, cam, W, H, light) {
    if (this.rain < 0.02) return;
    const w = Math.cos(this.dir) * cam.R[0] + Math.sin(this.dir) * cam.R[1], slant = clamp(w * this.speed / 11, -0.75, 0.75), bright = 0.55 + 0.3 * light.cur.night;
    const n = Math.floor(this.drops.length * this.rain * clamp(W * H / 9e5, 0.45, 1.3));
    for (let layer = 0; layer < 3; layer++) {
      const len = [15, 28, 52][layer], sp = [620, 980, 1500][layer];
      ctx.beginPath();
      for (let i = layer; i < n && i < this.drops.length; i += 3) {
        const d = this.drops[i], yy = ((d.y * (H + 80) + this.t * sp * (0.85 + d.z * 0.3)) % (H + 80)) - 40;
        let xx = (d.x * (W + 200) + (this.t * sp * slant) - cam.yaw * cam.f * (0.3 + layer * 0.3)) % (W + 200); if (xx < 0) xx += W + 200; xx -= 100;
        ctx.moveTo(xx, yy); ctx.lineTo(xx - len * slant, yy - len);
      }
      ctx.strokeStyle = `rgba(214,226,236,${[0.22, 0.28, 0.24][layer] * bright * this.rain})`; ctx.lineWidth = [0.8, 1.1, 1.7][layer]; ctx.stroke();
    }
  }

  /** 雨粒が地面で跳ねてできる小さな輪 */
  drawSplashes(ctx, cam, W, H, dt, light) {
    if (this.rain < 0.05) return;
    const a = {}, q = {}, P = CONFIG.pitch; ctx.lineWidth = 1;
    for (let i = 0; i < this.splashes.length * this.rain; i++) {
      const s = this.splashes[i]; s.life += dt;
      if (s.life > s.max) { const g = cam.toGround(Math.random() * W, Math.random() * H); s.life = 0; s.max = 0.22 + Math.random() * 0.25; s.x = g ? g.x : 999; s.y = g ? g.y : 999; }
      if (Math.abs(s.x) > P.boardX || Math.abs(s.y) > P.boardY || !cam.project(s.x, s.y, 0, a) || a.s < 14) continue;
      const f = s.life / s.max, R = 0.05 + f * 0.17; cam.project(s.x, s.y + R, 0, q);
      ctx.strokeStyle = `rgba(222,232,238,${((1 - f) * 0.42 * (1 - light.cur.night * 0.25)).toFixed(3)})`;
      ctx.beginPath(); ctx.ellipse(a.x, a.y, R * a.s, Math.max(Math.abs(q.y - a.y), 0.6), 0, 0, TAU); ctx.stroke();
      if (f < 0.35) { ctx.fillStyle = ctx.strokeStyle; ctx.fillRect(a.x - 0.6, a.y - a.s * 0.05 * (1 + f * 3), 1.2, a.s * 0.05); }
    }
  }

  /** 手前を流れる薄いもや */
  drawMist(ctx, cam, W, H, light) {
    const a = smooth(0.0034, 0.0066, light.cur.fogDen);
    if (a <= 0.01) return;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    for (let i = 0; i < 2; i++) {
      const s = Math.max(W, H) * (1.5 + i * 0.7), sp = (0.012 + i * 0.01) * (0.5 + this.speed);
      let ox = ((this.t * sp * 40 * Math.sign(Math.cos(this.dir) || 1) - cam.yaw * cam.f * (0.5 + i * 0.3)) % s + s) % s;
      ctx.globalAlpha = a * (0.13 + i * 0.05) * (1 - light.cur.night * 0.45);
      for (let x = ox - s; x < W; x += s) ctx.drawImage(this.mist, x, H * (0.02 + i * 0.12) - s * 0.12, s, s * 0.62);
    }
    ctx.restore();
  }
}

'use strict';
/* ---------------------------------------------------------------------
   ParticleSystem  (芝・土・水しぶき・波紋)
   --------------------------------------------------------------------- */
class ParticleSystem {
  constructor() { this.list = []; this.max = 700; }
  add(type, x, y, z, vx, vy, vz, life, size, tint) { if (this.list.length >= this.max) this.list.shift(); this.list.push({ type, x, y, z, vx, vy, vz, life, max: life, size, tint, a: Math.random() * TAU, w: (Math.random() - 0.5) * 24 }); }

  /** 地面を叩いたときの飛散。power 0..1, (dx,dy) = 進行方向 */
  burst(x, y, dx, dy, power, wet, soil) {
    const n = Math.round(lerp(4, 46, power) * (1 - wet * 0.45));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, s = (0.4 + Math.random() * 1.6) * (0.5 + power * 1.6), dirt = Math.random() < 0.10 + soil * 0.7;
      this.add(dirt ? 'soil' : 'grass', x + Math.cos(a) * 0.08, y + Math.sin(a) * 0.08, 0.03, Math.cos(a) * s + dx * power * 2.6, Math.sin(a) * s + dy * power * 2.6, (0.8 + Math.random() * 2.6) * (0.4 + power), 0.9 + Math.random() * 1.1, 0.030 + Math.random() * 0.045, Math.random());
    }
    if (wet > 0.25) {
      const m = Math.round(lerp(10, 90, power) * wet);
      for (let i = 0; i < m; i++) {
        const a = Math.random() * TAU, s = (0.8 + Math.random() * 2.4) * (0.5 + power * 1.3);
        this.add('water', x, y, 0.04, Math.cos(a) * s + dx * power * 3.2, Math.sin(a) * s + dy * power * 3.2, (1.0 + Math.random() * 3.4) * (0.45 + power * 0.8), 0.45 + Math.random() * 0.5, 0.004 + Math.random() ** 3 * 0.016, 0);
      }
      this.add('ring', x, y, 0, 0, 0, 0, 0.6, 0.35 + power * 0.7, 0);
    }
  }
  /** 濡れた芝を転がるときの水の筋 */
  spray(b, wet, dt) {
    const v = Math.hypot(b.vx, b.vy); if (wet < 0.4 || v < 2.5 || Math.random() > dt * v * 9) return;
    this.add('water', b.x, b.y, 0.05, -b.vx * 0.12 + (Math.random() - 0.5), -b.vy * 0.12 + (Math.random() - 0.5), 0.8 + Math.random() * 0.9, 0.35, 0.012, 0);
  }
  update(dt, weather) {
    const w = [0, 0];
    for (const p of this.list) {
      p.life -= dt; if (p.type === 'ring') continue;
      weather.windAt(p.z, true, w); const k = p.type === 'grass' ? 3.2 : 0.9, g = p.type === 'grass' ? 7.2 : 9.8;
      p.vx += (w[0] - p.vx) * k * dt * 0.5; p.vy += (w[1] - p.vy) * k * dt * 0.5; p.vz -= (g + p.vz * k * 0.6) * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; p.a += p.w * dt;
      if (p.z < 0.015 && p.vz < 0) { if (p.type === 'water') p.life = Math.min(p.life, 0); p.z = 0.015; p.vx = p.vy = p.vz = 0; p.w = 0; }
    }
    this.list = this.list.filter(p => p.life > 0);
  }
  draw(br) {
    const { ctx, cam, light } = br, a = {}, c = {}; if (!this.list.length) return;
    const pal = [[0.10, 0.23, 0.035], [0.16, 0.31, 0.055], [0.23, 0.33, 0.08]], p0 = this.list[0], vis = light.sunVisible(p0.x, p0.y), dist = Math.hypot(p0.x - cam.px, p0.y - cam.py);
    const gs = pal.map(k => light.css(k, 0, -0.4, 0.9, vis, dist)), soil = light.css([0.13, 0.085, 0.045], 0, -0.4, 0.9, vis, dist), water = light.css([0.62, 0.68, 0.72], 0, -0.3, 0.9, Math.max(vis, 0.4), dist);
    ctx.lineCap = 'round';
    for (const p of this.list) {
      if (!cam.project(p.x, p.y, p.z, a)) continue;
      ctx.globalAlpha = clamp(p.life / p.max * 2.4, 0, 1);
      if (p.type === 'ring') {
        const f = 1 - p.life / p.max, R = p.size * f; cam.project(p.x, p.y + R, 0, c); ctx.strokeStyle = water; ctx.lineWidth = 1.4 * (1 - f) + 0.4; ctx.globalAlpha = (1 - f) * 0.7; ctx.beginPath(); ctx.ellipse(a.x, a.y, R * a.s, Math.abs(c.y - a.y) + 0.5, 0, 0, TAU); ctx.stroke();
      } else if (p.type === 'grass') {
        const l = Math.max(p.size * a.s, 1.6) * 0.8; ctx.strokeStyle = gs[(p.tint * 3) | 0]; ctx.lineWidth = Math.max(0.9, a.s * 0.009); ctx.beginPath(); ctx.moveTo(a.x - Math.cos(p.a) * l, a.y - Math.sin(p.a) * l * 0.8); ctx.lineTo(a.x + Math.cos(p.a) * l, a.y + Math.sin(p.a) * l * 0.8); ctx.stroke();
      } else if (p.type === 'soil') { ctx.fillStyle = soil; ctx.beginPath(); ctx.arc(a.x, a.y, Math.max(p.size * a.s * 0.42, 0.9), 0, TAU); ctx.fill(); }
      else { cam.project(p.x - p.vx * 0.016, p.y - p.vy * 0.016, p.z - p.vz * 0.016, c); ctx.strokeStyle = water; ctx.globalAlpha *= 0.75; ctx.lineWidth = Math.max(0.8, p.size * a.s); ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(a.x, a.y); ctx.stroke(); }
    }
    ctx.globalAlpha = 1;
  }
}

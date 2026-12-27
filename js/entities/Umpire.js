'use strict';
/* ---------------------------------------------------------------------
   Umpire / CornerFlag
   --------------------------------------------------------------------- */
const FLAG_COLORS = { green: [0.004, 0.33, 0.085], white: [0.90, 0.90, 0.88], orange: [1.0, 0.27, 0.012] };

class Umpire {
  constructor(side, near) {
    this.side = side; this.near = near;
    this.x = side * (CONFIG.pitch.hx + 1.5); this.y = near ? -5.4 : 5.4;
    this.heading = side > 0 ? Math.PI + 0.62 : -0.62;
    this.style = { top: [0.80, 0.80, 0.77], trousers: [0.022, 0.025, 0.032], shoes: [0.012, 0.012, 0.012], coat: true, skin: near ? [0.56, 0.33, 0.21] : [0.62, 0.38, 0.26], hair: near ? [0.30, 0.29, 0.28] : [0.055, 0.032, 0.02] };
    this.action = null; this.t = 0; this.k = 0; this.phase = near ? 0 : 1.3;
  }
  signal(type) { this.action = type; this.t = this.near ? -0.55 : -0.80; }
  reset() { this.action = null; }
  update(dt, time) {
    this.t += dt; this.clock = time + this.phase;
    const on = this.action && this.t > 0 && this.t < 4.6;
    this.k = clamp(this.k + (on ? dt / 0.35 : -dt / 0.45), 0, 1);
    if (on) this.shown = this.action;
  }
  pose() {
    const e = this.k * this.k * (3 - 2 * this.k), t = Math.max(this.t, 0), idle = Math.sin(this.clock * 0.9) * 0.01, mix = (a, b) => mix3(a, b, e);
    const R0 = { e: [0.285, -0.10, 1.15 + idle], h: [0.05, -0.20, 0.96] }, L0 = { e: [-0.285, -0.10, 1.15 + idle], h: [-0.05, -0.20, 0.95] };
    const act = this.shown; let R = R0, L = L0, sway = Math.sin(this.clock * 0.7) * 0.25;
    if (!act || e <= 0) return { armR: R0, armL: L0, sway };
    const up = (s, w) => ({ e: [s * 0.27, 0.06, 1.70], h: [s * (0.25 + w), 0.08, 1.97] });
    if (act === 'wide') {                                  // ワイド: 両腕を大きく交差させる
      const c = 0.5 - 0.5 * Math.cos(t * 5.0), arm = s => ({ e: [s * lerp(0.44, 0.23, c), 0.20, lerp(1.50, 1.42, c)], h: [s * lerp(0.62, -0.20, c), 0.36 + s * 0.045, lerp(1.72, 1.58, c)] });
      R = arm(1); L = arm(-1);
    } else if (this.near) {                                // 旗を振る
      const th = 0.92 * Math.sin(t * 5.2), n = Math.sin(th), c = Math.cos(th); this.th = th; this.w = Math.cos(t * 5.2);
      R = { e: [0.24 + n * 0.17, 0.12, 1.46 + c * 0.23], h: [0.22 + n * 0.40, 0.17, 1.48 + c * 0.47] }; sway += n * 1.6;
    } else if (act === 'twoPoint') { const w = Math.sin(t * 4) * 0.03; R = up(1, w); L = up(-1, w); }
    else if (act === 'point') R = up(1, Math.sin(t * 4) * 0.03);
    else R = { e: [0.30, 0.20, 1.40], h: [0.22, 0.46, 1.42] };
    return { armR: { e: mix(R0.e, R.e), h: mix(R0.h, R.h) }, armL: { e: mix(L0.e, L.e), h: mix(L0.h, L.h) }, sway };
  }
  draw(br) {
    const p = this.pose(), o = { x: this.x, y: this.y, heading: this.heading, style: this.style, ...p };
    HumanFigure.draw(br, o);
    if (this.near && this.k > 0.4 && this.shown !== 'wide') this.drawFlag(br, p);
  }
  drawFlag(br, p) {
    const col = FLAG_COLORS[{ goal: 'green', point: 'white', twoPoint: 'orange' }[this.shown]], ch = Math.cos(this.heading), sh = Math.sin(this.heading), { light, cam } = br;
    const W = j => { const r = j[0] + p.sway * j[2] * 0.03; return [this.x + j[1] * ch + r * sh, this.y + j[1] * sh - r * ch, j[2]]; };
    const th = (this.th || 0) * 1.25, d = [Math.sin(th), 0.16, Math.cos(th)], H = p.armR.h, at = k => [H[0] + d[0] * k, H[1] + d[1] * k, H[2] + d[2] * k];
    const vis = light.sunVisible(this.x, this.y), b0 = W(at(-0.12)), b1 = W(at(1.02)); br.tube(...b0, ...b1, 0.013, 0.011, [0.42, 0.30, 0.17], { vis });
    const w = this.w || 0, e = norm3([-Math.cos(th) * w * 1.1 - Math.sin(th) * 0.12, -0.12, Math.sin(th) * w * 1.1 - 0.42 * (1.1 - Math.abs(w))]), N = 9, LEN = 0.92, HGT = 0.62, t = this.t * 13, top = at(1.0), bot = at(1.0 - HGT), dist = Math.hypot(this.x - cam.px, this.y - cam.py);
    let pa, pb;
    for (let i = 0; i <= N; i++) {
      const u = i / N, wv = Math.sin(t - u * 6.2) * 0.095 * u, sag = -0.10 * u * u, a = W([top[0] + e[0] * LEN * u, top[1] + e[1] * LEN * u + wv, top[2] + e[2] * LEN * u + sag + wv * 0.35]), c = W([bot[0] + e[0] * LEN * u, bot[1] + e[1] * LEN * u + wv * 1.15, bot[2] + e[2] * LEN * u + sag * 1.3 + wv * 0.3]);
      if (i) { const k = 0.80 + 0.30 * Math.cos(t - (u - 0.5 / N) * 6.2); br.poly([pa, a, c, pb], light.css(scale3(col, k), -sh * 0.4, -0.55, 0.62, vis, dist)); br.ctx.strokeStyle = br.ctx.fillStyle; br.ctx.lineWidth = 0.7; br.ctx.stroke(); }
      pa = a; pb = c;
    }
  }
  drawShadow(br) { HumanFigure.shadow(br, this.x, this.y); }
}

class CornerFlag {
  constructor(x, y) { this.x = x; this.y = y; }
  drawShadow(br) { for (const l of br.shadowLights(this.x, this.y)) br.tubeShadow(l, this.x, this.y, 0, this.x, this.y, 1.5, 0.022); }
  draw(br, weather) {
    const { light, cam } = br, vis = light.sunVisible(this.x, this.y), t = weather.t, sp = weather.speed, droop = clamp(1 - sp / 9, 0, 0.9), wx = Math.cos(weather.dir), wy = Math.sin(weather.dir), dist = Math.hypot(this.x - cam.px, this.y - cam.py);
    br.tube(this.x, this.y, 0, this.x, this.y, 1.55, 0.02, 0.018, [0.75, 0.74, 0.70], { vis, minPx: 1 });
    const N = 5, L = 0.46; let pa, pb;
    for (let i = 0; i <= N; i++) {
      const u = i / N, w = Math.sin(t * (4 + sp * 0.7) - u * 5) * 0.05 * u, h = L * u * (1 - droop * 0.6), a = [this.x + wx * h - wy * w, this.y + wy * h + wx * w, 1.52 - droop * u * 0.34], c = [a[0], a[1], a[2] - 0.32];
      if (i) br.poly([pa, a, c, pb], light.css(scale3([0.85, 0.20, 0.03], 0.85 + 0.25 * Math.cos(t * (4 + sp * 0.7) - u * 5)), -0.3, -0.6, 0.5, vis, dist));
      pa = a; pb = c;
    }
  }
}

'use strict';
/* ---------------------------------------------------------------------
   Brush  (2.5D 描画の共通部品)
   ワールド座標のまま円柱・影・多角形を描けるようにする。
   --------------------------------------------------------------------- */
class Brush {
  constructor(ctx, cam, light) { this.ctx = ctx; this.cam = cam; this.light = light; this.a = {}; this.b = {}; this.c = {}; }

  /** 円柱 (先細り可)。断面方向に陰影をつける */
  tube(ax, ay, az, bx, by, bz, r0, r1, alb, o = {}) {
    const { ctx, cam, a, b } = this;
    if (!cam.project(ax, ay, az, a) || !cam.project(bx, by, bz, b)) return;
    const min = (o.minPx || 0.8) / 2, wa = Math.max(r0 * a.s, min), wb = Math.max(r1 * b.s, min);
    let dx = b.x - a.x, dy = b.y - a.y; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    const px = -dy, py = dx, vis = o.vis === undefined ? 1 : o.vis, dist = (a.d + b.d) / 2;
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, w = Math.max(wa, wb);
    if (w < 1.3) ctx.fillStyle = this.shade(alb, px, py, 0.1, vis, dist);
    else {
      const g = ctx.createLinearGradient(mx - px * w, my - py * w, mx + px * w, my + py * w);
      for (const t of [-0.94, -0.5, 0, 0.5, 0.94]) g.addColorStop((t + 1) / 2, this.shade(alb, px, py, t, vis, dist));
      ctx.fillStyle = g;
    }
    ctx.beginPath();
    ctx.moveTo(a.x + px * wa, a.y + py * wa); ctx.lineTo(b.x + px * wb, b.y + py * wb);
    if (o.cap) ctx.arc(b.x, b.y, wb, Math.atan2(py, px), Math.atan2(-py, -px), true); else ctx.lineTo(b.x - px * wb, b.y - py * wb);
    ctx.lineTo(a.x - px * wa, a.y - py * wa);
    if (o.cap) ctx.arc(a.x, a.y, wa, Math.atan2(-py, -px), Math.atan2(py, px), true);
    ctx.closePath(); ctx.fill();
  }
  /** 画面上の横位置 t (-1..1) に対応する円柱表面の色 */
  shade(alb, px, py, t, vis, dist) {
    const { R, U, F } = this.cam, k = Math.sqrt(1 - t * t), n = i => (R[i] * px - U[i] * py) * t - F[i] * k;
    return this.light.css(alb, n(0), n(1), n(2), vis, dist);
  }
  sphere(x, y, z, r, alb, vis = 1) {
    const { ctx, cam, a, light } = this;
    if (!cam.project(x, y, z, a)) return;
    const R = Math.max(r * a.s, 0.7), S = light.cur.sunDir, k = light.cur.night > 0.5 ? 0 : 0.45;
    const lx = dot3(S, cam.R) * k, ly = -dot3(S, cam.U) * k - 0.12, g = ctx.createRadialGradient(a.x + lx * R, a.y + ly * R, R * 0.1, a.x, a.y, R * 1.05);
    g.addColorStop(0, light.css(alb, S[0], S[1], S[2], vis, a.d)); g.addColorStop(0.65, light.css(alb, -cam.F[0], -cam.F[1], 0.3, vis * 0.7, a.d)); g.addColorStop(1, light.css(alb, -S[0], -S[1], -0.6, 0, a.d));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(a.x, a.y, R, 0, TAU); ctx.fill();
  }
  poly(pts, style) {
    const { ctx, cam, a } = this;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) { if (!cam.project(pts[i][0], pts[i][1], pts[i][2], a)) return; i ? ctx.lineTo(a.x, a.y) : ctx.moveTo(a.x, a.y); }
    ctx.closePath(); ctx.fillStyle = style; ctx.fill();
  }

  /** 霧で薄まる割合。遠いほど影も淡くなる */
  haze(dist) { return Math.exp(-dist * this.light.cur.fogDen); }

  /** 影を落とす光源の一覧: 太陽 1 つ + 照明塔 4 つ */
  shadowLights(x, y) {
    const L = this.light, out = [], S = L.cur.sunDir, v = L.sunShadow * L.sunVisible(x, y);
    if (v > 0.03) out.push({ sun: true, k: v, dx: -S[0] / S[2], dy: -S[1] / S[2] });
    if (L.floodShadow > 0.02) for (const p of CONFIG.floods) out.push({ sun: false, k: L.floodShadow, p });
    return out;
  }
  castTo(l, x, y, z, out) {
    if (l.sun) { out.x = x + l.dx * z; out.y = y + l.dy * z; }
    else { const t = z / (l.p[2] - z); out.x = x + (x - l.p[0]) * t; out.y = y + (y - l.p[1]) * t; }
    return out;
  }
  /** 棒状のものの影。高い所ほど輪郭が広がり薄くなる */
  tubeShadow(l, ax, ay, az, bx, by, bz, r, k = 1) {
    const { ctx, cam, a, b, c } = this, g = {};
    this.castTo(l, ax, ay, az, c); this.castTo(l, bx, by, bz, g);
    const X0 = c.x, Y0 = c.y, X1 = g.x, Y1 = g.y, limX = CONFIG.pitch.boardX, limY = CONFIG.pitch.boardY;
    const n = Math.max(1, Math.min(14, Math.ceil(Math.hypot(X1 - X0, Y1 - Y0) / 3)));
    for (let i = 0; i < n; i++) {
      const f0 = i / n, f1 = (i + 1) / n, z = lerp(az, bz, (f0 + f1) / 2), x0 = lerp(X0, X1, f0), y0 = lerp(Y0, Y1, f0), x1 = lerp(X0, X1, f1), y1 = lerp(Y0, Y1, f1);
      if (Math.max(Math.abs(x0), Math.abs(x1)) > limX || Math.max(Math.abs(y0), Math.abs(y1)) > limY) continue;
      if (!cam.project(x0, y0, 0, a) || !cam.project(x1, y1, 0, b)) continue;
      const soft = z * 0.012, vis = l.sun ? this.light.sunVisible((x0 + x1) / 2, (y0 + y1) / 2) / Math.max(this.light.sunVisible(ax, ay), 0.05) : 1;
      const w0 = (r * 2 + soft) * (a.s + b.s) / 2 * 0.75, w = Math.max(w0, 0.8);
      ctx.strokeStyle = `rgba(4,8,14,${(this.haze(a.d) * w0 / w * l.k * k * Math.min(vis, 1.2) * clamp(r * 2 / (r * 2 + soft) * 1.25, 0.25, 1)).toFixed(3)})`;
      ctx.lineWidth = w; ctx.lineCap = 'butt'; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
  }
  /** 地面に貼りついた楕円のグラデーション。(ux,uy) 方向の半径 ra, 直交方向 rb */
  groundBlob(x, y, ux, uy, ra, rb, stops) {
    const { ctx, cam, a, b, c } = this;
    if (!cam.project(x, y, 0, a) || !cam.project(x + ux * 0.5, y + uy * 0.5, 0, b) || !cam.project(x - uy * 0.5, y + ux * 0.5, 0, c)) return;
    ctx.save(); ctx.globalAlpha = this.haze(a.d);
    ctx.transform((b.x - a.x) * 2 * ra, (b.y - a.y) * 2 * ra, (c.x - a.x) * 2 * rb, (c.y - a.y) * 2 * rb, a.x, a.y);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    for (const [p, s] of stops) g.addColorStop(p, s);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 1, 0, TAU); ctx.fill(); ctx.restore();
  }
}

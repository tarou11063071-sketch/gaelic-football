'use strict';
/* ---------------------------------------------------------------------
   BallRenderer  (ボールの描画・影・軌跡)
   --------------------------------------------------------------------- */
class BallRenderer {
  constructor() {
    this.c = makeCanvas(192, 192); this.g = this.c.getContext('2d'); this.trail = [];
    this.lut = new Uint8ClampedArray(2048); this.lutEx = -1;
  }
  /** 18 枚の白いパネル (立方体の各面を 3 本の帯に割った構成) と縫い目・黒いプリント */
  static panel(x, y, z, aa) {
    const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z); let u, v, f;
    if (ax >= ay && ax >= az) { u = y / ax; v = z / ax; f = 0; } else if (ay >= az) { u = z / ay; v = x / ay; f = 1; } else { u = x / az; v = y / az; f = 2; }
    u = Math.atan(u) * 1.27324; v = Math.atan(v) * 1.27324;
    const au = Math.abs(u), d = Math.min(Math.abs(au - 0.3333), 1 - au, 1 - Math.abs(v)) * 0.7854;
    const seam = 1 - smooth(0.020 - aa * 0.3, 0.034 + aa, d), strip = au < 0.3333 ? 1 : 0;
    let ink = 0;
    if (strip && f === 0) { const q = Math.abs(v); if (au < 0.17 && q < 0.72) ink = (Math.floor((v + 1) * 9.5) % 3 === 0 && au < 0.13) ? 0.15 : 0.95; }
    if (strip && f === 1) { const q = Math.hypot(u / 0.26, v / 0.34); ink = (q < 1 && q > 0.62) || q < 0.28 ? 0.92 : 0; }
    if (!strip && f === 2 && au > 0.52 && au < 0.70 && Math.abs(v) < 0.62) ink = 0.9;
    return { seam, ink, tone: strip ? 1 : 0.94 };
  }
  radius(p, cam) { return Math.max(CONFIG.ball.r * CONFIG.ball.visual * p.s, CONFIG.ball.minPx) * (1 + Math.max(0, p.wz) * 0.022); }

  draw(ctx, cam, light, b, vis) {
    const p = {}; if (!cam.project(b.x, b.y, b.z - b.r, p)) return; p.wz = b.z;
    const R = this.radius(p, cam), cx = p.x, cy = p.y - R * 0.96, dpr = ctx.getTransform().a || 1, rp = Math.min(R * dpr, 90), size = Math.ceil(rp) * 2 + 4, c = size / 2;
    const img = this.g.createImageData(size, size), d = img.data, m = b.m, L = light.cur, aa = 1.1 / rp, F = cam.F, Rv = cam.R, U = cam.U, S = L.sunDir;
    if (this.lutEx !== L.exposure) { this.lutEx = L.exposure; for (let i = 0; i < 2048; i++) { const v = i / 2048 * 5 * L.exposure; this.lut[i] = Math.pow(clamp((v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14), 0, 1), 1 / 2.2) * 255; } }
    const fog = 1 - Math.exp(-p.d * L.fogDen), wet = b.weather.wet;
    const fl = CONFIG.floods.map(q => norm3([q[0] - b.x, q[1] - b.y, q[2] - b.z]));
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const sx = (i + 0.5 - c) / rp, sy = -(j + 0.5 - c) / rp, q = sx * sx + sy * sy;
      if (q > (1 + aa) * (1 + aa)) continue;
      const cover = clamp((1 - Math.sqrt(q)) * rp + 0.5, 0, 1), k = Math.sqrt(Math.max(0, 1 - q));
      const nx = Rv[0] * sx + U[0] * sy - F[0] * k, ny = Rv[1] * sx + U[1] * sy - F[1] * k, nz = U[2] * sy - F[2] * k;
      const P = BallRenderer.panel(m[0] * nx + m[3] * ny + m[6] * nz, m[1] * nx + m[4] * ny + m[7] * nz, m[2] * nx + m[5] * ny + m[8] * nz, aa);
      let a = 0.84 * P.tone; a = lerp(a, 0.025, P.ink); a = lerp(a, 0.09, P.seam * 0.9);
      const nd = Math.max(0, nx * S[0] + ny * S[1] + nz * S[2]) * vis; let fd = 0, sp = 0;
      if (L.night > 0.01) for (const l of fl) { const t = Math.max(0, nx * l[0] + ny * l[1] + nz * l[2]); fd += t * 0.42; sp += Math.pow(t, 40) * 0.5; }
      const hx = S[0] - F[0], hy = S[1] - F[1], hz = S[2] - F[2], hl = Math.hypot(hx, hy, hz), hs = Math.pow(Math.max(0, (nx * hx + ny * hy + nz * hz) / hl), 60 + wet * 90) * (0.10 + wet * 0.35) * vis;
      const up = 0.62 + 0.38 * nz, rim = Math.pow(1 - k, 3) * 0.12, o = (j * size + i) * 4;
      for (let ch = 0; ch < 3; ch++) {
        let v = a * (L.sunCol[ch] * nd + L.amb[ch] * up + (1 - nz) * [0.05, 0.085, 0.02][ch] * (0.4 + lum(L.sunCol) * 0.5 * vis + L.night) + (fd + 0.18) * L.night) + L.sunCol[ch] * hs + (sp * L.night + rim * L.skyHor[ch]) * (0.4 + wet);
        v = v * (1 - fog) + L.fogCol[ch] * fog;
        d[o + ch] = this.lut[Math.min(2047, (v / 5 * 2048) | 0)];
      }
      d[o + 3] = cover * 255;
    }
    this.g.clearRect(0, 0, 192, 192); this.g.putImageData(img, 0, 0);
    const k = R / rp, air = smooth(1.5, 4, b.z) * (1 - fog) ** 2;
    if (air > 0.01) {                                      // 観客席を背にしても見失わないよう、背景をわずかに落とす
      const h = ctx.createRadialGradient(cx, cy, R * 0.9, cx, cy, R * 3); h.addColorStop(0, `rgba(6,12,16,${0.42 * air})`); h.addColorStop(1, 'rgba(6,12,16,0)');
      ctx.fillStyle = h; ctx.beginPath(); ctx.arc(cx, cy, R * 3, 0, TAU); ctx.fill();
    }
    ctx.imageSmoothingEnabled = true; ctx.drawImage(this.c, 0, 0, size, size, cx - c * k, cy - c * k, size * k, size * k);
  }

  /** 高さに応じてずれ・ぼけ・濃さが変わる影 */
  drawShadow(brush, b) {
    const rv = Math.max(b.r * CONFIG.ball.visual, CONFIG.ball.minPx / (brush.cam.f / 100) * 0.9), z = Math.max(0, b.z - b.r), q = {};
    for (const l of brush.shadowLights(b.x, b.y)) {
      brush.castTo(l, b.x, b.y, z, q);
      if (Math.abs(q.x) > 95 || Math.abs(q.y) > 70) continue;
      let ux, uy, el; if (l.sun) { const h = Math.hypot(l.dx, l.dy); ux = l.dx / h; uy = l.dy / h; el = Math.hypot(1, h); } else { const dx = q.x - l.p[0], dy = q.y - l.p[1], h = Math.hypot(dx, dy); ux = dx / h; uy = dy / h; el = Math.hypot(1, h / l.p[2]); }
      const blur = 1 + z * 0.085, a = l.k / (1 + z * 0.10), core = clamp(0.72 - z * 0.05, 0.05, 0.72), c = v => `rgba(3,7,12,${(a * v).toFixed(3)})`;
      brush.groundBlob(q.x, q.y, ux, uy, rv * Math.min(el, 4.2) * blur, rv * blur, [[0, c(0.95)], [core, c(0.85)], [1, c(0)]]);
    }
    if (z < 0.6) { const a = 0.55 * (1 - z / 0.6); brush.groundBlob(b.x, b.y, 1, 0, rv * 1.15, rv * 1.0, [[0, `rgba(2,5,6,${a})`], [0.45, `rgba(2,5,6,${a * 0.7})`], [1, 'rgba(2,5,6,0)']]); }
  }

  pushTrail(b, dt) {
    for (const t of this.trail) t[4] += dt;
    this.trail.unshift([b.x, b.y, b.z, b.speed, 0]); while (this.trail.length > 160 || this.trail[this.trail.length - 1][4] > 0.75) this.trail.pop();
  }
  drawTrail(ctx, cam, light) {
    const a = {}, T = this.trail; if (T.length < 3 || T[0][3] < 7) return;
    let px, py, pr;
    for (let i = 0; i < T.length; i++) {
      if (!cam.project(T[i][0], T[i][1], T[i][2], a)) break;
      a.wz = T[i][2]; const f = 1 - i / T.length, r = this.radius(a, cam) * 0.55 * f, y = a.y;
      if (i) { ctx.strokeStyle = `rgba(255,255,255,${(0.34 * f * smooth(7, 20, T[i][3])).toFixed(3)})`; ctx.lineWidth = (r + pr); ctx.lineCap = 'butt'; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(a.x, y); ctx.stroke(); }
      px = a.x; py = y; pr = r;
    }
  }
}

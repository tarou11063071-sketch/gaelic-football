'use strict';
/* ---------------------------------------------------------------------
   NetCloth / Goal
   ネットは質点とばねの格子 (ベルレ法)。ボールが触れた所から揺れが広がる。
   ローカル座標 (X, y, z): X = ゴールラインから奥への距離
   --------------------------------------------------------------------- */
class NetCloth {
  constructor(nu, nv, fn) {
    this.nu = nu; this.nv = nv; const n = nu * nv;
    this.p = new Float32Array(n * 3); this.q = new Float32Array(n * 3); this.rest = new Float32Array(n * 3); this.pin = new Uint8Array(n);
    this.sx = new Float32Array(n); this.sy = new Float32Array(n);
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const k = j * nu + i; this.rest.set(fn(i / (nu - 1), j), k * 3); this.pin[k] = i === 0 || j === 0 || i === nu - 1 || j === nv - 1 ? 1 : 0; }
    this.p.set(this.rest); this.q.set(this.rest);
    const con = [], add = (a, b) => { const o = this.rest; con.push(a, b, Math.hypot(o[a * 3] - o[b * 3], o[a * 3 + 1] - o[b * 3 + 1], o[a * 3 + 2] - o[b * 3 + 2]) * 1.035); };
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const k = j * nu + i; if (i + 1 < nu) add(k, k + 1); if (j + 1 < nv) add(k, k + nu); }
    this.con = con; this.energy = 1;
  }
  /** ball: {X,y,z, n:[3], start:撃力} | null */
  step(dt, wind, time, ball) {
    const { p, q, rest, pin, con } = this, damp = 0.982; let en = 0;
    if (!ball && this.energy < 1e-7 && wind[2] < 6) return;
    for (let k = 0; k < pin.length; k++) {
      if (pin[k]) continue;
      const o = k * 3, fl = Math.sin(time * 5.3 + rest[o + 1] * 2.1 + rest[o + 2] * 3) * 0.5 + 0.7;
      const acc = [wind[0] * wind[2] * 0.020 * fl, wind[1] * wind[2] * 0.020 * fl, -2.2];
      if (ball && ball.start) {
        const lx = p[o] - ball.X, ly = p[o + 1] - ball.y, lz = p[o + 2] - ball.z, w = ball.start * Math.exp(-(lx * lx + ly * ly + lz * lz) / 0.42);
        for (let i = 0; i < 3; i++) q[o + i] -= ball.n[i] * w * dt;
      }
      for (let i = 0; i < 3; i++) {
        const v = (p[o + i] - q[o + i]) * damp; q[o + i] = p[o + i];
        p[o + i] += v + (acc[i] + (rest[o + i] - p[o + i]) * 26) * dt * dt; en += v * v;
      }
      if (ball) {                                          // 糸はボールの前面より外側にしか居られない
        const dx = p[o] - ball.X, dy = p[o + 1] - ball.y, dz = p[o + 2] - ball.z, n = ball.n, dn = dx * n[0] + dy * n[1] + dz * n[2], lat = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - dn * dn));
        if (lat < 0.36 && dn > -0.9) { const need = 0.13 * Math.sqrt(1 - (lat / 0.37) ** 2) - lat * 0.12; if (dn < need) for (let i = 0; i < 3; i++) p[o + i] += n[i] * (need - dn); }
      }
    }
    for (let it = 0; it < 4; it++) for (let c = 0; c < con.length; c += 3) {
      const a = con[c] * 3, b = con[c + 1] * 3, L = con[c + 2], dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d <= L) continue;                                // ひもなので、伸びたときだけ引き戻す
      const pa = pin[con[c]], pb = pin[con[c + 1]], k = (d - L) / d * (pa || pb ? 1 : 0.5) * 0.85;
      if (!pa) { p[a] += dx * k; p[a + 1] += dy * k; p[a + 2] += dz * k; }
      if (!pb) { p[b] -= dx * k; p[b + 1] -= dy * k; p[b + 2] -= dz * k; }
    }
    this.energy = en;
  }
  draw(ctx, cam, sx, j0, j1, style, width, fine) {
    const { nu, p, sx: X, sy: Y } = this, a = {}, hx = CONFIG.pitch.hx;
    for (let k = j0 * nu; k < (j1 + 1) * nu; k++) { if (!cam.project(sx * (hx + p[k * 3]), p[k * 3 + 1], p[k * 3 + 2], a)) return; X[k] = a.x; Y[k] = a.y; }
    ctx.beginPath();
    for (let j = j0; j <= j1; j++) {
      for (let i = 0; i < nu; i++) { const k = j * nu + i; i ? ctx.lineTo(X[k], Y[k]) : ctx.moveTo(X[k], Y[k]); }
      if (fine && j < j1) for (let i = 0; i < nu; i++) { const k = j * nu + i, x = (X[k] + X[k + nu]) / 2, y = (Y[k] + Y[k + nu]) / 2; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    }
    for (let i = 0; i < nu; i++) {
      for (let j = j0; j <= j1; j++) { const k = j * nu + i; j > j0 ? ctx.lineTo(X[k], Y[k]) : ctx.moveTo(X[k], Y[k]); }
      if (fine && i < nu - 1) for (let j = j0; j <= j1; j++) { const k = j * nu + i, x = (X[k] + X[k + 1]) / 2, y = (Y[k] + Y[k + 1]) / 2; j > j0 ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    }
    ctx.strokeStyle = style; ctx.lineWidth = width; ctx.stroke();
  }
}

class Goal {
  constructor(side) {
    const G = CONFIG.goal, hw = G.width / 2, T = G.netTop, B = G.netBottom, h = G.bar, TOP = 4;
    this.side = side; this.inside = false; this.contact = null; this.touching = false; this.hw = hw;
    this.main = new NetCloth(27, 16, (u, j) => { const y = (u * 2 - 1) * hw; if (j <= TOP) return [T * j / TOP, y, h]; const t = (j - TOP) / (15 - TOP); return [lerp(T, B, t), y, h * (1 - t)]; });
    this.sides = [-1, 1].map(s => new NetCloth(9, 11, (u, j) => { const t = j / 10; return [u * lerp(T, B, t), s * hw, h * (1 - t)]; }));
    this.TOP = TOP; const L = Math.hypot(h, B - T); this.nBack = [h / L, 0, (B - T) / L];
    const X = CONFIG.pitch.hx * side, py = hw + G.postR;
    this.capsules = [
      { name: 'post', ax: X, ay: -py, az: 0, bx: X, by: -py, bz: G.postHeight, r: G.postR },
      { name: 'post', ax: X, ay: py, az: 0, bx: X, by: py, bz: G.postHeight, r: G.postR },
      { name: 'bar', ax: X, ay: -hw, az: h + G.barR, bx: X, by: hw, bz: h + G.barR, r: G.barR }
    ];
  }

  /** ボールとネットの力のやり取り。戻り値 = 新しく触れたときの衝突速度 */
  interact(b, prevX, dt) {
    const G = CONFIG.goal, s = this.side, X = b.x * s - CONFIG.pitch.hx, r = b.r, hw = this.hw;
    if (prevX < 0 && X >= 0 && b.z < G.bar && Math.abs(b.y) < hw) this.inside = true;
    if (X < -0.05) this.inside = false;
    this.contact = null;
    if (X < -0.3 || X > 4 || Math.abs(b.y) > hw + 1.2 || b.z > G.bar + 1) { this.touching = false; return 0; }
    const vX = b.vx * s, faces = [
      { n: this.nBack, d: (X - G.netBottom) * this.nBack[0] + b.z * this.nBack[2] },
      { n: [0, 0, 1], d: b.z - G.bar }, { n: [0, 1, 0], d: b.y - hw }, { n: [0, -1, 0], d: -b.y - hw }
    ];
    let best = null;
    if (this.inside) {
      for (const f of faces) {
        const pen = f.d + r; if (pen <= 0) continue;
        const n = f.n, vn = vX * n[0] + b.vy * n[1] + b.vz * n[2], a = -(vn > 0 ? 430 * pen + 20 * vn : 90 * pen + 14 * vn) * dt; // ネットは押し返す力が弱い
        b.vx += a * n[0] * s; b.vy += a * n[1]; b.vz += a * n[2];
        const k = Math.exp(-5 * dt); b.vx *= k; b.vy *= k; b.vz *= k; b.wx *= k; b.wy *= k; b.wz *= k;
        if (!best || pen > best.pen) best = { pen, n, vn };
      }
    } else if (X > 0 && faces.every(f => f.d < r)) {       // 外側からネットに当たった
      const f = faces.reduce((a, c) => c.d > a.d ? c : a), n = f.n, vn = vX * n[0] + b.vy * n[1] + b.vz * n[2];
      const push = r - f.d; b.x += n[0] * push * s * 0.5; b.y += n[1] * push * 0.5; b.z += n[2] * push * 0.5;
      if (vn < 0) { b.vx -= 1.15 * vn * n[0] * s; b.vy -= 1.15 * vn * n[1]; b.vz -= 1.15 * vn * n[2]; }
      const k = Math.exp(-1.6 * dt); b.vx *= k; b.vy *= k;
      best = { n: n.map(v => -v), vn: -vn };
    }
    let hit = 0;
    if (best) {
      if (!this.touching && best.vn > 1.2) hit = best.vn;
      this.contact = { X, y: b.y, z: b.z, n: best.n, start: 0 };
      if (hit) this.pending = Math.min(hit, 26) * 0.55;
    }
    this.touching = !!best;
    return hit;
  }

  step(dt, weather) {
    const w = weather.windAt(2, true, [0, 0]), s = Math.hypot(w[0], w[1]) || 1, wind = [w[0] / s * this.side, w[1] / s, s];
    if (this.contact && this.pending) { this.contact.start = this.pending; this.pending = 0; }
    for (const c of [this.main, ...this.sides]) c.step(dt, wind, weather.t, this.contact);
  }

  drawShadow(br) {
    const G = CONFIG.goal, X = CONFIG.pitch.hx * this.side, hw = this.hw, s = this.side, q = {};
    for (const l of br.shadowLights(X, 0)) {
      const net = [[0, -hw, G.bar], [0, hw, G.bar], [G.netBottom, hw, 0], [G.netBottom, -hw, 0]].map(([d, y, z]) => { br.castTo(l, X + s * d, y, z, q); return [q.x, q.y, 0]; });
      br.poly(net, `rgba(4,8,14,${(l.k * 0.16 * br.haze(90)).toFixed(3)})`);
      for (const c of this.capsules) br.tubeShadow(l, c.ax, c.ay, c.az, c.bx, c.by, c.bz, c.r);
      for (const y of [-hw, hw]) { br.tubeShadow(l, X, y, G.bar, X + s * G.netTop, y, G.bar, 0.03, 0.8); br.tubeShadow(l, X + s * G.netTop, y, G.bar, X + s * G.netBottom, y, 0, 0.03, 0.8); }
    }
    for (const y of [-hw - G.postR, hw + G.postR]) br.groundBlob(X, y, 1, 0, 0.24, 0.24, [[0, 'rgba(3,6,5,.5)'], [1, 'rgba(3,6,5,0)']]);
  }

  /** drawBall(slot) は前後関係に応じて呼ばれる: 1 = ネットの中, 2 = ネットの奥や上 */
  draw(br, slot, drawBall) {
    const { ctx, cam, light } = br, G = CONFIG.goal, s = this.side, X = CONFIG.pitch.hx * s, hw = this.hw, a = {}, W = [0.80, 0.81, 0.80];
    if (!cam.project(X, 0, 1.2, a)) return;
    const vis = light.sunVisible(X, 0), fine = a.s > 26, al = clamp(a.s / 85, 0.26, 0.62), col = k => { const c = light.css([0.86, 0.87, 0.86], -s * 0.4, -0.4, 0.8, vis, a.d, (al * k).toFixed(3)); return c; }, lw = clamp(a.s * 0.0095, 0.55, 1.5);
    const near = cam.py < 0 ? -1 : 1, ni = near < 0 ? 0 : 1, T = this.TOP, fr = (y) => {
      br.tube(X, y, G.bar, X + s * G.netTop, y, G.bar, 0.03, 0.03, W, { vis }); br.tube(X + s * G.netTop, y, G.bar, X + s * G.netBottom, y, 0, 0.03, 0.03, W, { vis, cap: true }); br.tube(X, y, 0.03, X + s * G.netBottom, y, 0.03, 0.03, 0.03, W, { vis });
    };
    fr(-near * hw); br.tube(X + s * G.netBottom, -hw, 0.03, X + s * G.netBottom, hw, 0.03, 0.03, 0.03, W, { vis });
    this.sides[1 - ni].draw(ctx, cam, s, 0, 10, col(0.7), lw, fine);
    this.main.draw(ctx, cam, s, T, 15, col(1), lw, fine);
    if (slot === 1) drawBall();
    this.main.draw(ctx, cam, s, 0, T, col(0.85), lw, fine);
    this.sides[ni].draw(ctx, cam, s, 0, 10, col(0.85), lw, fine);
    fr(near * hw);
    if (slot === 2) drawBall();
    const post = c => { br.tube(c.ax, c.ay, c.az, c.bx, c.by, c.bz, c.r, c.r * 0.86, W, { minPx: 1.6, vis, cap: true }); };
    post(this.capsules[1 - ni]);
    const bar = this.capsules[2]; br.tube(bar.ax, bar.ay, bar.az, bar.bx, bar.by, bar.bz, bar.r, bar.r, W, { minPx: 1.6, vis });
    post(this.capsules[ni]);
  }

  /** ボールがこのゴールのどの層にあるか。0 = 奥, 1 = ネット内, 2 = ポストの奥, 3 = 手前 */
  slotOf(b, cam) {
    const G = CONFIG.goal, X = b.x * this.side - CONFIG.pitch.hx, near = cam.py < 0 ? -1 : 1;
    if (X < 0.02) return 3;
    if (this.inside) return 1;
    if (b.y * near > this.hw) return 3;
    if (b.y * -near > this.hw || (X > G.netBottom && b.z < G.bar)) return 0;
    return 2;
  }
}

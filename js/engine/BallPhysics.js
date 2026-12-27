'use strict';
/* ---------------------------------------------------------------------
   BallPhysics  (3D のボール物理)
   --------------------------------------------------------------------- */
class BallPhysics {
  constructor(weather) {
    this.weather = weather; this.r = CONFIG.ball.r;
    this.x = 0; this.y = 0; this.z = this.r; this.vx = this.vy = this.vz = 0; this.wx = this.wy = this.wz = 0;
    this.m = [1, 0, 0, 0, 1, 0, 0, 0, 1];                 // ボールの向き (回転行列)
    this.wind = [0, 0]; this.onGround = true; this.onBounce = null; this.onHit = null;
    this.capsules = [];                                   // ポストとクロスバー
    this.carriedBy = null;                                // 保持している選手。この間は重力も移動も止め、位置は選手が決める
  }
  get speed() { return Math.hypot(this.vx, this.vy, this.vz); }
  place(x, y) { this.x = x; this.y = y; this.z = this.r; this.vx = this.vy = this.vz = this.wx = this.wy = this.wz = 0; this.onGround = true; }

  /** 手や足から離れて自由に飛び始める。v = { vx, vy, vz, wx, wy, wz } */
  release(v) { this.carriedBy = null; Object.assign(this, v); this.z = Math.max(this.z, this.r + 0.02); this.onGround = false; }

  /** 蹴り出しの速度と回転。dir = 水平方向の単位ベクトル, curve = -1..1 */
  static launch(dir, speed, loftDeg, curve) {
    const a = loftDeg * Math.PI / 180, h = Math.cos(a) * speed, K = CONFIG.kick, back = K.backSpin * (0.35 + 0.65 * Math.sin(a)) * speed / K.max;
    return { vx: dir.x * h, vy: dir.y * h, vz: Math.sin(a) * speed, wx: dir.y * back, wy: -dir.x * back, wz: -curve * K.sideSpin * speed / K.max };
  }

  /** 空中の加速度: 重力 + 風に対する空気抵抗 + 回転による揚力 (マグヌス力) */
  static air(s, wind, dt) {
    const B = CONFIG.ball, P = CONFIG.physics, A = Math.PI * B.r * B.r, k = 0.5 * P.rho * A / B.mass;
    const ux = s.vx - wind[0], uy = s.vy - wind[1], uz = s.vz, u = Math.hypot(ux, uy, uz) + 1e-6;
    const cd = 0.23 + 0.24 * (1 - smooth(9, 17, u));       // 速いほど抵抗係数が下がる (ドラッグクライシス)
    let ax = -k * cd * u * ux, ay = -k * cd * u * uy, az = -P.g - k * cd * u * uz;
    const w = Math.hypot(s.wx, s.wy, s.wz);
    if (w > 0.5) {
      const cl = 1 / (2 + u / (B.r * w)), cx = s.wy * uz - s.wz * uy, cy = s.wz * ux - s.wx * uz, cz = s.wx * uy - s.wy * ux, q = k * cl * u / w;
      ax += q * cx; ay += q * cy; az += q * cz;
    }
    s.vx += ax * dt; s.vy += ay * dt; s.vz += az * dt;
    const d = Math.exp(-0.12 * dt); s.wx *= d; s.wy *= d; s.wz *= d;
    s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
  }

  /** 接触の撃力。法線方向の反発と、摩擦による速度・回転のやり取り (中空球 I = 2/3 mr^2) */
  contact(nx, ny, nz, e, mu) {
    const r = this.r, vn = this.vx * nx + this.vy * ny + this.vz * nz;
    if (vn >= 0) return 0;
    this.vx -= (1 + e) * vn * nx; this.vy -= (1 + e) * vn * ny; this.vz -= (1 + e) * vn * nz;
    const cx = -r * nx, cy = -r * ny, cz = -r * nz;
    let ux = this.vx + this.wy * cz - this.wz * cy, uy = this.vy + this.wz * cx - this.wx * cz, uz = this.vz + this.wx * cy - this.wy * cx;
    const un = ux * nx + uy * ny + uz * nz; ux -= un * nx; uy -= un * ny; uz -= un * nz;
    const u = Math.hypot(ux, uy, uz);
    if (u > 1e-5) {
      const j = -Math.min(0.4 * u, mu * (1 + e) * -vn) / u, jx = ux * j, jy = uy * j, jz = uz * j, q = 1.5 / (r * r);
      this.vx += jx; this.vy += jy; this.vz += jz;
      this.wx += (cy * jz - cz * jy) * q; this.wy += (cz * jx - cx * jz) * q; this.wz += (cx * jy - cy * jx) * q;
    }
    return -vn;
  }

  step(dt) {
    if (this.carriedBy) return;
    const P = CONFIG.physics, wet = this.weather.wet, r = this.r;
    const e = lerp(P.dry.e, P.wet.e, wet), mu = lerp(P.dry.mu, P.wet.mu, wet), roll = lerp(P.dry.roll, P.wet.roll, wet);
    this.weather.windAt(this.z, true, this.wind);
    if (this.onGround) {                                   // 転がり
      const v = Math.hypot(this.vx, this.vy);
      let ux = this.vx - this.wy * r, uy = this.vy + this.wx * r; const u = Math.hypot(ux, uy);
      if (u > 0.02) { const j = Math.min(mu * P.g * dt, 0.4 * u) / u; ux *= -j; uy *= -j; this.vx += ux; this.vy += uy; this.wy -= 1.5 * ux / r; this.wx += 1.5 * uy / r; }
      if (v > 1e-4) {
        const drag = 0.012 * v * v, dec = Math.min((roll * P.g * (1 + 0.02 * v) + drag) * dt, v), k = 1 - dec / v;
        this.vx *= k; this.vy *= k; this.wx *= k; this.wy *= k;
        const ws = Math.hypot(this.wind[0], this.wind[1]);
        if (ws > 8 && v > 0.2) { this.vx += this.wind[0] * 0.012 * dt * ws * 0.1; this.vy += this.wind[1] * 0.012 * dt * ws * 0.1; }
      }
      if (v < 0.06) this.vx = this.vy = this.wx = this.wy = 0;
      this.wz *= Math.exp(-3 * dt);
      this.x += this.vx * dt; this.y += this.vy * dt; this.z = r;
      if (this.vz > 0.05) this.onGround = false;
    } else {
      BallPhysics.air(this, this.wind, dt);
      if (this.z < r && this.vz < 0) {
        this.z = r;
        const vn = -this.vz;
        if (vn < 0.42) { this.vz = 0; this.onGround = true; }
        else {
          this.contact(0, 0, 1, e * (1 - 0.10 * smooth(8, 22, vn)), mu);
          if (this.onBounce) this.onBounce(vn);
        }
      }
    }
    for (const c of this.capsules) this.hitCapsule(c);
    this.hitSurroundings();
    this.spin(dt);
  }

  hitCapsule(c) {
    const dx = c.bx - c.ax, dy = c.by - c.ay, dz = c.bz - c.az, px = this.x - c.ax, py = this.y - c.ay, pz = this.z - c.az;
    const t = clamp((px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz), 0, 1);
    const nx = px - dx * t, ny = py - dy * t, nz = pz - dz * t, d = Math.hypot(nx, ny, nz), R = this.r + c.r;
    if (d >= R || d < 1e-6) return;
    const k = 1 / d; this.x += nx * k * (R - d); this.y += ny * k * (R - d); this.z += nz * k * (R - d);
    const hit = this.contact(nx * k, ny * k, nz * k, 0.62, 0.25);
    if (hit > 0.8) { if (this.vz > 0.3) this.onGround = false; if (this.onHit) this.onHit(c.name, hit); }
  }

  /** 広告ボード・ベンチ・スタンドの壁 */
  hitSurroundings() {
    const P = CONFIG.pitch, r = this.r, low = this.z < P.boardH + r * 0.5, ax = Math.abs(this.x), ay = Math.abs(this.y), sx = Math.sign(this.x), sy = Math.sign(this.y);
    if (low && ax > P.boardX - r && ax < P.boardX + 0.5) { this.x = sx * (P.boardX - r); this.contact(-sx, 0, 0, 0.42, 0.3); }
    if (low && ay > P.boardY - r && ay < P.boardY + 0.5) { this.y = sy * (P.boardY - r); this.contact(0, -sy, 0, 0.42, 0.3); }
    if (this.y > 46.0 - r && this.y < 47.3 && ax > 11 && ax < 23 && this.z < 2.2) { this.y = 46.0 - r; this.contact(0, -1, 0, 0.25, 0.4); }
    // 観客席: 傾斜した床で受け止める
    const out = Math.max(ax - P.wallX, ay - P.wallY);
    if (out > -r) {
      const floor = 1.25 + Math.max(out, 0) * 0.55;
      if (this.z < floor + r) { if (out < 0.4) { if (ax - P.wallX > ay - P.wallY) { this.x = sx * (P.wallX - r); this.contact(-sx, 0, 0, 0.35, 0.3); } else { this.y = sy * (P.wallY - r); this.contact(0, -sy, 0, 0.35, 0.3); } } else { this.z = floor + r; this.vx *= 0.3; this.vy *= 0.3; this.vz = Math.abs(this.vz) * 0.25; this.wx *= 0.5; this.wy *= 0.5; } }
    }
  }

  spin(dt) {
    const w = Math.hypot(this.wx, this.wy, this.wz), a = w * dt;
    if (a < 1e-5) return;
    const x = this.wx / w, y = this.wy / w, z = this.wz / w, c = Math.cos(a), s = Math.sin(a), t = 1 - c, m = this.m;
    const R = [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c], o = new Array(9);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) o[i * 3 + j] = R[i * 3] * m[j] + R[i * 3 + 1] * m[3 + j] + R[i * 3 + 2] * m[6 + j];
    for (let i = 0; i < 3; i++) { let l = Math.hypot(o[i * 3], o[i * 3 + 1], o[i * 3 + 2]); for (let j = 0; j < 3; j++) o[i * 3 + j] /= l; } // 誤差の蓄積を防ぐ
    this.m = o;
  }

  /** 弾道予測。突風を除いた平均風で、最初に地面へ着くまで計算する */
  predict(launch) {
    const s = { x: this.x, y: this.y, z: this.z, ...launch }, w = [0, 0], pts = [[s.x, s.y, s.z]], dt = 1 / 120;
    for (let i = 1; i < 900; i++) {
      this.weather.windAt(s.z, false, w); BallPhysics.air(s, w, dt);
      if (s.z < this.r) { pts.push([s.x, s.y, this.r]); break; }
      if (i % 4 === 0) pts.push([s.x, s.y, s.z]);
    }
    return pts;
  }
}

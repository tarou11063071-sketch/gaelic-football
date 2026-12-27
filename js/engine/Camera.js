'use strict';
/* ---------------------------------------------------------------------
   Camera  (4 つの視点と、その間の補間)
     broadcast : 中継風。横から、ボールと操作選手を追う
     endline   : 縦視点。攻める方向がいつも画面の上
     player    : 操作中の選手のすぐ後ろに付くクローズアップ
     tactical  : ピッチ全体を見渡す俯瞰
   練習とマウステストの broadcast は、これまでの構図のまま。
   --------------------------------------------------------------------- */
const VIEWS = {
  broadcast: { title: 'BROADCAST', name: 'ブロードキャスト視点' }, endline: { title: 'ENDLINE', name: 'ダイナミック縦視点' },
  player: { title: 'PLAYER CAM', name: '個人ロックオン視点' }, tactical: { title: 'TACTICAL WIDE', name: '全体戦術ビュー' }
};

class Camera {
  constructor() {
    this.mode = 'broadcast'; this.ease = 1; this.W = 1280; this.H = 720;
    this.px = 0; this.py = -64; this.pz = 19; this.yaw = 0.3; this.pitch = -0.24; this.lf = Math.log(1500);
    this.cx = 640; this.inset = 0;                         // cx = 画面上の中心。パネルの幅だけ左へずらす
    this.F = [0, 1, 0]; this.R = [1, 0, 0]; this.U = [0, 0, 1]; this.vp = new Float32Array(16);
    this.basis();
  }
  get f() { return this._f; }
  get viewW() { return this.W - this.inset; }
  resize(w, h, inset) { this.W = w; this.H = h; this.inset = inset; }
  basis() {
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    this.F = [sy * cp, cy * cp, sp]; this.R = [cy, -sy, 0]; this.U = cross3(this.R, this.F); this._f = Math.exp(this.lf);
  }
  /** ワールド座標 → 画面座標。out = {x, y, s: 1m のピクセル数, d: 奥行き} */
  project(x, y, z, out) {
    const dx = x - this.px, dy = y - this.py, dz = z - this.pz, F = this.F, R = this.R, U = this.U;
    const d = dx * F[0] + dy * F[1] + dz * F[2];
    out.d = d;
    if (d < 0.6) return false;
    const s = this._f / d;
    out.s = s; out.x = this.cx + (dx * R[0] + dy * R[1]) * s; out.y = this.H * 0.5 - (dx * U[0] + dy * U[1] + dz * U[2]) * s;
    return true;
  }
  /** 画面座標 → 地面 (z=0) の点 */
  toGround(sx, sy) {
    const a = sx - this.cx, b = this.H / 2 - sy, F = this.F, R = this.R, U = this.U, f = this._f;
    const dz = F[2] * f + U[2] * b;
    if (dz > -1e-3) return null;
    const t = -this.pz / dz;
    return { x: this.px + (F[0] * f + R[0] * a + U[0] * b) * t, y: this.py + (F[1] * f + R[1] * a + U[1] * b) * t };
  }
  viewProjection() {
    const n = 1, far = 700, A = (far + n) / (far - n), B = -2 * far * n / (far - n), sx = 2 * this._f / this.W, sy = 2 * this._f / this.H, P = [this.px, this.py, this.pz], m = this.vp, ox = 2 * this.cx / this.W - 1;
    for (let i = 0; i < 3; i++) { m[i * 4] = this.R[i] * sx + this.F[i] * ox; m[i * 4 + 1] = this.U[i] * sy; m[i * 4 + 2] = this.F[i] * A; m[i * 4 + 3] = this.F[i]; }
    const d = dot3(P, this.F);
    m[12] = -dot3(P, this.R) * sx - d * ox; m[13] = -dot3(P, this.U) * sy; m[14] = -d * A + B; m[15] = -d;
    return m;
  }

  /** 画面に収めたい点の集まりから、向きとズームを決める */
  frame(points, eye, minWidth, pad) {
    let y0 = 9, y1 = -9, p0 = 9, p1 = -9, dist = 0;
    for (const p of points) {
      const dx = p[0] - eye[0], dy = p[1] - eye[1], dz = p[2] - eye[2], h = Math.hypot(dx, dy), yaw = Math.atan2(dx, dy), pit = Math.atan2(dz, h);
      y0 = Math.min(y0, yaw); y1 = Math.max(y1, yaw); p0 = Math.min(p0, pit); p1 = Math.max(p1, pit); dist = Math.max(dist, h);
    }
    const hx = Math.tan((y1 - y0) / 2) + 1e-4, hy = Math.tan((p1 - p0) / 2) + 1e-4;
    const f = Math.min(this.viewW * (0.5 - pad) / hx, this.H * (0.5 - pad) / hy, this.viewW * dist / minWidth);
    return { yaw: (y0 + y1) / 2, pitch: (p0 + p1) / 2, f: clamp(f, 260, 12000) };
  }

  /** 視点を変える。切り替えた直後は、ゆっくり動き出してなめらかにつなぐ */
  setMode(m) { m = m === 'overview' ? 'tactical' : m; if (!VIEWS[m] || m === this.mode) return false; this.mode = m; this.ease = 0; return true; }
  nextMode() { const k = Object.keys(VIEWS); return k[(k.indexOf(this.mode) + 1) % k.length]; }
  /** 画面の上下左右が、ピッチの軸からずれる視点か (方向キーの読み替えが必要か) */
  get turned() { return this.mode === 'endline' || this.mode === 'player'; }
  /** 方向キー (右, 上) を、今の画面の向きに合わせたピッチ上の向きへ直す。横からの視点では、ピッチの軸のまま */
  toPitch(m) { if (!this.turned && Math.abs(wrapAngle(this.yaw)) < 0.8) return m; const c = Math.cos(this.yaw), s = Math.sin(this.yaw); return { x: m.x * c + m.y * s, y: -m.x * s + m.y * c }; }

  /** ピッチ全体が入る位置を探す */
  overview(deg = 22.5) {
    const { hx, hy } = CONFIG.pitch, f = this.H / 2 / Math.tan(19 * Math.PI / 180), el = deg * Math.PI / 180;
    for (let D = 90; ; D += 2) {
      const y = -D * Math.cos(el), z = D * Math.sin(el), near = Math.atan2(-z, -hy - 5 - y), pitch = near + Math.atan(this.H * 0.435 / f);
      const d = (-hy - y) * Math.cos(pitch) - z * Math.sin(pitch);
      if ((hx + 4) * f / d < this.viewW * 0.49 || D > 900) return { eye: [0, y, z], yaw: 0, pitch, f };
    }
  }

  /**
   * 選手操作モードの追従。操作選手とボールの中間点に、速度の先読みを足した点を画面の中心に置く。
   * カメラも横へ付いていくが、少し遅らせてゴールの口が斜め前から見えるようにする。
   */
  follow(focus, asp) {
    const b = focus.ball, v = focus.vel, p = focus.player, G = CONFIG.pitch.hx * focus.side, shot = focus.phase === 'flight', end = focus.phase === 'signal';
    const mx = shot ? b[0] : (p.x + b[0]) / 2, my = shot ? b[1] : (p.y + b[1]) / 2, k = shot ? 0.35 : 0.55, lx = clamp((shot ? v[0] : p.vx) * k, -9, 9), ly = clamp((shot ? v[1] : p.vy) * k, -6, 6);
    const cx = clamp(mx + lx, -74, 74), cy = clamp(my + ly, -44, 44), goal = [[G, 4.4, 0], [G, -4.4, 0], [G, 0, 6.2]];
    const eye = [clamp((end ? G : cx) * 0.60, -40, 40), -63 + clamp(cy, -30, 30) * 0.10, 18.5];
    if (end) return { eye, speed: 2.8, ...this.frame([[G, 6.8, 0], [G, -6.8, 0], [G, 0, 6.4], [G, 0, -2.6]], eye, 17 * asp, 0.09) };
    const pts = [[cx, cy, 0.9]], add = (x, y, z) => pts.push([x, y, z], [2 * cx - x, 2 * cy - y, 0]);          // 中心に対して対称に広げ、中心をずらさない
    add(b[0], b[1], 0); pts.push([b[0], b[1], Math.max(0, b[2])]); if (!shot) add(p.x, p.y, 0);
    const dg = Math.hypot(G - b[0], b[1]), toward = shot ? (v[0] * (G - b[0]) - v[1] * b[1]) / (Math.hypot(v[0], v[1]) * dg + 1e-3) : 0;
    if (dg < (focus.aiming ? 58 : 34) || (shot && dg < 52 && toward > 0.75)) pts.push(...goal);
    return { eye, speed: shot ? 3.6 : focus.aiming ? 2.6 : 3.4, ...this.frame(pts, eye, (shot ? 40 : focus.wide || 27) * asp, 0.14) };
  }

  /** yaw を固定したまま、点が全部入る俯仰角とズームを決める。カメラより後ろの点は使わない */
  frameFixed(points, eye, yaw, minWidth, pad, fMax) {
    const s = Math.sin(yaw), c = Math.cos(yaw); let p0 = 9, p1 = -9, wide = 0.02, dist = 1; const q = [];
    for (const p of points) { const dx = p[0] - eye[0], dy = p[1] - eye[1], ahead = dx * s + dy * c; if (ahead < 3) continue; const pit = Math.atan2(p[2] - eye[2], ahead); p0 = Math.min(p0, pit); p1 = Math.max(p1, pit); wide = Math.max(wide, Math.abs(dx * c - dy * s) / ahead); dist = Math.max(dist, ahead); q.push(ahead); }
    if (!q.length) return { yaw, pitch: -0.35, f: this.H }; const f = Math.min(this.viewW * (0.5 - pad) / wide, this.H * (0.5 - pad) / (Math.tan((p1 - p0) / 2) + 1e-4), this.viewW * q[0] / minWidth);
    return { yaw, pitch: (p0 + p1) / 2, f: clamp(f, this.H * 0.42, fMax || 4200) };
  }

  /** 縦視点。攻める方向 d を画面の上に固定し、ボールの後ろから前方を見渡す */
  endline(focus, asp) {
    const d = focus.attack || 1, b = focus.ball, v = focus.vel, p = focus.player || { x: b[0], y: b[1], vx: 0, vy: 0 }, P = CONFIG.pitch, G = P.hx * d, yaw = d * Math.PI / 2, shot = focus.phase === 'flight';
    const mx = shot ? b[0] : p.x * 0.35 + b[0] * 0.65, my = shot ? b[1] : p.y * 0.45 + b[1] * 0.55, cx = clamp(mx + clamp(v[0] * 0.25, -6, 6), -P.hx, P.hx), cy = clamp(my + clamp((shot ? v[1] : p.vy) * 0.3, -4, 4), -38, 38), back = focus.near || 27;
    const eye = [clamp(cx - d * back, -79, 79), clamp(cy * 0.86, -34, 34), focus.near ? back * 0.30 : 13.5], near = Math.abs(cx - eye[0]), pts = [[cx, cy, 0.8], [cx + d * (focus.near ? 6 : 26), cy, 0], [clamp(cx - d * Math.min(9, near - 5), -76, 76), cy, 0]];
    if (!shot) pts.push([p.x, p.y, 0]); pts.push([b[0], b[1], Math.max(0, b[2])]);
    if (Math.hypot(G - b[0], b[1]) < 56) pts.push([G, 4.2, 0], [G, -4.2, 0], [G, 0, 6.4]);
    return { eye, speed: 3.2, ...this.frameFixed(pts, eye, yaw, (focus.wide || 36) * 0.86 * asp, 0.10) };
  }

  /** 操作中の選手のすぐ後ろ。ボールが前にあれば、少しだけそちらへ向きを寄せる */
  close(focus) {
    const d = focus.attack || 1, b = focus.ball, p = focus.self || focus.player, base = d * Math.PI / 2, dx = b[0] - p.x, dy = b[1] - p.y, off = wrapAngle(Math.atan2(dx, dy) - base), dist = Math.hypot(dx, dy);
    const lean = dist > 1.5 && Math.abs(off) < 1.9 ? clamp(off, -0.42, 0.42) * smooth(1.5, 8, dist) * (1 - smooth(1.5, 1.9, Math.abs(off))) : 0, yaw = base + lean, s = Math.sin(yaw), c = Math.cos(yaw), P = CONFIG.pitch;
    const eye = [clamp(p.x - s * 9.2, -P.hx - 6.6, P.hx + 6.6), clamp(p.y - c * 9.2, -P.hy - 3.6, P.hy + 3.6), 3.9], up = clamp((b[2] - 3) * 0.018, 0, 0.16);
    return { eye, speed: 5.2, yaw, pitch: -0.135 + up, f: Math.min(this.H * 1.12, this.viewW * 0.95) };
  }

  /**
   * focus: { ball:[x,y,z], vel:[..], phase:'idle'|'aim'|'flight'|'signal', side:±1, target:[x,y]|null,
   *          player: 操作中の Player | undefined, self: 近くへ引き寄せる前の操作選手, attack: 画面の上へ攻める向き ±1, aiming: ゴールへ向けてチャージ中か }
   */
  update(dt, focus, instant) {
    let t, eye, speed;
    if (this.mode === 'tactical') { t = this.overview(focus.player ? 36 : 22.5); eye = t.eye; speed = 2.6; }
    else if (this.turned && focus.phase !== 'signal') { t = this.mode === 'player' && focus.self ? this.close(focus) : this.endline(focus, clamp(this.viewW / this.H / 1.6, 0.42, 1.1)); eye = t.eye; speed = t.speed; }
    else if (focus.player) { t = this.follow(focus, clamp(this.viewW / this.H / 1.6, 0.36, 1.1)); eye = t.eye; speed = t.speed; }
    else {
      const b = focus.ball, v = focus.vel, gx = focus.side * CONFIG.pitch.hx, asp = clamp(this.viewW / this.H / 1.6, 0.36, 1.1), dg = Math.hypot(gx - b[0], b[1]);
      eye = [clamp(b[0] * 0.10, -7, 7), -64, 19];
      const pts = [[b[0], b[1], Math.max(0, b[2])]]; let minW = 34, pad = 0.15; speed = 3.2;
      const goalPts = [[gx, 4.6, 0], [gx, -4.6, 0], [gx, 0, 6.5]];
      if (focus.phase === 'signal') { pts.length = 0; pts.push([gx, 6.8, 0], [gx, -6.8, 0], [gx, 0, 6.4], [gx, 0, -2.6]); minW = 17; pad = 0.09; speed = 2.6; }
      else if (focus.phase === 'aim') { if (focus.target) pts.push([clamp(focus.target[0], -78, 78), clamp(focus.target[1], -48, 48), 0]); if (dg < 62) pts.push(...goalPts); minW = 36; speed = 2.4; }
      else if (focus.phase === 'flight') {
        const L = 0.55, sp = Math.hypot(v[0], v[1]);
        pts.push([clamp(b[0] + v[0] * L, -80, 80), clamp(b[1] + v[1] * L, -50, 50), Math.max(0, b[2] + v[2] * L * 0.6)], [b[0], b[1], 0]);
        const toward = (v[0] * (gx - b[0]) - v[1] * b[1]) / (sp * dg + 1e-3);
        if (dg < 50 && toward > 0.75) pts.push(...goalPts);
        minW = lerp(22, 36, smooth(3, 22, sp)); speed = 3.8;
      } else if (dg < 47) { pts.push(...goalPts); minW = 30; }
      if (focus.phase !== 'signal') pts.push([b[0], b[1] - 5, 0]);
      t = this.frame(pts, eye, minW * asp, pad);
      if (focus.phase === 'idle') speed = 2.2;
    }
    this.ease = Math.min(1, this.ease + dt / 0.9); speed *= 0.55 + 0.45 * this.ease;
    const tg = { px: eye[0], py: eye[1], pz: eye[2], yaw: t.yaw, pitch: t.pitch, lf: Math.log(t.f), cx: this.viewW / 2 };
    for (const k in tg) { if (instant) { this[k] = tg[k]; this[k + 'V'] = 0; } else spring(this, k, tg[k], speed, dt); }
    this.basis();
  }
}

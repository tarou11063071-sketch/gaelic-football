'use strict';
/* ---------------------------------------------------------------------
   KickController  (マウステスト用: ドラッグして離すと蹴る)
   --------------------------------------------------------------------- */
class KickController {
  constructor(engine, el) {
    this.e = engine; this.loft = 38; this.curve = 0; this.preview = true; this.placing = false; this.drag = null; this.shot = null;
    el.addEventListener('pointerdown', ev => this.down(ev, el)); el.addEventListener('pointermove', ev => this.move(ev));
    el.addEventListener('pointerup', ev => this.up(ev)); el.addEventListener('pointercancel', () => this.cancel());
    el.addEventListener('contextmenu', ev => { ev.preventDefault(); if (this.e.playerMode) return; this.place(ev.clientX, ev.clientY); });
    el.addEventListener('wheel', ev => { ev.preventDefault(); if (this.e.playerMode) return; this.setLoft(this.loft - Math.sign(ev.deltaY) * 2); }, { passive: false });
  }
  setLoft(v) { this.loft = clamp(Math.round(v), 2, 70); this.e.ui.syncKick(); this.compute(); }
  setCurve(v) { this.curve = clamp(v, -1, 1); this.e.ui.syncKick(); this.compute(); }
  place(x, y) { const g = this.e.camera.toGround(x, y); if (g) this.e.placeBall(clamp(g.x, -69, 69), clamp(g.y, -42, 42)); }

  down(ev, el) {
    if (ev.button !== 0 || !ev.isPrimary || this.e.playerMode) return;
    if (this.placing) { this.place(ev.clientX, ev.clientY); this.e.ui.setPlacing(false); return; }
    if (this.e.phase === 'dead') this.e.resetBall();
    if (!this.e.canKick()) { this.e.ui.toast('ボールが止まってから蹴れます', 'R キーでやり直せます', '#8d9591', 1.4); return; }
    el.setPointerCapture(ev.pointerId); this.drag = { x0: ev.clientX, y0: ev.clientY, x: ev.clientX, y: ev.clientY }; this.shot = null;
  }
  move(ev) { if (!this.drag || !ev.isPrimary) return; this.drag.x = ev.clientX; this.drag.y = ev.clientY; this.compute(); }
  up(ev) { if (!this.drag || !ev.isPrimary) return; this.compute(); const s = this.shot; this.cancel(); if (s) this.e.kick(s); }
  cancel() { this.drag = null; this.shot = null; }

  /** 画面上の引っ張りを、ボール位置での地面の方向と強さに変換する */
  compute() {
    const D = this.drag; if (!D) return;
    const cam = this.e.camera, b = this.e.ball, sx = D.x0 - D.x, sy = D.y0 - D.y, len = Math.hypot(sx, sy), o = {}, u = {}, v = {};
    const power = clamp((len - 8) / (Math.min(cam.W, cam.H) * 0.36), 0, 1);
    if (power <= 0.01 || !cam.project(b.x, b.y, 0, o)) { this.shot = null; return; }
    cam.project(b.x + 0.5, b.y, 0, u); cam.project(b.x, b.y + 0.5, 0, v);
    const a = u.x - o.x, c = u.y - o.y, d = v.x - o.x, e = v.y - o.y, det = a * e - c * d; if (Math.abs(det) < 1e-6) return;
    let gx = (sx * e - sy * d) / det, gy = (a * sy - c * sx) / det; const l = Math.hypot(gx, gy) || 1; gx /= l; gy /= l;
    const speed = lerp(CONFIG.kick.min, CONFIG.kick.max, power), launch = BallPhysics.launch({ x: gx, y: gy }, speed, this.loft, this.curve);
    const side = gx >= 0 ? 1 : -1, zone = ScoreJudge.zone(b.x, b.y, side), pts = b.predict(launch);
    this.shot = { dir: { x: gx, y: gy }, speed, power, loft: this.loft, launch, side, zone, pts, land: pts[pts.length - 1] };
  }

  draw(br) {
    const D = this.drag, S = this.shot, { ctx, cam } = br, b = this.e.ball, a = {};
    if (!D || !S) return;
    const col = S.zone.two ? '243,154,43' : '255,255,255', ring = (x, y, r, alpha, w) => { ctx.beginPath(); for (let i = 0; i <= 36; i++) { const t = i / 36 * TAU; if (!cam.project(x + Math.cos(t) * r, y + Math.sin(t) * r, 0.01, a)) return; i ? ctx.lineTo(a.x, a.y) : ctx.moveTo(a.x, a.y); } ctx.strokeStyle = `rgba(${col},${alpha})`; ctx.lineWidth = w; ctx.stroke(); };
    ring(b.x, b.y, 0.8, 0.85, 2);
    if (this.preview) {
      ctx.setLineDash([7, 8]); ctx.beginPath();
      S.pts.forEach((p, i) => { if (cam.project(p[0], p[1], 0.01, a)) i ? ctx.lineTo(a.x, a.y) : ctx.moveTo(a.x, a.y); });
      ctx.strokeStyle = 'rgba(6,12,9,.42)'; ctx.lineWidth = 2; ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = `rgb(${col})`;
      for (let i = 1; i < S.pts.length; i++) { const p = S.pts[i], f = i / S.pts.length; if (!cam.project(p[0], p[1], p[2], a)) continue; ctx.globalAlpha = 0.95 - f * 0.5; ctx.beginPath(); ctx.arc(a.x, a.y, clamp(a.s * 0.07, 2.3, 3.4) * (1 - f * 0.35), 0, TAU); ctx.fill(); }
      ctx.globalAlpha = 1; ring(S.land[0], S.land[1], 1.1, 0.9, 2); ring(S.land[0], S.land[1], 0.35, 0.7, 1.5);
    } else {
      const L = 3 + S.power * 9; ctx.beginPath(); cam.project(b.x + S.dir.x * 1.1, b.y + S.dir.y * 1.1, 0.01, a); ctx.moveTo(a.x, a.y); cam.project(b.x + S.dir.x * L, b.y + S.dir.y * L, 0.01, a); ctx.lineTo(a.x, a.y); ctx.strokeStyle = `rgba(${col},.9)`; ctx.lineWidth = 3; ctx.stroke();
    }
    /* 引っ張り量のゲージ */
    ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(D.x0, D.y0); ctx.lineTo(D.x, D.y); ctx.stroke();
    ctx.lineCap = 'round'; ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(8,14,11,.55)'; ctx.beginPath(); ctx.arc(D.x, D.y, 24, 0, TAU); ctx.stroke();
    ctx.strokeStyle = `rgb(${col})`; ctx.beginPath(); ctx.arc(D.x, D.y, 24, -Math.PI / 2, -Math.PI / 2 + TAU * S.power); ctx.stroke();
  }
}

'use strict';
/* ---------------------------------------------------------------------
   MinimapRenderer  (ピッチ全体の俯瞰レーダー)
   白線は大きさが変わったときだけ別の canvas に描き、毎フレームは点だけを重ねる。
   --------------------------------------------------------------------- */
class MinimapRenderer {
  constructor(canvas) { this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.base = document.createElement('canvas'); this.key = ''; }

  /** 画面上の大きさに合わせて canvas と白線を作り直す */
  layout() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight, d = Math.min(devicePixelRatio || 1, 2), key = `${w}x${h}x${d}`; if (!w || !h) return false; if (key === this.key) return true;
    this.key = key; this.w = w; this.h = h; this.d = d; for (const c of [this.canvas, this.base]) { c.width = Math.round(w * d); c.height = Math.round(h * d); }
    const P = CONFIG.pitch, m = 7; this.s = Math.min((w - m * 2) / P.length, (h - m * 2) / P.width); this.paintBase(this.base.getContext('2d')); return true;
  }
  X(x) { return this.w / 2 + x * this.s; }
  Y(y) { return this.h / 2 - y * this.s; }

  paintBase(c) {
    const P = CONFIG.pitch, s = this.s; c.setTransform(this.d, 0, 0, this.d, 0, 0); c.clearRect(0, 0, this.w, this.h);
    c.fillStyle = 'rgba(38,84,46,.55)'; c.fillRect(this.X(-P.hx), this.Y(P.hy), P.length * s, P.width * s);
    const line = (x0, y0, x1, y1) => { c.beginPath(); c.moveTo(this.X(x0), this.Y(y0)); c.lineTo(this.X(x1), this.Y(y1)); c.stroke(); };
    c.lineWidth = 1; c.strokeStyle = 'rgba(243,239,228,.26)'; for (const x of [50, 25]) for (const k of [1, -1]) line(x * k, -P.hy, x * k, P.hy);
    c.strokeStyle = 'rgba(243,239,228,.62)'; c.strokeRect(this.X(-P.hx), this.Y(P.hy), P.length * s, P.width * s); line(0, -P.hy, 0, P.hy);
    for (const k of [1, -1]) {
      for (const R of [P.largeRect, P.smallRect]) c.strokeRect(Math.min(this.X(k * P.hx), this.X(k * (P.hx - R.depth))), this.Y(R.width / 2), R.depth * s, R.width * s);
      const a = Math.acos(20 / P.arcRadius); c.strokeStyle = 'rgba(243,154,43,.85)'; c.beginPath(); c.arc(this.X(k * P.hx), this.Y(0), P.arcRadius * s, k > 0 ? Math.PI - a : -a, k > 0 ? Math.PI + a : a); c.stroke(); c.strokeStyle = 'rgba(243,239,228,.62)';   // 40m アーク (20m ラインより外側だけ)
      c.fillStyle = '#f3efe4'; c.fillRect(this.X(k * P.hx) - 1.5, this.Y(CONFIG.goal.width / 2), 3, CONFIG.goal.width * s);
    }
  }

  draw(e) {
    if (!this.layout()) return; const c = this.ctx, b = e.ball, dot = Math.max(2.3, this.s * 1.7);
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, this.canvas.width, this.canvas.height); c.drawImage(this.base, 0, 0); c.setTransform(this.d, 0, 0, this.d, 0, 0);
    for (const team of ['away', 'home']) {
      c.fillStyle = CONFIG.teams[team].color; c.strokeStyle = 'rgba(6,12,9,.75)'; c.lineWidth = 1; c.beginPath();
      for (const p of e[team]) { const x = this.X(p.x), y = this.Y(p.y), r = p.isKeeper ? dot * 0.95 : dot; if (team === 'away') { c.moveTo(x, y - r * 1.25); c.lineTo(x + r * 1.25, y); c.lineTo(x, y + r * 1.25); c.lineTo(x - r * 1.25, y); c.closePath(); } else { c.moveTo(x + r, y); c.arc(x, y, r, 0, TAU); } }   // 色だけに頼らず、ホームは丸、アウェイはひし形
      c.fill(); c.stroke();
    }
    const a = e.active; if (!e.autoPlay && e.home.includes(a)) { c.strokeStyle = '#ffffff'; c.lineWidth = 1.6; c.beginPath(); c.arc(this.X(a.x), this.Y(a.y), dot + 2.6, 0, TAU); c.stroke(); }
    c.fillStyle = '#ffffff'; c.strokeStyle = 'rgba(0,0,0,.9)'; c.lineWidth = 1.2; c.beginPath(); c.arc(this.X(clamp(b.x, -72, 72)), this.Y(clamp(b.y, -45, 45)), dot * 0.78, 0, TAU); c.fill(); c.stroke();
  }
}

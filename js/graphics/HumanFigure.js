'use strict';
/* ---------------------------------------------------------------------
   HumanFigure  (関節を 3D 座標で持つ人型。アンパイア用)
   --------------------------------------------------------------------- */
class HumanFigure {
  /**
   * o: { x, y, heading, style, armR:{e,h}, armL:{e,h}, sway }
   * 関節のローカル座標は [右, 前, 高さ]
   */
  static draw(br, o) {
    const { cam, light } = br, ch = Math.cos(o.heading), sh = Math.sin(o.heading), st = o.style, sw = o.sway || 0;
    const W = j => { const r = j[0] + sw * j[2] * 0.03; return [o.x + j[1] * ch + r * sh, o.y + j[1] * sh - r * ch, j[2]]; };
    const vis = light.sunVisible(o.x, o.y), limb = (p, q, r0, r1, c) => { const a = W(p), b = W(q); br.tube(...a, ...b, r0, r1, c, { vis, cap: true }); };
    const depth = j => { const w = W(j); return (w[0] - cam.px) * cam.F[0] + (w[1] - cam.py) * cam.F[1] + (w[2] - cam.pz) * cam.F[2]; };
    const facing = -(ch * cam.F[0] + sh * cam.F[1]);       // 1 = カメラを向いている
    const parts = [];
    for (const s of [-1, 1]) {
      const hip = [s * 0.095, 0, 0.92], knee = [s * 0.11, 0.03, 0.50], foot = [s * 0.13, -0.01, 0.09];
      parts.push({ d: depth(knee), f: () => { limb(hip, knee, 0.085, 0.062, st.trousers); limb(knee, foot, 0.062, 0.045, st.trousers); limb([s * 0.13, -0.05, 0.045], [s * 0.145, 0.17, 0.035], 0.045, 0.036, st.shoes); } });
      const a = s > 0 ? o.armR : o.armL, shd = [s * 0.205, 0, 1.44];
      parts.push({ d: (depth(a.e) + depth(a.h)) / 2 - 0.03, f: () => { limb(shd, a.e, 0.064, 0.052, st.top); limb(a.e, a.h, 0.052, 0.040, st.top); const h = W(a.h); br.sphere(...h, 0.047, st.skin, vis); } });
    }
    parts.push({ d: depth([0, 0, 1.1]), f: () => {
      const hem = st.coat ? 0.56 : 0.92;
      limb([0, 0, hem], [0, 0, 1.0], st.coat ? 0.225 : 0.165, 0.185, st.top); limb([0, 0, 0.98], [0, 0, 1.40], 0.185, 0.178, st.top); limb([-0.15, 0, 1.43], [0.15, 0, 1.43], 0.085, 0.085, st.top);
      if (facing > 0.15) {
        limb([0, 0.172, 1.44], [0, 0.185, 1.22], 0.045, 0.020, [0.55, 0.62, 0.70]); limb([0, 0.18, 1.43], [0, 0.19, 1.20], 0.020, 0.024, [0.02, 0.03, 0.05]);
        limb([0, 0.187, 1.18], [0, 0.222, hem + 0.02], 0.006, 0.006, [0.25, 0.25, 0.24]);
      }
      limb([0, 0, 1.46], [0, 0.01, 1.60], 0.055, 0.052, st.skin);
      const hd = W([0, 0.02, 1.70]), bk = W([0, -0.025, 1.735]);
      if (facing > 0) { br.sphere(...bk, 0.118, st.hair, vis); br.sphere(...hd, 0.106, st.skin, vis); const cap = W([0, 0.0, 1.775]); br.sphere(...cap, 0.094, st.hair, vis); }
      else { br.sphere(...hd, 0.106, st.skin, vis); br.sphere(...bk, 0.118, st.hair, vis); }
    } });
    parts.sort((a, b) => b.d - a.d).forEach(p => p.f());
  }
  static shadow(br, x, y) {
    for (const l of br.shadowLights(x, y)) { br.tubeShadow(l, x, y, 0, x, y, 1.45, 0.19); br.tubeShadow(l, x, y, 1.45, x, y, 1.82, 0.09); }
    br.groundBlob(x, y, 1, 0, 0.42, 0.42, [[0, 'rgba(3,6,5,.42)'], [1, 'rgba(3,6,5,0)']]);
  }
}

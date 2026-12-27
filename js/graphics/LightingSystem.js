'use strict';
/* ---------------------------------------------------------------------
   LightingSystem  (時間帯と天候を合成した光の状態。色はすべてリニア値)
   --------------------------------------------------------------------- */
const TIME_PRESETS = {
  day:   { sunDir: [-0.46, -0.50, 0.74], sunCol: [3.05, 2.86, 2.50], amb: [0.42, 0.52, 0.68], skyTop: [0.10, 0.29, 0.80], skyHor: [0.70, 0.93, 1.20], night: 0, lamps: 0.0, exposure: 0.66, inner: 0.25, haze: [0.52, 0.70, 0.90] },
  dusk:  { sunDir: [-0.95, 0.20, 0.265], sunCol: [3.75, 2.25, 1.18], amb: [0.37, 0.36, 0.47], skyTop: [0.095, 0.135, 0.34], skyHor: [1.20, 0.62, 0.32], night: 0, lamps: 0.35, exposure: 0.74, inner: 0.7, haze: [0.56, 0.40, 0.42] },
  night: { sunDir: [-0.30, 0.40, 0.85], sunCol: [0.0, 0.0, 0.0], amb: [0.075, 0.09, 0.125], skyTop: [0.0035, 0.006, 0.018], skyHor: [0.020, 0.028, 0.052], night: 1, lamps: 1.0, exposure: 0.70, inner: 1.0, haze: [0.012, 0.018, 0.034] }
};
const WEATHER_PRESETS = {
  clear: { overcast: 0.0, wet: 0, rain: 0, fog: 0.0005, cloud: 0.34, wind: 2.2, label: '晴れ' },
  rain:  { overcast: 0.88, wet: 1, rain: 1, fog: 0.0032, cloud: 1.0, wind: 5.0, label: '雨' },
  fog:   { overcast: 0.80, wet: 0.35, rain: 0, fog: 0.0066, cloud: 0.9, wind: 1.0, label: '霧' },
  wind:  { overcast: 0.10, wet: 0, rain: 0, fog: 0.0006, cloud: 0.60, wind: 14.0, label: '強風' }
};

class LightingSystem {
  constructor() { this.time = 'day'; this.cur = this.target('day', WEATHER_PRESETS.clear); this.f = {}; this.derive(); }

  /** 時間帯に天候を重ねた目標値 */
  target(time, w) {
    const t = TIME_PRESETS[time], o = w.overcast, day = 1 - t.night;
    const grey = lum(t.skyHor) * 0.55 + lum(t.skyTop) * 0.25, tint = mix3([0.90, 0.97, 1.06], scale3(t.skyHor, 1 / Math.max(lum(t.skyHor), 1e-3)), 0.22);
    const greySky = scale3(tint, grey);
    const skyHor = mix3(t.skyHor, scale3(greySky, 1.15), o), skyTop = mix3(t.skyTop, scale3(greySky, 0.78), o);
    let fog = mix3(t.haze, scale3([0.93, 0.98, 1.04], lum(skyHor)), 0.85 * o);
    if (t.night) fog = mix3(fog, [0.105, 0.120, 0.138], w.overcast);
    return {
      sunDir: norm3(t.sunDir), sunCol: scale3(t.sunCol, 1 - o * 0.93), amb: mix3(t.amb, scale3(tint, lum(t.amb) * (day ? 1.55 : 1.25)), o),
      skyTop, skyHor, fogCol: fog, night: t.night, lamps: Math.max(t.lamps, day ? o * 0.45 : 1), exposure: t.exposure, inner: t.inner, overcast: o, cloud: w.cloud, fogDen: w.fog
    };
  }

  update(dt, weatherSys, instant) {
    const T = this.target(this.time, weatherSys.preset), k = instant ? 1 : 1 - Math.exp(-dt * 2.6), c = this.cur;
    for (const key in T) c[key] = Array.isArray(T[key]) ? mix3(c[key], T[key], k) : lerp(c[key], T[key], k);
    c.sunDir = norm3(c.sunDir);
    this.derive();
  }

  derive() {
    const c = this.cur, sunL = lum(c.sunCol) * c.sunDir[2], ambL = lum(c.amb);
    this.sunShadow = clamp(sunL / (sunL + ambL), 0, 1) * 0.96;      // 直射光が地面の明るさに占める割合 = 影の濃さ
    this.floodShadow = c.night * 0.26 * (1 - c.overcast * 0.35);
  }

  /** スタンドが落とす影。1 = 日なた, 0 = 日陰 (シェーダー側 sunVis と同じ式) */
  sunVisible(x, y) {
    const S = this.cur.sunDir, W = CONFIG.stand;
    const tx = Math.abs(S[0]) < 1e-3 ? 1e6 : ((S[0] > 0 ? 97 : -97) - x) / S[0], ty = Math.abs(S[1]) < 1e-3 ? 1e6 : ((S[1] > 0 ? 66 : -66) - y) / S[1];
    const t = Math.min(tx, ty), h = t * S[2], H = tx < ty ? (S[0] > 0 ? W.right : W.left) : (S[1] > 0 ? W.far : W.near);
    return smooth(H - 0.4 - t * 0.012, H + 0.4 + t * 0.012, h);
  }

  /** 地面での照明塔の明るさ (相対値) */
  floodAt(x, y, z) {
    let s = 0;
    for (const L of CONFIG.floods) { const dx = L[0] - x, dy = L[1] - y, dz = L[2] - z, d2 = dx * dx + dy * dy + dz * dz; s += dz / Math.sqrt(d2) * 9000 / (d2 + 3500); }
    return s * this.cur.night;
  }

  /** リニア値 0..5 → 画面の明るさ 0..255 の変換表。ピクセル単位で描くもの (ボール・顔) が使う */
  toneTable() {
    const ex = this.cur.exposure; if (this.tableEx === ex) return this.table;
    this.table = this.table || new Uint8ClampedArray(2048); this.tableEx = ex;
    for (let i = 0; i < 2048; i++) { const v = i / 2048 * 5 * ex; this.table[i] = Math.pow(clamp((v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14), 0, 1), 1 / 2.2) * 255; }
    return this.table;
  }

  /** 面の色を CSS 文字列で返す。a = リニアの反射率, n = 法線 */
  css(a, nx, ny, nz, sunVis, dist, alpha) {
    const c = this.cur, S = c.sunDir;
    const nd = Math.max(nx * S[0] + ny * S[1] + nz * S[2], 0) * sunVis, up = 0.68 + 0.32 * nz, fl = c.night * (1.05 + 0.35 * nz - 0.28 * ny * 0.5);
    const f = 1 - Math.exp(-dist * c.fogDen), ex = c.exposure;
    let out = '';
    for (let i = 0; i < 3; i++) {
      const bounce = [0.05, 0.075, 0.02][i] * (1 - nz) * (nd + 0.6);
      let v = a[i] * (c.sunCol[i] * nd + c.amb[i] * up + bounce + fl * (i === 2 ? 1.05 : 1));
      v = (v * (1 - f) + c.fogCol[i] * f) * ex;
      v = clamp((v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14), 0, 1);
      out += (i ? ',' : '') + ((Math.pow(v, 1 / 2.2) * 255) | 0);
    }
    return alpha === undefined ? `rgb(${out})` : `rgba(${out},${alpha})`;
  }
}

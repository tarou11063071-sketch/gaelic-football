'use strict';
/* ---------------------------------------------------------------------
   FormationManager  (7 / 11 / 15 人制の配置と、4v3 を守るエリア制御)
   座標は「右へ攻める」向きの基準位置。実際の向きは dir (+1 = 右) を掛けて求める。
   役割: GK, FB (フルバック), HB (ハーフバック), MF, HF (ハーフフォワード), FF (フルフォワード)
   --------------------------------------------------------------------- */
const FORMATIONS = {
  15: [[1, 'GK', -66, 0], [2, 'FB', -47, -15], [3, 'FB', -50, 0], [4, 'FB', -47, 15], [5, 'HB', -28, -21], [6, 'HB', -31, 0], [7, 'HB', -28, 21], [8, 'MF', -7, -9], [9, 'MF', -7, 11], [10, 'HF', 17, -22], [11, 'HF', 20, 0], [12, 'HF', 17, 22], [13, 'FF', 41, -15], [14, 'FF', 45, 0], [15, 'FF', 41, 15]],
  11: [[1, 'GK', -66, 0], [2, 'FB', -44, -15], [3, 'FB', -47, 0], [4, 'FB', -44, 15], [5, 'MF', -13, -20], [6, 'MF', -9, 0], [7, 'MF', -13, 20], [8, 'HF', 20, -15], [9, 'HF', 20, 15], [10, 'FF', 43, -9], [11, 'FF', 43, 10]],
  7: [[1, 'GK', -66, 0], [2, 'FB', -42, -12], [3, 'FB', -42, 12], [4, 'MF', -9, -10], [5, 'MF', -7, 10], [6, 'FF', 34, -11], [7, 'FF', 34, 11]]
};
/** 役割ごとの前後の動ける範囲と、ボールの位置に合わせてずれる割合 */
const ROLE_RANGE = {
  GK: { min: -69, max: -52, slide: 0.05 }, FB: { min: -61, max: -10, slide: 0.32 }, HB: { min: -56, max: 24, slide: 0.52 },
  MF: { min: -48, max: 44, slide: 0.62 }, HF: { min: -34, max: 54, slide: 0.52 }, FF: { min: -8, max: 60, slide: 0.30 }
};

class FormationManager {
  constructor(size) { this.setSize(size); }
  setSize(size) { this.size = FORMATIONS[size] ? size : 15; this.lineup = FORMATIONS[this.size]; this.locks = new Map(); }

  /** 選手名簿。最初に操作するのは、中盤の選手 */
  roster() { return this.lineup.map(([number, role, x, y]) => ({ number, role, x, y, lookIndex: number - 1 })); }
  get starter() { return this.lineup.find(l => l[1] === 'MF')[0]; }

  /**
   * 基準位置 (アンカー)。ボールの前後位置 bx に合わせて全体を滑らかに押し上げ・引き下げる。
   * attack = 味方が保持しているか, T = 戦術
   */
  anchor(p, bx, by, dir, attack, T) {
    const r = ROLE_RANGE[p.role] || ROLE_RANGE.MF, prog = clamp(bx * dir, -62, 62), w = T.width * (attack ? 1.10 : 0.80);
    let x = p.home.x + prog * r.slide + T.line * (p.role === 'GK' ? 0 : 1) + (attack ? 7 : -7 * T.drop), y = p.home.y * w + by * (attack ? 0.18 : 0.34);
    if (!attack && prog < -12 && (p.role === 'HB' || p.role === 'MF' || p.role === 'HF')) { const k = smooth(-12, -45, prog); x = lerp(x, Math.max(x, -52), k); y = lerp(y, by * 0.45 + p.home.y * 0.55, k); }
    x = clamp(x, r.min, r.max); y = clamp(y, -CONFIG.pitch.hy + 3, CONFIG.pitch.hy - 3);
    return { x: x * dir, y };
  }

  /**
   * 4v3 のための固定役を決める。操作中の選手とボール保持者は当てにせず、残りの選手だけで人数を満たす。
   * 基準位置が最も後ろの選手を自陣へ、最も前の選手を敵陣へ固定する。
   */
  assignLocks(players, free, need) {
    const pool = players.filter(p => !p.isKeeper && !free.has(p)), by = [...pool].sort((a, b) => a.home.x - b.home.x || a.number - b.number), keeper = players.some(p => p.isKeeper) ? 1 : 0;
    const back = Math.min(Math.max(0, need.back - keeper), by.length), front = Math.min(need.front, by.length - back);
    players.forEach(p => this.locks.delete(p)); by.slice(0, back).forEach(p => this.locks.set(p, -1)); by.slice(by.length - front).forEach(p => this.locks.set(p, 1));
  }
  /** この選手が、その x へ行ってよいか */
  allows(p, x, dir) { const l = this.locks.get(p); return !l || x * dir * l > 0.6; }
  /** 目標を、固定された側のハーフから出ないように収める */
  clamp(p, t, dir) {
    const l = this.locks.get(p), P = CONFIG.pitch; if (l && t.x * dir * l < 1.4) t.x = 1.4 * l * dir;
    t.x = clamp(t.x, -P.hx + 0.6, P.hx - 0.6); t.y = clamp(t.y, -P.hy + 0.8, P.hy - 0.8); return t;
  }
}

'use strict';
/* ---------------------------------------------------------------------
   ScoreJudge  (得点判定。描画には依存しない)
   --------------------------------------------------------------------- */
const RESULTS = {
  goal:     { points: 3, title: 'GOAL（ゴール）', sub: '3点。緑の旗', flag: '#12a150', hold: 6.0, cheer: 1 },
  point:    { points: 1, title: 'POINT（ポイント）', sub: '1点。白の旗', flag: '#ffffff', hold: 5.6, cheer: 0.55 },
  twoPoint: { points: 2, title: 'TWO-POINTER（2ポイント）', sub: '40mアークの外から。2点。オレンジの旗', flag: '#f58a1f', hold: 5.8, cheer: 0.85 },
  wide:     { points: 0, title: 'WIDE（ワイド）', sub: '枠の外。両腕を交差', flag: '#8d9591', hold: 5.4, cheer: 0.15 },
  sideline: { points: 0, title: 'SIDELINE（サイドライン）', sub: 'ボールがサイドラインを割りました', flag: '#8d9591', hold: 2.6, cheer: 0 },
  carryOut: { points: 0, title: 'OUT OF PLAY（ラインの外）', sub: 'ボールを持ったままラインを越えました', flag: '#8d9591', hold: 2.0, cheer: 0 }
};

/** 反則の表示。判定は Player が行い、GameEngine.onFoul に届く */
const FOULS = {
  overcarry: { title: 'OVERCARRYING!（4歩超過）', sub: '4歩以内に E でソロ、または Q でバウンス' },
  doubleBounce: { title: 'DOUBLE BOUNCE!（連続バウンス反則）', sub: 'バウンスの次は E のソロが必要' }
};

class ScoreJudge {
  constructor() { this.reset(); }
  reset() { this.score = { 1: { g: 0, p: 0 }, '-1': { g: 0, p: 0 } }; }

  /** side のゴールから見た距離と、2ポイント圏かどうか */
  static zone(x, y, side) {
    const P = CONFIG.pitch, d = Math.hypot(P.hx - x * side, y);
    return { dist: d, two: d >= P.arcRadius && x * side <= P.hx - 20 };   // アークは 20m ラインの外側だけに引かれている
  }

  /** 1 ステップの移動 (前 → 今) を見て、ボール全体がラインを越えたら結果を返す */
  check(px, py, pz, b, kick) {
    const P = CONFIG.pitch, G = CONFIG.goal, r = b.r;
    for (const side of [1, -1]) {
      const a = px * side - P.hx - r, c = b.x * side - P.hx - r;
      if (a < 0 && c >= 0) {
        const t = a / (a - c), y = lerp(py, b.y, t), z = lerp(pz, b.z, t);
        if (Math.abs(y) > P.hy + r) return { type: 'sideline', side };
        if (Math.abs(y) < G.width / 2) {
          if (z < G.bar) return this.add('goal', side);
          return this.add(ScoreJudge.zone(kick.x, kick.y, side).two ? 'twoPoint' : 'point', side);
        }
        return { type: 'wide', side };
      }
    }
    if (Math.abs(b.y) > P.hy + r && Math.abs(b.x) < P.hx) return { type: 'sideline', side: Math.sign(b.x) || 1 };
    return null;
  }
  add(type, side) { const s = this.score[side]; if (type === 'goal') s.g++; else s.p += RESULTS[type].points; return { type, side }; }
}

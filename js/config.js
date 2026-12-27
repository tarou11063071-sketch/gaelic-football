'use strict';
/* ---------------------------------------------------------------------
   config.js  調整用の定数
   座標系: x = ピッチの長辺, y = 短辺 (奥が+), z = 高さ。単位は m と秒。
   --------------------------------------------------------------------- */
const CONFIG = {
  pitch: {
    length: 140, width: 86, hx: 70, hy: 43, lineWidth: 0.10,
    smallRect: { depth: 4.5, width: 14 },
    largeRect: { depth: 13, width: 19 },
    penaltySpot: 11, dRadius: 13, arcRadius: 40,
    turfHX: 84, turfHY: 52.5,              // 芝テクスチャが覆う範囲 (中心からの距離)
    boardX: 77.5, boardY: 47.5, boardH: 0.95,
    wallX: 81, wallY: 51
  },
  goal: { width: 6.5, bar: 2.5, postHeight: 10.5, postR: 0.06, barR: 0.055, netTop: 1.0, netBottom: 2.2 },
  ball: { r: 0.11, mass: 0.49, visual: 1.55, minPx: 5.5 },
  physics: {
    step: 1 / 240, g: 9.81, rho: 1.225,
    dry: { e: 0.64, mu: 0.55, roll: 0.105 },
    wet: { e: 0.46, mu: 0.30, roll: 0.085 }
  },
  kick: { min: 6, max: 32, sideSpin: 62, backSpin: 26 },
  stand: { near: 36, far: 39, left: 11, right: 39 },
  floods: [[-101, 80, 49], [112, 82, 53], [-101, -80, 49], [112, -82, 53]]
};

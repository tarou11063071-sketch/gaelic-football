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
  ball: { r: 0.11, mass: 0.49, visual: 1.55, visualHeld: 1.28, minPx: 5.5 },
  physics: {
    step: 1 / 240, g: 9.81, rho: 1.225,
    dry: { e: 0.64, mu: 0.55, roll: 0.105 },
    wet: { e: 0.46, mu: 0.30, roll: 0.085 }
  },
  kick: { min: 6, max: 32, sideSpin: 62, backSpin: 26 },
  stand: { near: 36, far: 39, left: 11, right: 39 },
  floods: [[-101, 80, 49], [112, 82, 53], [-101, -80, 49], [112, -82, 53]],

  /* ----- 選手 ----- */
  player: {
    radius: 0.36,                          // 選手同士がぶつかる円の半径
    run: 6.2, dash: 8.6, carryRun: 5.7, carryDash: 8.0,   // 最高速度 (m/s)
    accel: 28, friction: 18,               // 入力中の加速度 / 入力を離したときの減速 (m/s^2)
    turnRate: 15, aimTurnRate: 1.9, idleTurnRate: 2.2,    // 向きを変える速さ (rad/s): 通常 / チャージ中の照準 / 待機中の選手
    limitX: 2.6, limitY: 2.6               // ラインの外へ出られる距離 (m)
  },
  stamina: { max: 100, dashCost: 22, moveRegen: 14, idleRegen: 22, tiredBelow: 10, recoverAt: 25 },
  hold: { reach: 1.1, maxZ: 1.8, groundZ: 0.25, offset: 0.45, z: 1.05, blend: 0.10 },   // 捕球できる範囲と、抱える位置
  steps: { length: 1.4, limit: 4 },        // 1.4m で 1 歩。4 歩を超えると反則

  /* ----- アクション (時間は秒、速度は m/s) ----- */
  action: {
    pickup: { time: 0.22, slow: 0.70 },
    solo: { time: 0.32, contact: 0.40, lowZ: 0.20, topZ: 1.30 },
    bounce: { time: 0.26 },
    handpass: { time: 0.24, vMin: 14, vMax: 16, vz: 3.2, assistAngle: 35, assistMin: 3, assistMax: 18, assist: 0.60, receive: 1.8 },
    kick: { time: 0.25, contact: 0.30, charge: 0.85, v0: 15, v1: 17, vz0: 3.5, vz1: 4.5, spin: 5 },
    high: { time: 0.25, contact: 0.30, charge: 0.95, v0: 14, v1: 16, vz0: 8.5, vz1: 7.5, spin: 26 },
    tackle: { time: 0.28, cooldown: 0.70, lunge: 1.6, reach: 1.3, cone: 0.35, vMin: 6, vMax: 9, vz: 2.5, spread: 40, stun: 0.35 },
    regrab: { kick: 0.50, pass: 0.40, tackled: 0.60, tackler: 0.22 }                    // 手放した直後に自分で取り直せない時間
  },

  /* ----- キー割り当て (KeyboardEvent.code)。日本語入力がオンでも反応する ----- */
  keys: {
    up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
    dash: ['ShiftLeft', 'ShiftRight'], solo: ['KeyE'], bounce: ['KeyQ'], handpass: ['KeyJ'], kick: ['KeyK'], high: ['Space'], tackle: ['KeyL'],
    switch: ['Tab', 'KeyC'], camera: ['KeyC'], reset: ['KeyR'], cancel: ['Escape']
  },

  /* ----- チーム。色は sRGB。初期配置は右ゴールを攻める場合の座標 ----- */
  teams: {
    home: {
      kit: { main: '#00864f', sub: '#f4f4ee', shorts: '#f1f1ea', socks: '#00784a', trim: '#f4f4ee', pattern: 'stripes' },
      gkKit: { main: '#23282d', sub: '#1fae6d', shorts: '#23282d', socks: '#23282d', trim: '#1fae6d', pattern: 'band' },
      players: [
        { number: 1, role: 'GK', x: -66, y: 0 }, { number: 6, role: 'DF', x: 9, y: 11 }, { number: 8, role: 'MF', x: 22, y: 0 },
        { number: 11, role: 'FW', x: 36, y: 10 }, { number: 14, role: 'FW', x: 43, y: -13 }
      ], start: 8
    },
    away: {
      kit: { main: '#14234a', sub: '#e0ab2c', shorts: '#14234a', socks: '#14234a', trim: '#e0ab2c', pattern: 'band' },
      gkKit: { main: '#7a1f33', sub: '#e0ab2c', shorts: '#14234a', socks: '#7a1f33', trim: '#e0ab2c', pattern: 'band' },
      players: [
        { number: 1, role: 'GK', x: 68.4, y: 0 }, { number: 3, role: 'DF', x: 54, y: 6 }, { number: 4, role: 'DF', x: 50, y: -18 },
        { number: 9, role: 'MF', x: 33, y: -5 }, { number: 13, role: 'FW', x: 14, y: -15 }
      ]
    }
  },
  startBall: { x: 25, y: 0 },
  audio: { volume: 0.75 }
};

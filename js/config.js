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
    dive: { time: 0.78, reach: 2.05, radius: 0.46, vMax: 6.4 },                         // GK の横っ飛び。reach = 足元から指先まで
    call: { time: 2.4 },                   // 個人操作の「パス要求」「シュート要求」が続く時間
    regrab: { kick: 0.50, pass: 0.40, tackled: 0.60, tackler: 0.22 }                    // 手放した直後に自分で取り直せない時間
  },

  /* ----- 人の操作の補助 (ControlAssist) ----- */
  assist: {
    buffer: 0.40,                          // 先行入力をおぼえておく時間 (秒)
    tackle: { lunge: 3.2, turn: 1.3, hold: 0.12 },                                      // 踏み込む距離 (m)、相手へ向き直る角度 (rad)、寄せ始めるまでの長押し
    kick: { range: 54, lowRange: 24, goalAngle: 0.26, passAngle: 0.44, power: 3.6, pull: 0.80 },  // goalAngle = 枠の外側に許すずれ (rad)、power = 許す速さのずれ (m/s)、pull = 寄せる割合
    /* かんたん操作: tap = 短押しと長押しの境目 (秒)、shot / low = シュート / ゴール狙いになる距離 (m)、turn = 蹴る方向へ向く速さ、mark = 立ち止まってマークになるまで (秒)、timed = 目印で離したときに残るばらつき */
    simple: { tap: 0.24, shot: 46, low: 20, lowSpeed: 25, lowErr: 0.034, turn: 8, passAngle: 1.2, dashOn: 45, dashOff: 20, mark: 0.4, timed: 0.62 }
  },
  /** ゲームパッドで「かんたん」操作のとき */
  padSimple: { 0: ['handpass'], 1: ['high'], 2: ['high'], 3: ['high'], 7: ['dash'], 8: ['view'], 12: ['up'], 13: ['down'], 14: ['left'], 15: ['right'] },
  /** ゲームパッド (標準配置) のボタン番号 → 動作 */
  pad: { 0: ['handpass'], 1: ['kick'], 2: ['solo', 'tackle'], 3: ['high'], 4: ['switch'], 5: ['mark'], 6: ['bounce'], 7: ['dash'], 8: ['view'], 12: ['up'], 13: ['down'], 14: ['left'], 15: ['right'] },

  /* ----- キー割り当て (KeyboardEvent.code)。日本語入力がオンでも反応する ----- */
  keys: {
    up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
    dash: ['ShiftLeft', 'ShiftRight'], solo: ['KeyE'], bounce: ['KeyQ'], handpass: ['KeyJ'], kick: ['KeyK'], high: ['Space'], tackle: ['KeyL'], mark: ['KeyM'],
    switch: ['Tab', 'KeyC'], reset: ['KeyR'], cancel: ['Escape'], pause: ['Escape'], view: ['KeyV'],
    speed1: ['Digit1', 'Numpad1'], speed2: ['Digit2', 'Numpad2'], speed3: ['Digit3', 'Numpad3'], takeover: ['KeyT'], tacticHome: ['KeyZ'], tacticAway: ['KeyX'], nextWeather: ['KeyB'], nextTime: ['KeyN']   // 観戦用
  },
  /** 画面から割り当てを変えられる操作。移動 (WASD と矢印) とポーズ (Esc) は固定 */
  keyNamesSimple: { handpass: 'パス / 選手切替', high: 'シュート / タックル', view: '視点切替', reset: 'やり直し' },
  keyNames: { dash: 'ダッシュ', solo: 'ソロ', bounce: 'バウンス', handpass: 'ハンドパス / パス要求', kick: 'キック', high: 'ハイシュート / シュート要求', tackle: 'タックル / GKの横っ飛び', switch: '選手切替', mark: 'マーク', view: '視点切替', reset: 'やり直し' },

  /* ----- チーム。色は sRGB。初期配置は右ゴールを攻める場合の座標 ----- */
  teams: {
    home: {
      name: 'HOME', abbr: 'DUB', color: '#1fae6d',         // 略称はスコアボード、color はスコアボードの帯とミニマップの点
      kit: { main: '#00864f', sub: '#f4f4ee', shorts: '#f1f1ea', socks: '#00784a', trim: '#f4f4ee', pattern: 'stripes' },
      gkKit: { main: '#23282d', sub: '#1fae6d', shorts: '#23282d', socks: '#23282d', trim: '#1fae6d', pattern: 'band' },
      players: [
        { number: 1, role: 'GK', x: -66, y: 0 }, { number: 6, role: 'DF', x: 9, y: 11 }, { number: 8, role: 'MF', x: 22, y: 0 },
        { number: 11, role: 'FW', x: 36, y: 10 }, { number: 14, role: 'FW', x: 43, y: -13 }
      ], start: 8
    },
    away: {
      name: 'AWAY', abbr: 'KER', color: '#e0ab2c',
      kit: { main: '#14234a', sub: '#e0ab2c', shorts: '#14234a', socks: '#14234a', trim: '#e0ab2c', pattern: 'band' },
      gkKit: { main: '#7a1f33', sub: '#e0ab2c', shorts: '#14234a', socks: '#7a1f33', trim: '#e0ab2c', pattern: 'band' },
      players: [
        { number: 1, role: 'GK', x: 68.4, y: 0 }, { number: 3, role: 'DF', x: 54, y: 6 }, { number: 4, role: 'DF', x: 50, y: -18 },
        { number: 9, role: 'MF', x: 33, y: -5 }, { number: 13, role: 'FW', x: 14, y: -15 }
      ]
    }
  },
  /* ----- 選べるチーム。実在のカウンティを思わせる配色。strength は、選手権のほかの試合を計算するときの強さ ----- */
  counties: [
    { id: 'DUB', name: 'Dublin', abbr: 'DUB', strength: 0.86, kit: { main: '#69b3e4', sub: '#14254d', shorts: '#14254d', socks: '#14254d', trim: '#14254d', pattern: 'shoulders' } },
    { id: 'KER', name: 'Kerry', abbr: 'KER', strength: 0.88, kit: { main: '#0c7a41', sub: '#f1c62d', shorts: '#f1f1ea', socks: '#0c7a41', trim: '#f1c62d', pattern: 'band' } },
    { id: 'GAL', name: 'Galway', abbr: 'GAL', strength: 0.80, kit: { main: '#7d1735', sub: '#f1f1ea', shorts: '#f1f1ea', socks: '#7d1735', trim: '#f1f1ea', pattern: 'solid' } },
    { id: 'ARM', name: 'Armagh', abbr: 'ARM', strength: 0.82, kit: { main: '#ee7717', sub: '#f1f1ea', shorts: '#f1f1ea', socks: '#ee7717', trim: '#f1f1ea', pattern: 'solid' } },
    { id: 'MAY', name: 'Mayo', abbr: 'MAY', strength: 0.77, kit: { main: '#14724a', sub: '#c9233a', shorts: '#f1f1ea', socks: '#c9233a', trim: '#c9233a', pattern: 'band' } },
    { id: 'DON', name: 'Donegal', abbr: 'DON', strength: 0.81, kit: { main: '#f4c51d', sub: '#0e6a3b', shorts: '#0e6a3b', socks: '#f4c51d', trim: '#0e6a3b', pattern: 'shoulders' } },
    { id: 'TYR', name: 'Tyrone', abbr: 'TYR', strength: 0.78, kit: { main: '#f2f2ee', sub: '#c71f30', shorts: '#c71f30', socks: '#f2f2ee', trim: '#c71f30', pattern: 'sash' } },
    { id: 'COR', name: 'Cork', abbr: 'COR', strength: 0.74, kit: { main: '#c3152c', sub: '#f1f1ea', shorts: '#f1f1ea', socks: '#c3152c', trim: '#f1f1ea', pattern: 'hoops' } }
  ],
  referee: { kit: { main: '#1b1d20', sub: '#e9e5d8', shorts: '#17181b', socks: '#17181b', trim: '#e9e5d8', pattern: 'band' } },
  startBall: { x: 25, y: 0 },

  /* ----- ルール。presets の値を変えると、その規則だけを入り切りできる ----- */
  rules: {
    preset: '2026',
    presets: {
      '2026': {
        twoPointer: true,                  // 40m アークの外からのキックは 2 点
        soloAndGo: true,                   // 反則を受けた側は、ソロですぐ再開できる
        longKickout: true,                 // キックアウトは 40m アークを越えるまで味方が触れない
        keeperPass: true,                  // GK への戻しの制限
        numbers: true,                     // 4v3: 自陣に 4 人、敵陣に 3 人を残す
        countdown: true,                   // 残り時間を表示する
        advance: 50,                       // 再開の妨害で、フリーキックの位置を前進させる距離 (m)。0 なら前進なし
        hooter: 'now'                      // 'now' = 時間切れのホーンで即終了 (ゴールへ飛んでいるボールと、与えられたキックだけは最後まで) / 'dead' = ボールが止まった瞬間に終了
      },
      classic: { twoPointer: false, soloAndGo: false, longKickout: false, keeperPass: false, numbers: false, countdown: false, advance: 0, hooter: 'dead' }
    },
    minBack: { 7: 3, 11: 4, 15: 4 }, minFront: { 7: 2, 11: 3, 15: 3 },   // 残す人数 (GK を含む自陣 / 敵陣)。7 人制は全員が固定されるので 1 人ずつ減らす
    numbersGrace: 2,                       // 人数違反を見逃す秒数
    markWindow: 2, markLine: 45, markCatch: 20,                         // マークを宣言できる秒数、キックアウトの捕球線 (2026年は 40m アーク)、敵陣での捕球範囲
    freeDistance: 13, freeMin: 13,         // 相手が離れる距離、ゴールラインに近すぎるフリーキックを下げる位置
    protect: { dist: 4, time: 2 },         // ソロ＆ゴーとマークの直後にタックルされない範囲
    tackle: { behind: 0.62, foulBehind: 0.60, foulFront: 0.13, cynicalSpeed: 7.2, black: 0.30, yellow: 0.16, persistent: 3 },
    sinBin: 1 / 6                          // ブラックカードの退場時間。前後半 1 つ分に対する割合 (3 分なら 30 秒)
  },

  /* ----- 試合の進行 (秒) ----- */
  match: {
    halfMinutes: 3, size: 15, difficulty: 'club', tactic: 'balanced',
    throwIn: 1.7, celebration: 2.2, halftime: 3,
    delay: { wide: 1.5, fortyFive: 1.2, sideline: 0.7, foul: 0.55, card: 1.9, mark: 0.15, penalty: 1.2 },   // 笛からボールを置くまでの間
    subs: 5,                               // 1 試合で交代できる人数
    takerLimit: 2.6,                       // キッカーが着くまで待つ上限
    cpuWait: [1.0, 1.5],                   // CPU がセットプレーを始めるまでの間
    autoTake: 12,                          // 操作がないとき、自動で蹴るまでの時間
    overtimeLimit: 30                      // 時間切れのあともボールが止まらないときの打ち切り
  },

  /* ----- CPU の強さ。think = 判断の間隔 (秒)、〜Err = 角度の標準偏差 (度)、mates = 自チームの CPU に使う強さ
     judge = 自分の精度を正しく見積もれる度合い (低いと無理なシュートを打つ)、hands = 競り合いで先に触れる距離の差 (m) ----- */
  ai: {
    penaltyRead: 0.5,                      // ペナルティで、GK が蹴る側を読み当てる割合
    difficulty: {
      beginner:    { think: 0.45, passErr: 6.5, shotErr: 6.4, powerErr: 0.075, press: 1, pressGap: 1.5, tackle: 0.20, win: 0.45, discipline: 0.55, two: 0.10, goal: 0.35, run: 0.35, pace: 0.86, pass: 0.75, solo: 0.10, mark: 0.35, gkReact: 0.34, gkReach: 0.74, gkCatch: 0.35, judge: 0.55, hands: -0.22, mates: 'club' },
      club:        { think: 0.30, passErr: 3.8, shotErr: 4.4, powerErr: 0.050, press: 1, pressGap: 0.9, tackle: 0.36, win: 0.60, discipline: 0.70, two: 0.30, goal: 0.50, run: 0.60, pace: 0.95, pass: 0.90, solo: 0.30, mark: 0.55, gkReact: 0.24, gkReach: 0.88, gkCatch: 0.50, judge: 0.80, hands: 0.00, mates: 'club' },
      county:      { think: 0.18, passErr: 2.3, shotErr: 3.0, powerErr: 0.034, press: 2, pressGap: 0.6, tackle: 0.42, win: 0.72, discipline: 0.84, two: 0.60, goal: 0.62, run: 0.85, pace: 0.985, pass: 1.00, solo: 0.55, mark: 0.75, gkReact: 0.17, gkReach: 0.98, gkCatch: 0.62, judge: 0.95, hands: 0.10, mates: 'club' },
      all_ireland: { think: 0.10, passErr: 1.4, shotErr: 2.0, powerErr: 0.022, press: 2, pressGap: 0.4, tackle: 0.40, win: 0.82, discipline: 0.92, two: 0.85, goal: 0.75, run: 1.00, pace: 1.0, pass: 1.12, solo: 0.90, mark: 0.90, gkReact: 0.11, gkReach: 1.05, gkCatch: 0.74, judge: 1.00, hands: 0.20, mates: 'county' }
    },
    /* line = 全体の押し上げ (m)、press = プレスを始める距離、forward = 前へ急ぐ度合い、width = 横幅 */
    tactic: {
      attacking: { line: 7, press: 30, forward: 1.25, width: 1.08, drop: 0.80 },
      balanced:  { line: 0, press: 22, forward: 1.00, width: 1.00, drop: 1.00 },
      counter:   { line: -7, press: 14, forward: 1.45, width: 0.90, drop: 1.25 }
    }
  },
  /* ----- 個人の評価 (6.0〜10.0)。出来事ごとの増減 ----- */
  rating: {
    start: 6.5, min: 6, max: 10,
    gain: { goal: 1.2, twoPoint: 0.9, point: 0.5, assist: 0.35, wide: -0.15, pass: 0.06, kickPass: 0.12, tackle: 0.25, intercept: 0.18, save: 0.35, turnover: -0.12, foul: -0.2, card: -0.4, zone: 0.012 },
    names: { goal: 'ゴール', twoPoint: '2ポイント', point: 'ポイント', assist: 'アシスト', wide: 'ワイド', pass: 'パス成功', kickPass: 'キックパス成功', tackle: 'ボール奪取', intercept: 'インターセプト', save: 'セーブ', turnover: 'ボールロスト', foul: '反則', card: 'カード' },
    zoneRadius: 9                          // 担当エリアの半径 (m)
  },
  audio: { volume: 0.75, demo: 0.30 }      // demo = タイトル画面の裏で流れる試合の音量の割合
};

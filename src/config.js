// ゲーム全体の定数。単位はメートル・秒・度。
//
// 座標系: X = ピッチの長辺 (ゴールは x = ±length/2)、Z = 短辺、Y = 上。原点はピッチ中央。

export const PITCH = {
  length: 100,
  width: 64,
  lineWidth: 0.12,
  centreCircleRadius: 9,
  thirteenMetreLine: 13,
  // ゴール前の長方形 (width はゴールラインに沿った幅、depth は奥行き)
  smallRectangle: { width: 14, depth: 4.5 },
  largeRectangle: { width: 19, depth: 13 },
  // 選手が出られるピッチ外の余白
  runoff: 8,
};

// 実際の競技規則ではゴール幅 6.5m・クロスバー 2.5m。このゲームは見やすさ優先で広めにしている。
export const GOAL = {
  width: 11,
  crossbarHeight: 2.6,
  uprightHeight: 9,
  postRadius: 0.075,
  netDepthTop: 0.9,
  netDepthBottom: 2.2,
  netCellSize: 0.14,
};

// 得点ルール値。合計点 = ゴール数 x 3 + ポイント。
export const SCORING = {
  goal: 3, // クロスバーの下
  point: 1, // クロスバーの上
  twoPointer: 2, // 40m アークの外から直接クロスバーの上
};

export const PHYSICS = {
  fixedStep: 1 / 120,
  maxFrameTime: 0.1, // タブ復帰時などに一気に進めすぎないための上限
  gravity: 9.81,
};

export const BALL = {
  radius: 0.11, // 外周 約69cm
  airDrag: 0.009, // 減速度 = airDrag * 速さ^2
  restitution: 0.58, // 芝での反発係数
  bounceFriction: 0.82, // 着地1回ごとに残る水平速度の割合
  restSpeed: 0.7, // これ未満の跳ね返りは転がりに移行
  rollDeceleration: 2.4,
  kick: { speed: 21, elevationDeg: 42, inheritVelocity: 0.35, backspin: 14 },
};

export const PLAYER = {
  maxSpeed: 7.5,
  acceleration: 26,
  turnRate: 12,
  kickReach: 1.8, // ボールまでの水平距離
  kickMaxBallHeight: 1.4,
};

export const TEAMS = {
  blue: {
    name: 'Blue',
    colors: { jersey: 0x1450b8, trim: 0xf2f2f2, shorts: 0xf0f0ec, skin: 0xc98f6b, hair: 0x2a1b12 },
    // url を glb のパスにするとモデルを使う。null なら代替の人型。
    model: { url: null, scale: 1, yawOffsetDeg: 0 },
  },
  red: {
    name: 'Red',
    colors: { jersey: 0xb81a1f, trim: 0xf2f2f2, shorts: 0xf0f0ec, skin: 0xd9a582, hair: 0x5a3214 },
    model: { url: null, scale: 1, yawOffsetDeg: 0 },
  },
};

export const KICKOFF = {
  ball: { x: 0, z: 0 },
  blue: { x: -0.7, z: 1, headingDeg: 90 },
  red: { x: 7, z: -3.5, headingDeg: -90 },
};

// CC0 の芝テクスチャ (Poly Haven)。読めない場合は手続き生成の芝に切り替わる。
export const GRASS = {
  colorUrl: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/leafy_grass/leafy_grass_diff_1k.jpg',
  normalUrl: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/leafy_grass/leafy_grass_nor_gl_1k.jpg',
  timeoutMs: 8000,
  tileSize: 2.6,
  color: 0x4f7f2b,
  stripeWidth: 6.25,
};

// 方位角は +X から +Z へ向かう角度。
export const SUN = {
  azimuthDeg: -40,
  elevationDeg: 10,
  color: 0xffb877,
  intensity: 7,
};

export const LIGHTING = {
  exposure: 0.8,
  skyColor: 0xb2b8cf,
  groundColor: 0x57603a,
  hemisphereIntensity: 1.5,
  environmentIntensity: 0.6,
  shadowMapSize: { width: 4096, height: 2048 },
};

export const CAMERA = {
  fov: 50,
  offset: { x: -11.5, y: 5.6, z: 4.4 }, // 追従対象から見たカメラ位置
  lookOffset: { x: 9, y: 1.4, z: -3 }, // 追従対象から見た注視点
  followRate: 5,
};

// KeyboardEvent.code での割り当て
export const KEY_BINDINGS = {
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  kick: ['Space'],
  resetBall: ['KeyR'],
};

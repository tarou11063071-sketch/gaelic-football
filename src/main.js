import * as THREE from 'three';
import { BALL, KICKOFF, LIGHTING, PHYSICS, PITCH, TEAMS } from './config.js';
import { Input } from './game/input.js';
import { ScoreBoard } from './game/score.js';
import { Ball } from './scene/ball.js';
import { FollowCamera } from './scene/camera.js';
import { createEnvironment } from './scene/environment.js';
import { createPitch } from './scene/pitch.js';
import { Player } from './scene/player.js';

const loading = {
  element: document.getElementById('loading'),
  title: document.getElementById('loading-title'),
  detail: document.getElementById('loading-detail'),
  start() {
    this.element.classList.add('is-running');
  },
  show(message) {
    this.detail.textContent = message;
  },
  finish() {
    this.element.classList.add('is-done');
  },
  fail(error) {
    this.title.textContent = '読み込みに失敗しました';
    this.detail.textContent = error.message;
  },
};

const MOVE_BOUNDS = {
  x: PITCH.length / 2 + PITCH.runoff,
  z: PITCH.width / 2 + PITCH.runoff,
};

class Game {
  constructor(canvas) {
    this.renderer = createRenderer(canvas);
    this.scene = new THREE.Scene();
    this.followCamera = new FollowCamera(window.innerWidth / window.innerHeight);
    this.input = new Input();
    this.score = new ScoreBoard(Object.keys(TEAMS)); // 得点判定は次の段階で接続する
    this.ball = new Ball();
    this.players = Object.keys(TEAMS).map((id) => new Player({ id, team: TEAMS[id], ...KICKOFF[id] }));
    this.controlled = this.players.find((player) => player.id === 'blue');
    this.lastTime = null;
    this.accumulator = 0;
  }

  async load() {
    loading.show('ピッチと選手を準備しています');
    createEnvironment(this.scene, this.renderer);
    const [pitch] = await Promise.all([
      createPitch({ maxAnisotropy: this.renderer.capabilities.getMaxAnisotropy() }),
      ...this.players.map((player) => player.load()),
    ]);
    this.scene.add(pitch, this.ball.mesh, ...this.players.map((player) => player.root));
    this.ball.placeAt(KICKOFF.ball.x, KICKOFF.ball.z);
    this.followCamera.snapTo(this.controlled.position);

    window.addEventListener('resize', () => this.resize());
    this.resize();
    await this.renderer.compileAsync(this.scene, this.followCamera.camera);
  }

  start() {
    this.renderer.setAnimationLoop((time) => this.frame(time / 1000));
  }

  frame(time) {
    const frameTime = Math.min(time - (this.lastTime ?? time), PHYSICS.maxFrameTime);
    this.lastTime = time;

    // 物理は固定刻みで進め、描画は前後のステップを補間する (画面の更新頻度で挙動が変わらない)
    this.accumulator += frameTime;
    while (this.accumulator >= PHYSICS.fixedStep) {
      this.step(PHYSICS.fixedStep);
      this.accumulator -= PHYSICS.fixedStep;
    }
    this.render(this.accumulator / PHYSICS.fixedStep, frameTime);
  }

  // ゲームロジック1ステップ。得点判定・4歩ルール・CPU AI・通信同期はここに足していく。
  step(dt) {
    this.applyInput();
    for (const player of this.players) player.update(dt, MOVE_BOUNDS);
    this.ball.update(dt);
  }

  applyInput() {
    const { forward, right } = this.followCamera;
    const move = this.input.getMove();
    this.controlled.setMoveIntent(
      forward.x * move.forward + right.x * move.right,
      forward.z * move.forward + right.z * move.right,
    );
    if (this.input.consumePress('kick')) this.kick(this.controlled);
    if (this.input.consumePress('resetBall')) this.returnBallTo(this.controlled);
  }

  kick(player) {
    if (!player.canKick(this.ball)) return;
    player.playKick();
    this.ball.kick(player.getForward(), player.velocity);
  }

  returnBallTo(player) {
    const spot = player.position.clone().addScaledVector(player.getForward(), BALL.radius * 6);
    this.ball.placeAt(spot.x, spot.z);
  }

  render(alpha, frameTime) {
    for (const player of this.players) player.render(alpha, frameTime);
    this.ball.render(alpha);
    this.followCamera.update(this.controlled.root.position, frameTime);
    this.renderer.render(this.scene, this.followCamera.camera);
  }

  resize() {
    const { innerWidth, innerHeight } = window;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.followCamera.resize(innerWidth / innerHeight);
  }
}

function createRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = LIGHTING.exposure;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  return renderer;
}

async function boot() {
  loading.start();
  try {
    const game = new Game(document.getElementById('game-canvas'));
    await game.load();
    game.start();
    loading.finish();
    // ?debug を付けて開くと、開発者コンソールから window.game で状態を見られる
    if (new URLSearchParams(window.location.search).has('debug')) window.game = game;
  } catch (error) {
    console.error(error);
    loading.fail(error);
  }
}

boot();

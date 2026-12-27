import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { PLAYER } from '../config.js';
import { Humanoid } from './humanoid.js';

const loader = new GLTFLoader();
const gltfCache = new Map(); // 同じモデルを何人でも使い回す

function loadGltf(url) {
  if (!gltfCache.has(url)) gltfCache.set(url, loader.loadAsync(url));
  return gltfCache.get(url);
}

// glb モデルの見た目。Humanoid と同じインターフェース (root / update / playKick) を持つ。
class GltfVisual {
  constructor(gltf, { scale = 1, yawOffsetDeg = 0 }) {
    const model = cloneSkinned(gltf.scene);
    model.scale.setScalar(scale);
    model.rotation.y = THREE.MathUtils.degToRad(yawOffsetDeg);
    model.traverse((node) => {
      if (!node.isMesh) return;
      node.castShadow = true;
      node.receiveShadow = true;
    });
    this.root = new THREE.Group();
    this.root.add(model);

    this.mixer = new THREE.AnimationMixer(model);
    this.idle = this.#startClip(gltf.animations, 'idle');
    this.run = this.#startClip(gltf.animations, 'run');
    this.update(0, 0);
  }

  #startClip(clips, name) {
    const clip = clips.find((candidate) => candidate.name.toLowerCase() === name);
    return clip ? this.mixer.clipAction(clip).play() : null;
  }

  update(dt, speed) {
    const runWeight = Math.min(speed / (PLAYER.maxSpeed * 0.5), 1);
    this.idle?.setEffectiveWeight(1 - runWeight);
    this.run?.setEffectiveWeight(runWeight).setEffectiveTimeScale(Math.max(0.5, speed / PLAYER.maxSpeed));
    this.mixer.update(dt);
  }

  playKick() {}
}

// 選手1人。移動の「意図」だけを受け取るので、操作元はキー入力・AI・通信のどれでもよい。
export class Player {
  constructor({ id, team, x, z, headingDeg }) {
    this.id = id;
    this.team = team;
    this.position = new THREE.Vector3(x, 0, z);
    this.velocity = new THREE.Vector3();
    this.heading = THREE.MathUtils.degToRad(headingDeg); // 0 = +Z 向き、90度 = +X 向き
    this.moveIntent = new THREE.Vector3();
    this.previousPosition = this.position.clone();
    this.previousHeading = this.heading;

    this.root = new THREE.Group();
    this.visual = null;
  }

  async load() {
    const { model, colors } = this.team;
    if (model.url) {
      try {
        this.#setVisual(new GltfVisual(await loadGltf(model.url), model));
        return;
      } catch (error) {
        console.warn(`選手モデルを読み込めないため代替の人型を使います: ${model.url}`, error);
      }
    }
    this.#setVisual(new Humanoid(colors));
  }

  #setVisual(visual) {
    this.visual = visual;
    this.root.add(visual.root);
    this.render(1, 0);
  }

  // ワールド座標での進みたい向き。長さ 0..1 が速さの割合。
  setMoveIntent(x, z) {
    this.moveIntent.set(x, 0, z).clampLength(0, 1);
  }

  getForward(target = new THREE.Vector3()) {
    return target.set(Math.sin(this.heading), 0, Math.cos(this.heading));
  }

  canKick(ball) {
    const distance = Math.hypot(ball.position.x - this.position.x, ball.position.z - this.position.z);
    return distance <= PLAYER.kickReach && ball.position.y <= PLAYER.kickMaxBallHeight;
  }

  playKick() {
    this.visual?.playKick();
  }

  // bounds: { x, z } 原点からの移動可能範囲
  update(dt, bounds) {
    this.previousPosition.copy(this.position);
    this.previousHeading = this.heading;

    const change = this.moveIntent.clone().multiplyScalar(PLAYER.maxSpeed).sub(this.velocity);
    this.velocity.add(change.clampLength(0, PLAYER.acceleration * dt));
    this.position.addScaledVector(this.velocity, dt);

    for (const key of ['x', 'z']) {
      if (Math.abs(this.position[key]) <= bounds[key]) continue;
      this.position[key] = Math.sign(this.position[key]) * bounds[key];
      this.velocity[key] = 0;
    }

    if (this.moveIntent.lengthSq() > 0) {
      const wanted = Math.atan2(this.moveIntent.x, this.moveIntent.z);
      this.heading += shortestAngle(this.heading, wanted) * (1 - Math.exp(-PLAYER.turnRate * dt));
    }
  }

  render(alpha, frameTime) {
    this.root.position.lerpVectors(this.previousPosition, this.position, alpha);
    this.root.rotation.y = THREE.MathUtils.lerp(this.previousHeading, this.heading, alpha);
    this.visual?.update(frameTime, this.velocity.length());
  }
}

function shortestAngle(from, to) {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

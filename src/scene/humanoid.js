import * as THREE from 'three';
import { PLAYER } from '../config.js';

const KICK_DURATION = 0.45;
const SMOOTHING = 14;

// glb が無いときの代替の人型 (身長 約1.8m、正面 +Z)。関節の回転だけで走り・待機・キックを表現する。
export class Humanoid {
  constructor(colors) {
    this.root = new THREE.Group();
    this.phase = 0;
    this.time = Math.random() * 10; // 全員の呼吸がそろわないようにずらす
    this.runBlend = 0;
    this.kickTime = Infinity;

    const fabric = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.85 });
    this.materials = {
      jersey: fabric(colors.jersey),
      trim: fabric(colors.trim),
      shorts: fabric(colors.shorts),
      skin: new THREE.MeshStandardMaterial({ color: colors.skin, roughness: 0.6 }),
      hair: fabric(colors.hair),
      boots: new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.4 }),
    };

    this.#buildBody();
    this.legs = [this.#buildLeg(-1), this.#buildLeg(1)];
    this.arms = [this.#buildArm(-1), this.#buildArm(1)];
  }

  #add(parent, geometry, material, position, scale) {
    const mesh = new THREE.Mesh(geometry, this.materials[material]);
    mesh.position.set(...position);
    if (scale) mesh.scale.set(...scale);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  #joint(parent, x, y, z) {
    const joint = new THREE.Group();
    joint.position.set(x, y, z);
    parent.add(joint);
    return joint;
  }

  #buildBody() {
    this.hips = this.#joint(this.root, 0, 0.94, 0);
    this.#add(this.hips, new THREE.CapsuleGeometry(0.145, 0.06, 8, 20), 'shorts', [0, 0, 0], [1.15, 1, 0.85]);

    this.torso = this.#joint(this.hips, 0, 0.06, 0);
    this.#add(this.torso, new THREE.CapsuleGeometry(0.155, 0.27, 10, 24), 'jersey', [0, 0.24, 0], [1.15, 1, 0.74]);
    const shoulders = this.#add(this.torso, new THREE.CapsuleGeometry(0.075, 0.27, 8, 16), 'jersey', [0, 0.45, 0]);
    shoulders.rotation.z = Math.PI / 2;
    const collar = this.#add(this.torso, new THREE.TorusGeometry(0.066, 0.014, 8, 20), 'trim', [0, 0.53, 0.004]);
    collar.rotation.x = Math.PI / 2;

    this.#add(this.torso, new THREE.CylinderGeometry(0.05, 0.058, 0.12, 14), 'skin', [0, 0.56, 0]);
    this.head = this.#joint(this.torso, 0, 0.62, 0.01);
    this.#add(this.head, new THREE.SphereGeometry(0.1, 24, 18), 'skin', [0, 0.1, 0], [0.86, 1.18, 0.98]);
    this.#add(this.head, new THREE.SphereGeometry(0.104, 24, 14, 0, Math.PI * 2, 0, 1.45), 'hair', [0, 0.112, -0.012], [0.9, 1.18, 1]);
    this.#add(this.head, new THREE.ConeGeometry(0.014, 0.036, 8), 'skin', [0, 0.085, 0.1]);
  }

  #buildLeg(side) {
    const hip = this.#joint(this.hips, side * 0.095, -0.02, 0);
    this.#add(hip, new THREE.CylinderGeometry(0.098, 0.108, 0.26, 16), 'shorts', [0, -0.13, 0]);
    this.#add(hip, new THREE.CapsuleGeometry(0.066, 0.28, 6, 14), 'skin', [0, -0.25, 0]);

    const knee = this.#joint(hip, 0, -0.43, 0);
    this.#add(knee, new THREE.CapsuleGeometry(0.05, 0.28, 6, 14), 'skin', [0, -0.17, 0]);
    this.#add(knee, new THREE.CapsuleGeometry(0.055, 0.2, 6, 14), 'jersey', [0, -0.23, -0.004]);
    const cuff = this.#add(knee, new THREE.TorusGeometry(0.053, 0.009, 8, 18), 'trim', [0, -0.1, -0.004]);
    cuff.rotation.x = Math.PI / 2;

    const ankle = this.#joint(knee, 0, -0.42, 0);
    const boot = this.#add(ankle, new THREE.CapsuleGeometry(0.046, 0.15, 6, 12), 'boots', [0, -0.022, 0.05], [1, 1, 0.95]);
    boot.rotation.x = Math.PI / 2;
    return { hip, knee, ankle, side };
  }

  #buildArm(side) {
    const shoulder = this.#joint(this.torso, side * 0.205, 0.45, 0);
    this.#add(shoulder, new THREE.CapsuleGeometry(0.06, 0.12, 6, 14), 'jersey', [0, -0.07, 0]);
    this.#add(shoulder, new THREE.CapsuleGeometry(0.042, 0.2, 6, 12), 'skin', [0, -0.16, 0]);

    const elbow = this.#joint(shoulder, 0, -0.29, 0);
    this.#add(elbow, new THREE.CapsuleGeometry(0.036, 0.19, 6, 12), 'skin', [0, -0.12, 0]);
    this.#add(elbow, new THREE.SphereGeometry(0.044, 12, 10), 'skin', [0, -0.28, 0], [0.75, 1.2, 1]);
    return { shoulder, elbow, side };
  }

  playKick() {
    this.kickTime = 0;
  }

  // 回転 x は、手足では負が前・正が後ろ、胴体では正が前傾。
  update(dt, speed) {
    this.time += dt;
    const run = Math.min(speed / PLAYER.maxSpeed, 1);
    this.runBlend += (run - this.runBlend) * (1 - Math.exp(-SMOOTHING * dt));
    this.phase += dt * speed * 1.75;
    const blend = this.runBlend;
    const breath = Math.sin(this.time * 1.8) * (1 - blend);

    this.hips.position.y = 0.94 - 0.035 * blend + Math.abs(Math.cos(this.phase)) * 0.055 * blend;
    this.hips.rotation.y = Math.sin(this.phase) * 0.12 * blend;
    this.torso.rotation.set(0.05 + 0.2 * blend + breath * 0.012, -Math.sin(this.phase) * 0.24 * blend, 0);
    this.head.rotation.x = -0.16 * blend;

    for (const { hip, knee, ankle, side } of this.legs) {
      const swing = Math.sin(this.phase) * side;
      const recovery = Math.max(0, Math.cos(this.phase) * side); // 脚が後ろから前へ戻る間だけ膝をたたむ
      hip.rotation.x = -(swing * 0.85 + 0.18) * blend - 0.03;
      hip.rotation.z = side * 0.05 * (1 - blend);
      knee.rotation.x = (0.25 + recovery * 1.45) * blend + 0.06;
      ankle.rotation.x = -0.03 + Math.max(0, -swing) * 0.5 * blend;
    }
    for (const { shoulder, elbow, side } of this.arms) {
      shoulder.rotation.x = Math.sin(this.phase) * side * 0.85 * blend + breath * 0.02;
      shoulder.rotation.z = side * (0.13 + 0.06 * blend);
      elbow.rotation.x = -0.2 - 1.35 * blend;
    }

    this.#applyKick(dt);
  }

  #applyKick(dt) {
    if (this.kickTime >= KICK_DURATION) return;
    this.kickTime += dt;
    const t = Math.min(this.kickTime / KICK_DURATION, 1);
    const weight = Math.sin(Math.PI * Math.min(t * 1.6 + 0.2, 1)); // 踏み込みを短く、戻りを滑らかに
    const [, { hip, knee, ankle }] = this.legs;
    const swing = THREE.MathUtils.lerp(0.5, -1.5, THREE.MathUtils.smoothstep(t, 0, 0.45));
    hip.rotation.x = THREE.MathUtils.lerp(hip.rotation.x, swing, weight);
    knee.rotation.x = THREE.MathUtils.lerp(knee.rotation.x, t < 0.2 ? 0.9 : 0.1, weight);
    ankle.rotation.x = THREE.MathUtils.lerp(ankle.rotation.x, 0.5, weight);
    this.torso.rotation.x = THREE.MathUtils.lerp(this.torso.rotation.x, -0.12, weight);
  }
}

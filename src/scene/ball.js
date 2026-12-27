import * as THREE from 'three';
import { BALL, PHYSICS } from '../config.js';
import { createBallTexture } from './textures.js';

const UP = new THREE.Vector3(0, 1, 0);
const axis = new THREE.Vector3();
const deltaRotation = new THREE.Quaternion();

export class Ball {
  constructor() {
    this.position = new THREE.Vector3(0, BALL.radius, 0);
    this.velocity = new THREE.Vector3();
    this.angularVelocity = new THREE.Vector3();
    this.grounded = true;
    this.previousPosition = this.position.clone();

    this.mesh = new THREE.Mesh(
      new THREE.SphereGeometry(BALL.radius, 32, 24),
      new THREE.MeshStandardMaterial({ map: createBallTexture(), roughness: 0.45 }),
    );
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
  }

  placeAt(x, z) {
    this.position.set(x, BALL.radius, z);
    this.previousPosition.copy(this.position);
    this.velocity.set(0, 0, 0);
    this.angularVelocity.set(0, 0, 0);
    this.grounded = true;
  }

  // direction: 水平の単位ベクトル。kickerVelocity: 助走の速度。
  kick(direction, kickerVelocity, { speed, elevationDeg, inheritVelocity, backspin } = BALL.kick) {
    const elevation = THREE.MathUtils.degToRad(elevationDeg);
    this.velocity
      .copy(direction)
      .multiplyScalar(speed * Math.cos(elevation))
      .addScaledVector(kickerVelocity, inheritVelocity);
    this.velocity.y = speed * Math.sin(elevation);
    this.angularVelocity.crossVectors(UP, direction).multiplyScalar(-backspin);
    this.grounded = false;
  }

  update(dt) {
    this.previousPosition.copy(this.position);
    if (this.grounded) this.#roll(dt);
    else this.#fly(dt);
    this.#spin(dt);
  }

  #fly(dt) {
    const { velocity, position } = this;
    velocity.multiplyScalar(Math.max(0, 1 - BALL.airDrag * velocity.length() * dt));
    velocity.y -= PHYSICS.gravity * dt;
    position.addScaledVector(velocity, dt);

    if (position.y > BALL.radius || velocity.y > 0) return;
    position.y = BALL.radius;
    velocity.x *= BALL.bounceFriction;
    velocity.z *= BALL.bounceFriction;
    velocity.y *= -BALL.restitution;
    if (velocity.y < BALL.restSpeed) {
      velocity.y = 0;
      this.grounded = true;
    }
    this.#matchRollingSpin();
  }

  #roll(dt) {
    const speed = this.velocity.length();
    if (speed === 0) return;
    const nextSpeed = Math.max(0, speed - BALL.rollDeceleration * dt);
    this.velocity.multiplyScalar(nextSpeed / speed);
    this.position.addScaledVector(this.velocity, dt);
    this.#matchRollingSpin();
  }

  #matchRollingSpin() {
    this.angularVelocity.crossVectors(UP, this.velocity).divideScalar(BALL.radius);
  }

  #spin(dt) {
    const rate = this.angularVelocity.length();
    if (rate === 0) return;
    axis.copy(this.angularVelocity).divideScalar(rate);
    this.mesh.quaternion.premultiply(deltaRotation.setFromAxisAngle(axis, rate * dt)).normalize();
  }

  // alpha: 直前の物理ステップから次のステップまでの進み具合 (0..1)
  render(alpha) {
    this.mesh.position.lerpVectors(this.previousPosition, this.position, alpha);
  }
}

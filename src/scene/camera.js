import * as THREE from 'three';
import { CAMERA } from '../config.js';

const offset = new THREE.Vector3().copy(CAMERA.offset);
const lookOffset = new THREE.Vector3().copy(CAMERA.lookOffset);

// 対象を斜め上から追うカメラ。向きは固定なので、夕日は常に画面内に残る。
export class FollowCamera {
  constructor(aspect) {
    this.camera = new THREE.PerspectiveCamera(CAMERA.fov, aspect, 0.1, 2000);
    this.focus = new THREE.Vector3();
    // 画面の「奥」「右」を地面に投影した向き。キー入力の変換に使う。
    this.forward = lookOffset.clone().sub(offset).setY(0).normalize();
    this.right = new THREE.Vector3().crossVectors(this.forward, this.camera.up);
    this.snapTo(this.focus);
  }

  snapTo(target) {
    this.focus.copy(target);
    this.camera.position.copy(this.focus).add(offset);
    this.camera.lookAt(this.focus.clone().add(lookOffset));
  }

  update(target, dt) {
    this.focus.lerp(target, 1 - Math.exp(-CAMERA.followRate * dt));
    this.camera.position.copy(this.focus).add(offset);
  }

  resize(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GOAL, GRASS, PITCH } from '../config.js';
import { NET_CELLS_PER_TILE, createGrassTextures, createNetTexture, createPaintTexture, loadTexture } from './textures.js';

const GROUND_SIZE = 900;

export async function createPitch({ maxAnisotropy }) {
  const pitch = new THREE.Group();
  pitch.name = 'pitch';
  pitch.add(createGround(await loadGrass(maxAnisotropy)), createLines(maxAnisotropy));

  const goalParts = createGoalParts(maxAnisotropy);
  for (const side of [-1, 1]) {
    const goal = createGoal(goalParts);
    goal.position.x = (side * PITCH.length) / 2;
    goal.rotation.y = side > 0 ? 0 : Math.PI; // ネットを常にピッチの外側へ向ける
    pitch.add(goal);
  }
  return pitch;
}

// ---- 芝 ----

async function loadGrass(maxAnisotropy) {
  let grass;
  try {
    const [color, normal] = await Promise.all([
      loadTexture(GRASS.colorUrl, GRASS.timeoutMs),
      loadTexture(GRASS.normalUrl, GRASS.timeoutMs),
    ]);
    color.colorSpace = THREE.SRGBColorSpace;
    grass = { color, normal };
  } catch (error) {
    console.warn('芝テクスチャを読み込めないため手続き生成の芝を使います', error);
    grass = createGrassTextures();
  }
  for (const texture of Object.values(grass)) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.setScalar(GROUND_SIZE / GRASS.tileSize);
    texture.anisotropy = maxAnisotropy;
  }
  return grass;
}

function createGround({ color, normal }) {
  const material = new THREE.MeshStandardMaterial({
    map: color,
    normalMap: normal,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 0.95,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uGrassColor: { value: new THREE.Color(GRASS.color) },
      uHalfSize: { value: new THREE.Vector2(PITCH.length / 2, PITCH.width / 2) },
      uStripeWidth: { value: GRASS.stripeWidth },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = (modelMatrix * vec4(position, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_pars_fragment>', `#include <map_pars_fragment>\n${GRASS_FUNCTIONS}`)
      .replace('#include <map_fragment>', 'diffuseColor.rgb *= turfColor(vMapUv, vGround);');
  };

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE), material);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  return ground;
}

// テクスチャは「平均色に対する濃淡」として使い、色味は GRASS.color でそろえる。
// 外部テクスチャでも手続き生成でも同じ見た目の明るさになる。
const GRASS_FUNCTIONS = /* glsl */ `
  varying vec2 vGround;
  uniform vec3 uGrassColor;
  uniform vec2 uHalfSize;
  uniform float uStripeWidth;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float valueNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
               mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
  }

  vec3 turfColor(vec2 uv, vec2 ground) {
    // 角度と縮尺の違う2回目のサンプルを混ぜ、タイルの繰り返しを目立たなくする
    vec3 near = texture2D(map, uv).rgb;
    vec3 far = texture2D(map, mat2(0.8, -0.6, 0.6, 0.8) * uv * 0.31).rgb;
    vec3 average = max(textureLod(map, vec2(0.5), 20.0).rgb, 0.01);
    vec3 detail = mix(near, far, 0.35) / average;
    detail = mix(vec3(dot(detail, vec3(0.3, 0.6, 0.1))), detail, 0.45);

    float broad = valueNoise(ground * 0.07) * 0.6 + valueNoise(ground * 0.33 + 9.0) * 0.4;
    vec3 color = uGrassColor * mix(0.8, 1.16, broad);

    // 芝刈りの縞 (ピッチの中だけ)
    vec2 outside = abs(ground) - uHalfSize;
    float inside = 1.0 - smoothstep(1.5, 2.5, max(outside.x, outside.y));
    float phase = ground.x / uStripeWidth;
    float blur = max(fwidth(phase), 0.01);
    float wave = abs(fract(phase * 0.5) - 0.5) * 2.0;
    float stripe = smoothstep(0.5 - blur, 0.5 + blur, wave);
    color *= mix(0.78, mix(0.88, 1.14, stripe), inside);

    // ゴール前と中央の擦り切れ
    vec2 goalMouth = (vec2(abs(ground.x), ground.y) - vec2(uHalfSize.x - 1.5, 0.0)) / vec2(4.0, 5.5);
    float wear = exp(-dot(goalMouth, goalMouth)) + 0.35 * exp(-dot(ground, ground) / 14.0);
    wear *= smoothstep(0.3, 0.75, valueNoise(ground * 1.7) * 0.6 + valueNoise(ground * 5.0) * 0.4);
    color = mix(color, vec3(0.20, 0.145, 0.075), clamp(wear, 0.0, 1.0) * 0.6);

    return color * detail;
  }
`;

// ---- 白線 ----

function createLines(maxAnisotropy) {
  const { length, width, lineWidth, centreCircleRadius, thirteenMetreLine } = PITCH;
  const halfLength = length / 2;
  const halfWidth = width / 2;
  const parts = [];

  const strip = (x, z, sizeX, sizeZ) => {
    parts.push(new THREE.PlaneGeometry(sizeX, sizeZ).rotateX(-Math.PI / 2).translate(x, 0, z));
  };
  const alongX = (z, x1, x2) => strip((x1 + x2) / 2, z, Math.abs(x2 - x1) + lineWidth, lineWidth);
  const alongZ = (x, z1, z2) => strip(x, (z1 + z2) / 2, lineWidth, Math.abs(z2 - z1) + lineWidth);

  for (const side of [-1, 1]) {
    alongX(side * halfWidth, -halfLength, halfLength);
    alongZ(side * halfLength, -halfWidth, halfWidth);
    alongZ(side * (halfLength - thirteenMetreLine), -halfWidth, halfWidth);
    for (const box of [PITCH.smallRectangle, PITCH.largeRectangle]) {
      const front = side * (halfLength - box.depth);
      alongZ(front, -box.width / 2, box.width / 2);
      alongX(-box.width / 2, front, side * halfLength);
      alongX(box.width / 2, front, side * halfLength);
    }
  }
  alongZ(0, -halfWidth, halfWidth);
  parts.push(
    new THREE.RingGeometry(centreCircleRadius - lineWidth / 2, centreCircleRadius + lineWidth / 2, 128).rotateX(-Math.PI / 2),
  );

  const geometry = mergeGeometries(parts);
  const { position, uv } = geometry.attributes;
  for (let i = 0; i < position.count; i += 1) uv.setXY(i, position.getX(i) / 1.5, position.getZ(i) / 1.5);

  const paint = createPaintTexture();
  paint.anisotropy = maxAnisotropy;
  const lines = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({
      color: 0xf4f3ea,
      alphaMap: paint,
      transparent: true,
      roughness: 0.9,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  lines.position.y = 0.01;
  lines.receiveShadow = true;
  return lines;
}

// ---- ゴールポスト ----

function createGoalParts(maxAnisotropy) {
  const netTexture = createNetTexture();
  netTexture.anisotropy = maxAnisotropy;
  return {
    metal: new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.4, roughness: 0.3, envMapIntensity: 2.2 }),
    net: new THREE.MeshStandardMaterial({
      map: netTexture,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
      roughness: 0.9,
    }),
  };
}

// ゴールラインの中心が原点、ネットは +X 側
function createGoal({ metal, net }) {
  const { width, crossbarHeight, uprightHeight, postRadius, netDepthTop, netDepthBottom } = GOAL;
  const half = width / 2;
  const goal = new THREE.Group();

  const pole = (from, to, radius) => {
    const start = new THREE.Vector3(...from);
    const direction = new THREE.Vector3(...to).sub(start);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, direction.length(), 20), metal);
    mesh.position.copy(start).addScaledVector(direction, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    goal.add(mesh);
  };

  pole([0, crossbarHeight, -half], [0, crossbarHeight, half], postRadius * 0.9);
  for (const z of [-half, half]) {
    pole([0, 0, z], [0, uprightHeight, z], postRadius);
    pole([0, crossbarHeight, z], [netDepthTop, crossbarHeight, z], postRadius * 0.4);
    pole([netDepthTop, crossbarHeight, z], [netDepthBottom, 0, z], postRadius * 0.4);
  }
  pole([netDepthTop, crossbarHeight, -half], [netDepthTop, crossbarHeight, half], postRadius * 0.4);
  pole([netDepthBottom, 0.03, -half], [netDepthBottom, 0.03, half], postRadius * 0.4);

  goal.add(new THREE.Mesh(createNetGeometry(), net));
  return goal;
}

function createNetGeometry() {
  const { width, crossbarHeight: top, netDepthTop, netDepthBottom, netCellSize } = GOAL;
  const half = width / 2;
  const tile = netCellSize * NET_CELLS_PER_TILE;
  const slope = Math.hypot(top, netDepthBottom - netDepthTop);

  // 各面を [x, y, z, u, v] の4頂点で定義する (u, v はメートル)
  const quads = [
    // 天井
    [[0, top, -half, 0, 0], [0, top, half, width, 0], [netDepthTop, top, half, width, netDepthTop], [netDepthTop, top, -half, 0, netDepthTop]],
    // 背面
    [[netDepthTop, top, -half, 0, 0], [netDepthTop, top, half, width, 0], [netDepthBottom, 0, half, width, slope], [netDepthBottom, 0, -half, 0, slope]],
    // 側面
    ...[-half, half].map((z) => [[0, top, z, 0, top], [0, 0, z, 0, 0], [netDepthBottom, 0, z, netDepthBottom, 0], [netDepthTop, top, z, netDepthTop, top]]),
  ];

  const positions = [];
  const uvs = [];
  for (const quad of quads) {
    for (const corner of [0, 1, 2, 0, 2, 3]) {
      const [x, y, z, u, v] = quad[corner];
      positions.push(x, y, z);
      uvs.push(u / tile, v / tile);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  return geometry;
}

import * as THREE from 'three';
import { LIGHTING, PITCH, SUN } from '../config.js';

const HAZE_COLOR = 0xd9a07c;

// 夕方の空・遠景・照明。
export function createEnvironment(scene, renderer) {
  const sunDirection = getSunDirection();
  const sky = createSky(sunDirection);

  scene.environment = bakeEnvironmentMap(sky, renderer);
  scene.environmentIntensity = LIGHTING.environmentIntensity;
  scene.fog = new THREE.Fog(HAZE_COLOR, 90, 520);
  scene.add(
    sky,
    createSkyline({ radius: 400, height: 24, detail: 14, color: 0x6e6a78, seed: 3 }),
    createSkyline({ radius: 210, height: 7, detail: 90, color: 0x3a3d30, seed: 11 }),
    createSunLight(sunDirection),
    new THREE.HemisphereLight(LIGHTING.skyColor, LIGHTING.groundColor, LIGHTING.hemisphereIntensity),
  );
}

function getSunDirection() {
  const azimuth = THREE.MathUtils.degToRad(SUN.azimuthDeg);
  const elevation = THREE.MathUtils.degToRad(SUN.elevationDeg);
  return new THREE.Vector3(
    Math.cos(elevation) * Math.cos(azimuth),
    Math.sin(elevation),
    Math.cos(elevation) * Math.sin(azimuth),
  );
}

function createSunLight(direction) {
  const light = new THREE.DirectionalLight(SUN.color, SUN.intensity);
  light.position.copy(direction).multiplyScalar(150);
  light.castShadow = true;
  light.shadow.mapSize.set(LIGHTING.shadowMapSize.width, LIGHTING.shadowMapSize.height);
  light.shadow.bias = -0.0004;
  light.shadow.normalBias = 0.03;

  // ピッチ全体を1枚の影で覆う。太陽が低いので、影カメラから見たピッチは縦に薄い。
  const reach = Math.hypot(PITCH.length, PITCH.width) / 2 + PITCH.runoff;
  const { camera } = light.shadow;
  camera.left = -reach;
  camera.right = reach;
  camera.top = reach * Math.abs(direction.y) + 10;
  camera.bottom = -reach * Math.abs(direction.y) - 2;
  camera.near = 1;
  camera.far = 150 + reach * 1.2;
  return light;
}

// ---- 空 ----

function createSky(sunDirection) {
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(900, 48, 32),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uSunDirection: { value: sunDirection },
        uDiscIntensity: { value: 1 },
        uHaze: { value: new THREE.Color(HAZE_COLOR) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDirection;
        void main() {
          vDirection = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: SKY_FRAGMENT,
    }),
  );
  sky.name = 'sky';
  return sky;
}

const SKY_FRAGMENT = /* glsl */ `
  varying vec3 vDirection;
  uniform vec3 uSunDirection;
  uniform vec3 uHaze;
  uniform float uDiscIntensity;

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
  float fbm(vec2 p) {
    float sum = 0.0;
    float weight = 0.5;
    for (int i = 0; i < 5; i++) {
      sum += valueNoise(p) * weight;
      p = mat2(1.6, 1.2, -1.2, 1.6) * p;
      weight *= 0.5;
    }
    return sum;
  }

  void main() {
    vec3 direction = normalize(vDirection);
    float height = max(direction.y, 0.0);
    float towardSun = max(dot(direction, uSunDirection), 0.0);

    vec3 color = mix(uHaze, vec3(0.42, 0.45, 0.58), smoothstep(0.0, 0.22, height));
    color = mix(color, vec3(0.13, 0.22, 0.44), smoothstep(0.15, 0.8, height));
    color += vec3(1.0, 0.46, 0.16) * pow(towardSun, 7.0) * 0.55 * (1.0 - smoothstep(0.0, 0.5, height));
    color += vec3(1.0, 0.62, 0.3) * pow(towardSun, 90.0) * 0.9;

    // 薄く横に流れる雲。太陽に近いほど縁が明るい。
    vec2 plane = direction.xz / (height + 0.12);
    float cover = fbm(plane * vec2(0.9, 1.7) + 4.0);
    float cloud = smoothstep(0.48, 0.78, cover) * smoothstep(0.015, 0.14, height);
    vec3 cloudColor = mix(vec3(0.44, 0.38, 0.45), vec3(1.35, 0.78, 0.46), pow(towardSun, 5.0));
    color = mix(color, cloudColor, cloud * 0.75);

    float disc = smoothstep(0.99978, 0.9999, towardSun);
    color += vec3(14.0, 8.5, 3.6) * disc * (1.0 - cloud * 0.6) * uDiscIntensity;

    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// 金属のポストなどに映り込む環境マップを空から作る
function bakeEnvironmentMap(sky, renderer) {
  const generator = new THREE.PMREMGenerator(renderer);
  const { uDiscIntensity } = sky.material.uniforms;
  uDiscIntensity.value = 0; // 太陽本体は DirectionalLight が担当するので二重に数えない
  const bakeScene = new THREE.Scene();
  bakeScene.add(sky);
  const { texture } = generator.fromScene(bakeScene, 0, 1, 1000);
  uDiscIntensity.value = 1;
  generator.dispose();
  return texture;
}

// ---- 遠景 (丘と並木のシルエット) ----

function createSkyline({ radius, height, detail, color, seed }) {
  const segments = 1440;
  const positions = [];
  const indices = [];
  for (let i = 0; i <= segments; i += 1) {
    const turn = i / segments;
    const angle = turn * Math.PI * 2;
    let shape = 0;
    for (let octave = 0; octave < 4; octave += 1) {
      shape += loopNoise(turn, detail * 2 ** octave, seed + octave) / 2 ** octave;
    }
    const top = height * (0.35 + shape * 0.5);
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    positions.push(x, -1, z, x, top, z);
    if (i < segments) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
}

// 1周 (turn = 0..1) を cells 個に区切った滑らかな乱数。始点と終点は必ずつながる。
function loopNoise(turn, cells, seed) {
  const random = (cell) => {
    const value = Math.sin((cell % cells) * 127.1 + seed * 311.7) * 43758.5453;
    return value - Math.floor(value);
  };
  const cell = Math.floor(turn * cells);
  const t = THREE.MathUtils.smoothstep(turn * cells - cell, 0, 1);
  return THREE.MathUtils.lerp(random(cell), random(cell + 1), t);
}

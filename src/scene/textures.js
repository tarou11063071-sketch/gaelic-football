import * as THREE from 'three';

// 画像ファイルを使わずに作るテクスチャと、外部テクスチャの読み込み。

const textureLoader = new THREE.TextureLoader();

// 応答が無いサーバーで Loading が終わらなくなるのを防ぐため、時間切れも失敗として扱う。
export function loadTexture(url, timeoutMs) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timeout: ${url}`)), timeoutMs);
  });
  return Promise.race([textureLoader.loadAsync(url), timeout]).finally(() => clearTimeout(timer));
}

// 毎回同じ模様になる乱数
function createRandom(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createCanvas(width, height = width) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return [canvas, canvas.getContext('2d', { willReadFrequently: true })];
}

function toRepeating(texture, colorSpace = THREE.NoColorSpace) {
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = colorSpace;
  return texture;
}

// 葉を1本ずつ描いた、継ぎ目のない芝。色と法線の2枚を返す。
export function createGrassTextures(size = 1024) {
  const random = createRandom(7);
  const [canvas, context] = createCanvas(size);
  context.fillStyle = 'hsl(92 42% 17%)';
  context.fillRect(0, 0, size, size);
  context.lineCap = 'round';

  const bladeCount = 30000;
  for (let i = 0; i < bladeCount; i += 1) {
    const depth = i / bladeCount; // 後に描く葉ほど上にあり、明るい
    const x = random() * size;
    const y = random() * size;
    const angle = random() * Math.PI * 2;
    const length = 10 + random() * 22;
    const dx = Math.cos(angle) * length;
    const dy = Math.sin(angle) * length;
    const bend = (random() - 0.5) * 12;
    const dry = random() < 0.07;
    const hue = dry ? 48 + random() * 12 : 80 + random() * 26;
    context.strokeStyle = `hsl(${hue} ${dry ? 34 : 38 + random() * 18}% ${16 + depth * 20 + random() * 10}%)`;
    context.lineWidth = 1.4 + random() * 1.8;

    // 端をまたぐ葉は反対側にも描いて継ぎ目を消す
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        if (x + ox < -40 || x + ox > size + 40 || y + oy < -40 || y + oy > size + 40) continue;
        context.beginPath();
        context.moveTo(x + ox, y + oy);
        context.quadraticCurveTo(x + ox + dx / 2 - bend, y + oy + dy / 2 + bend, x + ox + dx, y + oy + dy);
        context.stroke();
      }
    }
  }

  return {
    color: toRepeating(new THREE.CanvasTexture(canvas), THREE.SRGBColorSpace),
    normal: toRepeating(new THREE.CanvasTexture(createNormalCanvas(context, size, 2.2))),
  };
}

// 明るさを高さとみなして法線マップを作る
function createNormalCanvas(sourceContext, size, strength) {
  const source = sourceContext.getImageData(0, 0, size, size).data;
  const heightAt = (x, y) => {
    const index = (((y + size) % size) * size + ((x + size) % size)) * 4;
    return (source[index] + source[index + 1] + source[index + 2]) / 765;
  };
  const [canvas, context] = createCanvas(size);
  const image = context.createImageData(size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const nx = (heightAt(x - 1, y) - heightAt(x + 1, y)) * strength;
      const ny = (heightAt(x, y + 1) - heightAt(x, y - 1)) * strength;
      const scale = 127.5 / Math.hypot(nx, ny, 1);
      const index = (y * size + x) * 4;
      image.data[index] = 127.5 + nx * scale;
      image.data[index + 1] = 127.5 + ny * scale;
      image.data[index + 2] = 127.5 + scale;
      image.data[index + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

// 芝に塗った石灰ラインのかすれ (alphaMap 用。緑チャンネルが使われる)
export function createPaintTexture(size = 256) {
  const random = createRandom(21);
  const [canvas, context] = createCanvas(size);
  context.fillStyle = 'rgb(235 235 235)';
  context.fillRect(0, 0, size, size);
  for (let i = 0; i < 2600; i += 1) {
    const value = 90 + random() * 165;
    context.strokeStyle = `rgb(${value} ${value} ${value} / 55%)`;
    const x = random() * size;
    const y = random() * size;
    context.beginPath();
    context.moveTo(x, y);
    context.lineTo(x + (random() - 0.5) * 14, y + (random() - 0.5) * 14);
    context.stroke();
  }
  return toRepeating(new THREE.CanvasTexture(canvas));
}

// 1タイル = 4x4 マスのゴールネット
export const NET_CELLS_PER_TILE = 4;

export function createNetTexture(size = 256) {
  const [canvas, context] = createCanvas(size);
  context.strokeStyle = '#ffffff';
  context.lineWidth = size / 56;
  const step = size / NET_CELLS_PER_TILE;
  for (let i = 0; i < NET_CELLS_PER_TILE; i += 1) {
    const at = (i + 0.5) * step;
    context.beginPath();
    context.moveTo(at, 0);
    context.lineTo(at, size);
    context.moveTo(0, at);
    context.lineTo(size, at);
    context.stroke();
  }
  return toRepeating(new THREE.CanvasTexture(canvas), THREE.SRGBColorSpace);
}

// 白い18枚パネルのボール。立方体の各面を3枚の帯に分けた縫い目を球に投影する。
export function createBallTexture(width = 1024) {
  const height = width / 2;
  const [canvas, context] = createCanvas(width, height);
  const image = context.createImageData(width, height);
  for (let y = 0; y < height; y += 1) {
    const theta = ((y + 0.5) / height) * Math.PI;
    for (let x = 0; x < width; x += 1) {
      const phi = ((x + 0.5) / width) * Math.PI * 2;
      const direction = [Math.sin(theta) * Math.cos(phi), Math.cos(theta), Math.sin(theta) * Math.sin(phi)];
      const seam = seamDistance(direction);
      const shade = 70 + 175 * THREE.MathUtils.smoothstep(seam, 0.006, 0.03);
      const index = (y * width + x) * 4;
      image.data[index] = shade;
      image.data[index + 1] = shade;
      image.data[index + 2] = shade * 0.98;
      image.data[index + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function seamDistance(direction) {
  const size = direction.map(Math.abs);
  const face = size.indexOf(Math.max(...size));
  // 立方体の面を等角に展開した座標 (-1..1)
  const across = (Math.atan(direction[(face + 1) % 3] / size[face]) * 4) / Math.PI;
  const along = (Math.atan(direction[(face + 2) % 3] / size[face]) * 4) / Math.PI;
  return Math.min(1 - Math.abs(across), 1 - Math.abs(along), Math.abs(Math.abs(across) - 1 / 3));
}

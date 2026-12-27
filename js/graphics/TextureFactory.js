'use strict';
/* ---------------------------------------------------------------------
   TextureFactory  (芝・観客・広告などをオフスクリーンCanvasで生成)
   --------------------------------------------------------------------- */
class TextureFactory {
  /** 上下左右がつながる fbm ノイズ場 (0..1) */
  static field(size, base, octaves, seed) {
    const out = new Float32Array(size * size), rnd = makeRng(seed);
    let amp = 1, sum = 0, n = base;
    for (let o = 0; o < octaves && n <= size; o++, n *= 2, amp *= 0.55) {
      const g = new Float32Array(n * n);
      for (let i = 0; i < g.length; i++) g[i] = rnd();
      const k = n / size;
      for (let y = 0; y < size; y++) {
        const fy = y * k, y0 = fy | 0, ty = fy - y0, sy = ty * ty * (3 - 2 * ty), r0 = y0 * n, r1 = ((y0 + 1) % n) * n;
        for (let x = 0; x < size; x++) {
          const fx = x * k, x0 = fx | 0, tx = fx - x0, sx = tx * tx * (3 - 2 * tx), x1 = (x0 + 1) % n;
          const a = g[r0 + x0] + (g[r0 + x1] - g[r0 + x0]) * sx, b = g[r1 + x0] + (g[r1 + x1] - g[r1 + x0]) * sx;
          out[y * size + x] += (a + (b - a) * sy) * amp;
        }
      }
      sum += amp;
    }
    let lo = 1e9, hi = -1e9;
    for (const v of out) { if (v < lo) lo = v; if (v > hi) hi = v; }
    for (let i = 0; i < out.length; i++) out[i] = (out[i] - lo) / (hi - lo);
    return out;
  }

  /** 土が出るほど踏まれた場所の強さ (0..1)。左右対称 */
  static wear(x, y) {
    const ax = Math.abs(x), ay = Math.abs(y);
    const blob = (cx, cy, rx, ry, s) => { const dx = (ax - cx) / rx, dy = (y - cy) / ry, d = dx * dx + dy * dy; return d > 6 ? 0 : s * Math.exp(-d * 1.15); };
    let w = 0;
    if (ax > 40) {
      w = Math.max(w, blob(69.2, 0, 3.2, 3.6, 1.0));     // ゴール前
      w = Math.max(w, blob(66.2, 0, 3.4, 5.4, 0.62));    // スモールレクタングル
      w = Math.max(w, blob(59, 0, 0.9, 0.9, 0.72));      // ペナルティスポット
      w = Math.max(w, blob(50, 0, 1.5, 2.6, 0.74));      // キックアウト地点 (20mライン)
      w = Math.max(w, blob(48.2, 0, 2.0, 4.2, 0.42));
      w = Math.max(w, blob(71.6, 5.4, 0.8, 1.0, 0.62), blob(71.6, -5.4, 0.8, 1.0, 0.62)); // アンパイアの立ち位置
    }
    w = Math.max(w, blob(0, 0, 3.0, 3.4, 0.58));         // スローイン
    if (ay > 42) {
      const track = Math.exp(-Math.pow((ay - 44.5) / 0.55, 2)) * 0.46;           // 線審の通り道
      w = Math.max(w, track * smooth(76, 66, ax));
      if (y > 0) w = Math.max(w, blob(17, 44.8, 5.5, 0.9, 0.66));                // ベンチ前
    }
    return w;
  }

  /** 芝の色と、摩耗・水たまりマスクを生成する */
  static async turf(onProgress) {
    const P = CONFIG.pitch, W = 3072, H = 1920, MW = 1024, MH = 640;
    const color = makeCanvas(W, H), mask = makeCanvas(MW, MH);
    const cc = color.getContext('2d'), mc = mask.getContext('2d');
    const S = 512, A = this.field(S, 4, 7, 11), B = this.field(S, 8, 6, 29);
    const samp = (F, u, v) => {
      u = (u - Math.floor(u)) * S; v = (v - Math.floor(v)) * S;
      const x0 = u | 0, y0 = v | 0, tx = u - x0, ty = v - y0, x1 = (x0 + 1) & 511, r0 = (y0 & 511) * S, r1 = ((y0 + 1) & 511) * S, xx = x0 & 511;
      const a = F[r0 + xx] + (F[r0 + x1] - F[r0 + xx]) * tx, b = F[r1 + xx] + (F[r1 + x1] - F[r1 + xx]) * tx;
      return a + (b - a) * ty;
    };
    const band = 64;
    let seed = 1234567;
    for (let y0 = 0; y0 < H; y0 += band) {
      const img = cc.createImageData(W, band), d = img.data;
      for (let j = 0; j < band; j++) {
        const y = P.turfHY - (y0 + j + 0.5) / H * P.turfHY * 2, ay = Math.abs(y);
        for (let i = 0; i < W; i++) {
          const x = (i + 0.5) / W * P.turfHX * 2 - P.turfHX, ax = Math.abs(x), o = (j * W + i) * 4;
          const big = samp(A, x / 88, y / 88) - 0.5, mid = samp(B, x / 26 + 0.37, y / 26) - 0.5, small = samp(A, x / 7.3, y / 7.3 + 0.61) - 0.5;
          seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
          const fine = (seed >>> 16) / 65536 - 0.5;
          // 芝の刈り目。長辺方向の帯が主、短辺方向の帯が従
          const wob = mid * 0.35;
          const inField = smooth(74.5, 73.2, ax) * smooth(46.4, 45.4, ay);
          const s1 = Math.tanh(Math.sin(Math.PI * (x + wob) / 7) * 7), s2 = Math.tanh(Math.sin(Math.PI * (y + wob) / (P.width / 12)) * 7);
          const stripes = (s1 * 0.125 + s2 * 0.045) * inField - (1 - inField) * 0.07;
          const l = 1 + stripes + big * 0.15 + mid * 0.12 + small * 0.22 + fine * 0.20;
          const dry = clamp((samp(B, x / 47, y / 47 + 0.2) - 0.45) * 0.9 + small * 0.6, 0, 1) * 0.55;
          let r = 76 * l + dry * 26, g = 104 * l + dry * 10, b = 44 * l + dry * 4;
          const w = this.wear(x, y);
          if (w > 0.02) {                         // 弱った芝は黄色くなる。完全な土はシェーダー側で芝丈と比べて出す
            const k = clamp(w * 1.15 + small * 0.5, 0, 1) * 0.72;
            r = lerp(r, 128 * (1 + small * 0.4), k); g = lerp(g, 116 * (1 + small * 0.4), k); b = lerp(b, 62, k);
          }
          d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = 255;
        }
      }
      cc.putImageData(img, 0, y0);
      if ((y0 / band) % 4 === 3) { onProgress(y0 / H); await nextFrame(); }
    }
    const mi = mc.createImageData(MW, MH), m = mi.data;
    for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) {
      const x = (i + 0.5) / MW * P.turfHX * 2 - P.turfHX, y = P.turfHY - (j + 0.5) / MH * P.turfHY * 2, o = (j * MW + i) * 4;
      const n = samp(A, x / 9, y / 9), w = this.wear(x, y);
      m[o] = clamp(w * (0.72 + n * 0.56), 0, 1) * 255;                               // R: 摩耗
      m[o + 1] = clamp(samp(B, x / 38 + 0.5, y / 38) * 0.8 + n * 0.2 + w * 0.22, 0, 1) * 255; // G: 水のたまりやすさ
      m[o + 2] = n * 255; m[o + 3] = 255;
    }
    mc.putImageData(mi, 0, 0);
    return { color, mask };
  }

  /** 真上から見た葉のタイル。R = 葉の高さ, G = 色味のばらつき */
  static blades() {
    const S = 1024, c = makeCanvas(S, S), g = c.getContext('2d'), rnd = makeRng(77);
    g.fillStyle = 'rgb(18,110,0)'; g.fillRect(0, 0, S, S);
    const N = 46000, clump = this.field(256, 8, 4, 5);
    g.lineCap = 'round';
    for (let i = 0; i < N; i++) {
      const layer = i / N, x = rnd() * S, y = rnd() * S, a = rnd() * TAU, len = 5 + rnd() * 11;
      const cl = clump[((y / 4) | 0) * 256 + ((x / 4) | 0)];
      const h = clamp((0.16 + layer * 0.66 + (rnd() - 0.5) * 0.22) * (0.62 + cl * 0.66), 0, 1);
      g.strokeStyle = `rgb(${(h * 255) | 0},${(rnd() * 255) | 0},0)`;
      g.lineWidth = 1.1 + rnd() * 1.3;
      const dx = Math.cos(a) * len, dy = Math.sin(a) * len;
      g.beginPath();
      for (const ox of x < 18 ? [0, S] : x > S - 18 ? [0, -S] : [0]) for (const oy of y < 18 ? [0, S] : y > S - 18 ? [0, -S] : [0]) {
        g.moveTo(x + ox, y + oy); g.lineTo(x + ox + dx, y + oy + dy);
      }
      g.stroke();
    }
    return c;
  }

  /** シェーダー用の汎用ノイズ (RGBA8 の生データ) */
  static noise() {
    const S = 256, a = this.field(S, 4, 6, 3), b = this.field(S, 8, 5, 91), rnd = makeRng(8), d = new Uint8Array(S * S * 4);
    for (let i = 0; i < S * S; i++) { d[i * 4] = a[i] * 255; d[i * 4 + 1] = b[i] * 255; d[i * 4 + 2] = rnd() * 255; d[i * 4 + 3] = rnd() * 255; }
    return { size: S, data: d };
  }

  /**
   * 観客の切り抜き (背景は透明)。横 96 人 = 48m, 縦 8 列ぶん。
   * スタンドの段ごとに 1 枚ずつ立てて並べるので、どの角度から見ても人がまっすぐ立って見える。
   */
  static crowd(seed, colors) {
    const COLS = 96, ROWS = 8, cw = 42, ch = 128, W = COLS * cw, H = ROWS * ch;
    const c = makeCanvas(W, H), g = c.getContext('2d'), rnd = makeRng(seed);
    const plain = ['#262b32', '#3b434b', '#59616a', '#84888b', '#1f2a3b', '#4a3a31', '#6d2f2c', '#b8b2a4', '#2e4a38', '#c9c6bd', '#35506e', '#15181c', '#7a6a55'];
    const skins = ['#e3b796', '#d9a582', '#efc9ab', '#c98f6b', '#8a5a3c', '#f0cdb2'], hairs = ['#2a1d15', '#4b3221', '#7a5532', '#15120f', '#a9793f', '#8f8b86', '#6b2f17'];
    const pick = a => a[(rnd() * a.length) | 0];
    for (let r = 0; r < ROWS; r++) for (let k = 0; k < COLS; k++) {
      if (k % 24 >= 22) continue;                        // 階段の通路
      const base = (r + 1) * ch, x = (k + 0.5) * cw;
      if (rnd() < 0.06) { g.fillStyle = '#24425f'; g.fillRect(x - 17, base - 58, 34, 50); g.fillStyle = 'rgba(255,255,255,.14)'; g.fillRect(x - 17, base - 58, 34, 4); continue; }
      const cx = x + (rnd() - 0.5) * 8, sc = 0.90 + rnd() * 0.16, stand = rnd() < 0.10 ? 10 : 0, hy = base - 92 * sc - stand, body = rnd() < 0.36 ? pick(colors) : pick(plain), skin = pick(skins);
      const torso = () => { g.beginPath(); g.moveTo(cx - 20, base); g.lineTo(cx - 20, hy + 34); g.quadraticCurveTo(cx - 18, hy + 20, cx - 5, hy + 17); g.lineTo(cx + 5, hy + 17); g.quadraticCurveTo(cx + 18, hy + 20, cx + 20, hy + 34); g.lineTo(cx + 20, base); g.fill(); };
      const cheer = rnd() < 0.12;
      if (cheer) { g.strokeStyle = body; g.lineWidth = 8; g.lineCap = 'round'; g.beginPath(); g.moveTo(cx - 14, hy + 26); g.lineTo(cx - 18, hy - 2); g.moveTo(cx + 14, hy + 26); g.lineTo(cx + 18, hy - 2); g.stroke(); g.fillStyle = skin; for (const q of [-18, 18]) { g.beginPath(); g.arc(cx + q, hy - 7, 4.5, 0, TAU); g.fill(); } }
      g.fillStyle = body; torso();
      const sh = g.createLinearGradient(cx - 18, hy + 14, cx + 14, base); sh.addColorStop(0, 'rgba(255,255,255,.14)'); sh.addColorStop(0.4, 'rgba(0,0,0,.06)'); sh.addColorStop(1, 'rgba(0,0,0,.66)'); g.fillStyle = sh; torso();
      g.strokeStyle = 'rgba(0,0,0,.30)'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx - 12, hy + 34); g.lineTo(cx - 13, base - 14); g.moveTo(cx + 12, hy + 34); g.lineTo(cx + 13, base - 14); g.stroke();
      if (rnd() < 0.4) { g.strokeStyle = 'rgba(255,255,255,.28)'; g.beginPath(); g.moveTo(cx, hy + 20); g.lineTo(cx, base - 20); g.stroke(); }
      g.fillStyle = skin; g.fillRect(cx - 4, hy + 10, 8, 9);
      g.beginPath(); g.ellipse(cx, hy + 3, 9.6, 12, 0, 0, TAU); g.fill();
      g.fillStyle = 'rgba(0,0,0,.17)'; g.beginPath(); g.ellipse(cx + 4, hy + 5, 5.4, 10, 0, 0, TAU); g.fill();
      g.fillStyle = 'rgba(30,18,12,.55)'; g.fillRect(cx - 5.4, hy + 1, 3, 2); g.fillRect(cx + 2.4, hy + 1, 3, 2);
      g.fillStyle = rnd() < 0.22 ? pick(colors) : pick(hairs); g.beginPath(); g.ellipse(cx, hy - 1, 10.6, 11, 0, Math.PI, TAU); g.fill();
      if (rnd() < 0.10) { g.fillStyle = pick(colors); g.fillRect(cx - 12, hy + 13, 24, 7); }
      if (rnd() < 0.012) { g.strokeStyle = '#cfc8b8'; g.lineWidth = 2; g.beginPath(); g.moveTo(cx + 17, base - 50); g.lineTo(cx + 17, base - 126); g.stroke(); g.fillStyle = colors[0]; g.fillRect(cx + 17, base - 126, 40, 13); g.fillStyle = colors[1]; g.fillRect(cx + 17, base - 113, 40, 13); }
    }
    return c;
  }

  /** 段床。暗い座席の列と、明るいコンクリートの階段 (横 12m x 縦 4 段) */
  static terrace() {
    const c = makeCanvas(512, 128), g = c.getContext('2d');
    g.fillStyle = '#202425'; g.fillRect(0, 0, 512, 128);
    for (let r = 0; r < 4; r++) { g.fillStyle = '#2f3436'; g.fillRect(0, r * 32, 512, 5); g.fillStyle = r % 2 ? '#74766f' : '#6a6c66'; g.fillRect(470, r * 32, 42, 32); g.fillStyle = 'rgba(0,0,0,.4)'; g.fillRect(470, r * 32 + 15, 42, 3); }
    return c;
  }

  /** 広告ボード。社名はすべて架空 */
  static boards() {
    const ads = [
      ['ATLANTIC AIR', '#0e3a5f', '#ffffff'], ['SHAMROCK DAIRY', '#f4f1e6', '#11613a'], ['CLIFFSIDE TEA', '#7c1f22', '#fbe9c7'],
      ['EMERALD BANK', '#0b5a43', '#f6f4ea'], ['CRAIC FM 98.4', '#f2b01e', '#1c1a17'], ['BOGLAND OATS', '#efe2c2', '#5a3316'],
      ['LIFFEY TYRES', '#17181a', '#ffd23c'], ['HURLEY & SONS', '#c94f1c', '#fff6e6']
    ];
    const w = 512, h = 64, c = makeCanvas(w * ads.length, h), g = c.getContext('2d');
    ads.forEach(([t, bg, fg], i) => {
      g.fillStyle = bg; g.fillRect(i * w, 0, w, h);
      g.fillStyle = fg; g.globalAlpha = 0.16; g.beginPath(); g.moveTo(i * w + 380, h); g.lineTo(i * w + 430, 0); g.lineTo(i * w + 512, 0); g.lineTo(i * w + 512, h); g.fill(); g.globalAlpha = 1;
      g.font = `800 42px "Avenir Next Condensed", "Arial Narrow", "Helvetica Neue", Arial, sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, i * w + w / 2, h / 2 + 3, w - 44);
      g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(i * w, 0, 3, h); g.fillRect(i * w, h - 3, w, 3);
    });
    return c;
  }

  /** コンコースとガラス張りの部屋 */
  static facade() {
    const c = makeCanvas(1024, 128), g = c.getContext('2d'), rnd = makeRng(41);
    g.fillStyle = '#4b5050'; g.fillRect(0, 0, 1024, 128);
    for (let i = 0; i < 16; i++) {
      const x = i * 64;
      const gr = g.createLinearGradient(0, 26, 0, 96); gr.addColorStop(0, rnd() < 0.7 ? '#e7cf98' : '#4c5a62'); gr.addColorStop(1, '#5d5340');
      g.fillStyle = gr; g.fillRect(x + 4, 26, 56, 66);
      g.fillStyle = 'rgba(20,24,26,.75)';
      for (let k = 0; k < 3; k++) if (rnd() < 0.7) { const px = x + 10 + rnd() * 42; g.fillRect(px, 62, 8, 30); g.beginPath(); g.arc(px + 4, 58, 4, 0, TAU); g.fill(); }
      g.fillStyle = '#2b2f30'; g.fillRect(x, 20, 4, 76);
    }
    g.fillStyle = '#c9ccc8'; g.fillRect(0, 96, 1024, 10); g.fillStyle = '#2a2d2d'; g.fillRect(0, 106, 1024, 22);
    return c;
  }

  /** 照明塔のランプ面 */
  static lamps() {
    const c = makeCanvas(256, 192), g = c.getContext('2d');
    g.fillStyle = '#23272a'; g.fillRect(0, 0, 256, 192);
    for (let y = 0; y < 6; y++) for (let x = 0; x < 8; x++) {
      const cx = 16 + x * 32, cy = 16 + y * 32, r = g.createRadialGradient(cx, cy, 1, cx, cy, 14);
      r.addColorStop(0, '#ffffff'); r.addColorStop(0.7, '#e9f0f7'); r.addColorStop(1, '#8b959c');
      g.fillStyle = r; g.beginPath(); g.arc(cx, cy, 13.5, 0, TAU); g.fill();
    }
    return c;
  }

  /** ベンチに座る控え選手とスタッフ (背景は透明) */
  static bench(seed, bib) {
    const c = makeCanvas(1024, 160), g = c.getContext('2d'), rnd = makeRng(seed);
    for (let i = 0; i < 12; i++) {
      const x = 44 + i * 85 + (rnd() - 0.5) * 12, top = 34 + rnd() * 10, staff = i > 9;
      g.fillStyle = staff ? '#1d232b' : bib;
      g.beginPath(); g.moveTo(x - 25, 112); g.lineTo(x - 24, top + 38); g.quadraticCurveTo(x - 20, top + 24, x, top + 24); g.quadraticCurveTo(x + 20, top + 24, x + 24, top + 38); g.lineTo(x + 25, 112); g.fill();
      g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x + 6, top + 28, 17, 80);
      g.fillStyle = staff ? '#1d232b' : '#f1efe8'; g.fillRect(x - 24, 96, 21, 30); g.fillRect(x + 3, 96, 21, 30);
      g.fillStyle = staff ? '#14181d' : '#d8a480'; g.fillRect(x - 21, 118, 14, 28); g.fillRect(x + 7, 118, 14, 28);
      g.fillStyle = '#111'; g.fillRect(x - 23, 144, 19, 9); g.fillRect(x + 6, 144, 19, 9);
      g.fillStyle = '#deb08e'; g.beginPath(); g.ellipse(x, top + 10, 11.5, 14, 0, 0, TAU); g.fill();
      g.fillStyle = ['#2a1d15', '#5b3b22', '#17130f', '#99622d'][(rnd() * 4) | 0]; g.beginPath(); g.ellipse(x, top + 4, 12.5, 10, 0, Math.PI, TAU); g.fill();
    }
    return c;
  }

  /** 霧の流れるもや (2D レイヤー用) */
  static mist() {
    const S = 256, f = this.field(S, 2, 5, 63), c = makeCanvas(S, S), g = c.getContext('2d'), img = g.createImageData(S, S);
    for (let i = 0; i < S * S; i++) { const v = smooth(0.42, 0.95, f[i]); img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = 255; img.data[i * 4 + 3] = v * 255; }
    g.putImageData(img, 0, 0);
    return c;
  }
}

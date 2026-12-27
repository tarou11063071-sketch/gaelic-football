'use strict';
/* ---------------------------------------------------------------------
   math.js  数学ヘルパー
   --------------------------------------------------------------------- */
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const TAU = Math.PI * 2;
const $ = id => document.getElementById(id);
const lum = c => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const scale3 = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const norm3 = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** 再現性のある乱数。見た目が毎回同じになる */
function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** 臨界減衰ばね。行き過ぎずに目標へ滑らかに寄せる */
function spring(o, key, target, omega, dt) {
  const vk = key + 'V', x = o[key] - target, v = o[vk] || 0, e = Math.exp(-omega * dt), tmp = (v + omega * x) * dt;
  o[key] = target + (x + tmp) * e;
  o[vk] = (v - omega * tmp) * e;
}
function makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
const nextFrame = () => new Promise(r => setTimeout(r, 0));
/** 角度を -π..π に収める */
const wrapAngle = a => { a = (a + Math.PI) % TAU; return (a < 0 ? a + TAU : a) - Math.PI; };
/** a から b へ、最大 step ラジアンだけ近い側から回す */
const turnTo = (a, b, step) => wrapAngle(a + clamp(wrapAngle(b - a), -step, step));
/** '#rrggbb' → リニアの反射率 [r, g, b] */
const hexLinear = h => [1, 3, 5].map(i => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });

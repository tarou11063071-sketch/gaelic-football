'use strict';
/* ---------------------------------------------------------------------
   PlayerRenderer  (2.5D の選手描画)
   関節を 3D 座標で計算し、Brush で陰影をつけて描く。
   ローカル座標は [右, 前, 高さ]。順番: 影 → 足元 HUD → 脚 → 胴 → 腕 → 頭。
   保持中のボールは、体との前後関係に合わせて途中に挟む。
   --------------------------------------------------------------------- */
/** 選手の見た目 [肌, 髪, 髪型, 靴, 手袋]。背番号の並び順に割り当てる */
const LOOKS = {
  home: [
    ['#d3a184', '#3a2618', 'short', '#17191c', '#f1f1ec'], ['#c28c6c', '#17120f', 'crop', '#f0f0ea', null], ['#dba98b', '#8a4a22', 'short', '#17191c', '#f1f1ec'],
    ['#cf9b7b', '#b98a4c', 'band', '#d8402a', '#1c1f22'], ['#8f5b3c', '#14100e', 'crop', '#e7c23a', null]
  ],
  away: [
    ['#cb9675', '#5a3a22', 'crop', '#17191c', '#e0ab2c'], ['#d8a688', '#241812', 'long', '#f0f0ea', null], ['#bd8664', '#3b2a20', 'short', '#17191c', '#f1f1ec'],
    ['#74462d', '#120e0c', 'crop', '#2a6fc9', '#f1f1ec'], ['#dcac90', '#a3622c', 'long', '#d8402a', null]
  ]
};
/** 髪型ごとの生え際の高さ (頭の中心 0, 頂点 1) */
const HAIRLINES = { short: [0.50, -0.42], crop: [0.60, -0.22], long: [0.50, -1.1], band: [0.52, -0.50] };
const HUD = { cyan: '95,227,239', white: '255,255,255', amber: '255,150,40', red: '255,58,40' };

class PlayerRenderer {
  constructor() { this.looks = new WeakMap(); this.views = new WeakMap(); this.face = makeCanvas(128, 128); this.faceCtx = this.face.getContext('2d'); }

  /** ユニフォームと、選手ごとに決まる肌・髪・靴 */
  look(p) {
    let l = this.looks.get(p); if (l) return l;
    const team = p.team === 'ref' ? CONFIG.referee : CONFIG.teams[p.team], kit = p.kit || (p.role === 'GK' ? team.gkKit : team.kit), [skin, hair, style, boots, glove] = PlayerRenderer.features(p);
    l = { pattern: kit.pattern, skin: hexLinear(skin), hair: hexLinear(hair), style, boots: hexLinear(boots), hand: hexLinear(glove || skin) };
    for (const k of ['main', 'sub', 'shorts', 'socks', 'trim']) l[k] = hexLinear(kit[k]);
    const light = l.main[0] * 0.2126 + l.main[1] * 0.7152 + l.main[2] * 0.0722 > 0.34; l.number = light ? [0.012, 0.018, 0.045] : [0.90, 0.90, 0.88];   // 背番号は地色と逆の明るさ
    l.sleeve = kit.pattern === 'shoulders' ? l.sub : l.main; this.looks.set(p, l); return l;
  }
  /** チームの色を変えたら、覚えている見た目を捨てる */
  refresh() { this.looks = new WeakMap(); }
  /** 6 人目からは、5 人分の部品を組み合わせて変化をつける */
  static features(p) { const T = LOOKS[p.team] || LOOKS.home, n = T.length, i = p.lookIndex, at = (k, c) => T[k % n][c]; return i < n ? T[i] : [at(i * 2 + 1, 0), at(i * 3 + (i / n | 0), 1), at(i + (i / n | 0) * 2, 2), at(i * 4 + 1, 3), at(i + (i / n | 0), 4)]; }

  /** 2 本の骨でつなぐ関節 (肘・膝) の位置。pole = 曲がる方向 */
  static joint(a, t, l1, l2, pole) {
    const v = [t[0] - a[0], t[1] - a[1], t[2] - a[2]], d0 = Math.hypot(...v) || 1e-4, d = clamp(d0, Math.abs(l1 - l2) + 0.02, l1 + l2 - 0.004), n = scale3(v, 1 / d0);
    const k = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(l1 * l1 - k * k, 0)), q = dot3(pole, n), side = norm3([pole[0] - n[0] * q, pole[1] - n[1] * q, pole[2] - n[2] * q]);
    return { mid: [a[0] + n[0] * k + side[0] * h, a[1] + n[1] * k + side[1] * h, a[2] + n[2] * k + side[2] * h], end: [a[0] + n[0] * d, a[1] + n[1] * d, a[2] + n[2] * d] };
  }

  /* ----- 姿勢 ----- */
  /** 状態から、上体の傾き・手足の目標を決める */
  target(p, time) {
    const a = p.action, type = a && a.type, u = a ? clamp(a.t / a.dur, 0, 1) : 0, sp = p.speed, q = clamp(sp / CONFIG.player.dash, 0, 1), run = smooth(0.25, 2.6, sp), ph = p.runPhase;
    const along = sp > 0.3 ? (p.vx * Math.cos(p.facingAngle) + p.vy * Math.sin(p.facingAngle)) / sp : 1, breath = Math.sin(time * 1.7 + p.number) * 0.006;
    const o = { lean: 0.05 + run * (0.05 + 0.24 * q) * along, side: 0, twist: -0.32 * run * Math.sin(ph) * along, drop: 0.012 + run * 0.02, legs: [], hands: [], weight: [0, 0], feet: [null, null], roll: 0, lift: 0, reach: 0 };
    /* 脚: 走る速さに応じて左右交互に前後へ振る。前へ振り出す間は膝をたたむ */
    [-1, 1].forEach((s, i) => {
      const f = ph + (s > 0 ? 0 : Math.PI), idle = s > 0 ? 0.05 : -0.05;
      o.legs[i] = { th: lerp(idle, (0.10 + (0.34 + 0.52 * q) * Math.sin(f)) * along, run), kn: lerp(0.10, 0.22 + (0.55 + 1.15 * q) * Math.max(0, Math.cos(f)) ** 1.3, run) };
      const sw = -Math.sin(f) * (0.45 + 0.65 * q) * along, el = lerp(0.35, 1.45 + 0.25 * Math.sin(f), run), up = lerp(0.03 + breath, sw, run);   // 腕は脚と逆に振る
      const ex = s * lerp(0.285, 0.265, run), e = [ex, 0.28 * Math.sin(up), 1.43 - 0.28 * Math.cos(up)];
      o.hands[i] = [ex - s * lerp(0.01, 0.10, run), e[1] + 0.26 * Math.sin(up + el), e[2] - 0.26 * Math.cos(up + el)];
    });
    const [L, R] = [0, 1], b = p.ball, bell = (x0, x1, x2, x3) => smooth(x0, x1, u) * (1 - smooth(x2, x3, u));
    const foot = (i, w, t) => { o.weight[i] = w; o.feet[i] = t; };
    if ((p.hasBall && !p.placed) || type === 'pickup') { o.hands[L] = [-0.155, 0.42, 1.03]; o.hands[R] = [0.155, 0.42, 1.03]; o.twist *= 0.35; }
    if (p.charge && !p.placed) { const c = p.chargeRatio; o.lean -= 0.10 * c; o.twist += 0.30 * c; o.drop += 0.03 * c; o.hands[L] = [-0.14, 0.47, 1.00]; }
    if (type === 'solo') {                                 // 手を離し、右足の甲で蹴り上げる
      const c = CONFIG.action.solo.contact; foot(R, bell(0.02, c, c + 0.18, 0.92), [0.05, u < c ? 0.60 : 0.66, u < c ? 0.10 : 0.10 + 0.30 * smooth(c, c + 0.25, u)]);
      const w = bell(0.05, 0.3, 0.7, 1); o.hands[L] = [-0.17 - 0.12 * w, 0.42 - 0.04 * w, 1.03 + 0.05 * w]; o.hands[R] = [0.17 + 0.12 * w, 0.42 - 0.04 * w, 1.03 + 0.02 * w]; o.lean += 0.06 * w;
    } else if (type === 'bounce') { const z = b ? b.z : 0.6; o.hands[R] = [0.06, 0.46, Math.max(z + 0.17, 0.80)]; o.hands[L] = [-0.20, 0.40, 1.00]; o.lean += 0.12 * bell(0, 0.4, 0.6, 1); }
    else if (type === 'pickup') {                          // 腰を落とし、右足のつま先ですくう
      const w = bell(0, 0.40, 0.5, 1); o.lean += 0.80 * w; o.drop += 0.26 * w; foot(R, bell(0, 0.3, 0.55, 0.95), [0.02, 0.46, 0.09 + 0.16 * smooth(0.35, 0.7, u)]);
      o.hands[L] = [-0.15, 0.44, lerp(1.03, 0.50, w)]; o.hands[R] = [0.15, 0.44, lerp(1.03, 0.50, w)];
    } else if (type === 'handpass') {                      // 左手に載せ、右の拳で打ち抜く
      const k = smooth(0, 0.35, u), back = 1 - smooth(0.65, 1, u); o.hands[L] = mix3(o.hands[L], [-0.10, 0.42, 1.04], back); o.hands[R] = mix3(o.hands[R], [lerp(0.30, 0.02, k), lerp(-0.22, 0.60, k), lerp(0.92, 1.30, k)], back); o.twist = lerp(-0.35, 0.55, k) * back; o.lean += 0.10 * back;
    } else if (type === 'kick' || type === 'high') {
      const A = CONFIG.action[type], c = A.contact, top = type === 'high' ? 1.22 : 0.86, k = smooth(c, 0.72, u);
      foot(R, 1 - smooth(0.80, 1, u), u < c ? [0.10, lerp(-0.62, 0.55, (u / c) ** 1.5), lerp(0.52, 0.17, u / c)] : [lerp(0.06, -0.08, k), lerp(0.55, 0.80, k), lerp(0.17, top, k)]);
      const f = smooth(c * 0.6, c + 0.25, u) * (1 - smooth(0.85, 1, u)); o.hands[L] = mix3(o.hands[L], [-0.42, 0.42, 1.38], f); o.hands[R] = mix3(o.hands[R], [0.46, -0.24, 1.12], f); o.lean += lerp(0.10, type === 'high' ? -0.24 : 0.02, smooth(0, c + 0.2, u)); o.twist = 0.45 * f;
    } else if (type === 'tackle') {                        // 右肩から当たり、左手でボールを払う
      const w = bell(0, 0.22, 0.75, 1); o.lean += 0.40 * w; o.side = 0.20 * w; o.twist = lerp(o.twist, 0.62, w); o.drop += 0.12 * w; o.hands[R] = mix3(o.hands[R], [0.16, 0.24, 1.10], w); o.hands[L] = mix3(o.hands[L], [-0.06, 0.78, 0.98], w);
      o.legs[R] = { th: lerp(o.legs[R].th, 0.95, w), kn: lerp(o.legs[R].kn, 0.85, w) }; o.legs[L] = { th: lerp(o.legs[L].th, -0.62, w), kn: lerp(o.legs[L].kn, 0.25, w) };
    }
    if (type === 'dive') {                                 // 足元を支点に体全体を横へ倒し、両手を伸ばす。指先が狙いの高さに来る角度にする
      const w = bell(0, 0.24, 0.78, 1), k = bell(0.02, 0.22, 0.34, 0.60); o.roll = a.s * Player.diveAngle(a.z) * w; o.lean = lerp(o.lean, 0.06, w); o.twist *= 1 - w; o.lift = 0.26 * clamp(a.z / 2, 0.3, 1) * k; o.reach = w;
      [L, R].forEach(i => { const lead = i === (a.s > 0 ? R : L); o.legs[i] = { th: lerp(o.legs[i].th, lead ? 0.42 : -0.12, w), kn: lerp(o.legs[i].kn, lead ? 0.75 : 0.22, w) }; });
    } else if (type === 'throwup') { const w = bell(0, 0.18, 0.6, 1); o.hands[L] = mix3(o.hands[L], [-0.16, 0.30, 1.95], w); o.hands[R] = mix3(o.hands[R], [0.16, 0.30, 1.95], w); }
    else if (type === 'card') { const w = bell(0, 0.15, 0.85, 1); o.hands[R] = mix3(o.hands[R], [0.24, 0.20, 1.98], w); }
    if (p.stunTimer > 0) {                                 // よろめき: のけぞって腕が泳ぐ
      const w = clamp(p.stunTimer / CONFIG.action.tackle.stun, 0, 1), k = Math.sin(time * 19); o.lean = lerp(o.lean, -0.34, w); o.side = 0.22 * k * w; o.drop += 0.07 * w; o.hands[L] = mix3(o.hands[L], [-0.56, 0.10, 1.30 + 0.12 * k], w); o.hands[R] = mix3(o.hands[R], [0.54, 0.16, 1.22 - 0.12 * k], w);
    }
    return o;
  }

  /** 目標へなめらかに寄せ、全関節の座標を確定する */
  update(p, dt, time) {
    const t = this.target(p, time), k = 1 - Math.exp(-dt * 26); let v = this.views.get(p);
    if (!v) { v = { lean: t.lean, side: 0, twist: 0, drop: t.drop, roll: 0, lift: 0, reach: 0, hands: t.hands, legs: t.legs, weight: [0, 0], feet: [[-0.1, 0, 0.09], [0.1, 0, 0.09]] }; this.views.set(p, v); }
    for (const key of ['lean', 'side', 'twist', 'drop', 'roll', 'lift', 'reach']) v[key] = lerp(v[key], t[key], k);
    for (let i = 0; i < 2; i++) { v.hands[i] = mix3(v.hands[i], t.hands[i], k); v.legs[i] = { th: lerp(v.legs[i].th, t.legs[i].th, k), kn: lerp(v.legs[i].kn, t.legs[i].kn, k) }; v.weight[i] = lerp(v.weight[i], t.weight[i], Math.min(1, k * 1.5)); if (t.feet[i]) v.feet[i] = t.feet[i]; }

    const J = this.joints = { legs: [], arms: [] }, TH = 0.45, SH = 0.43;
    const swing = v.legs.map(l => ({ k: [Math.sin(l.th) * TH, -Math.cos(l.th) * TH], a: [Math.sin(l.th) * TH + Math.sin(l.th - l.kn) * SH, -Math.cos(l.th) * TH - Math.cos(l.th - l.kn) * SH] }));
    const hz = Math.min(0.085 - Math.min(...swing.map((s, i) => lerp(s.a[1], -0.85, v.weight[i]))), 0.965) - v.drop;      // 低い方の足が地面に着く高さに腰を置く
    [-1, 1].forEach((s, i) => {
      const hip = [s * 0.095, 0, hz], free = [s * 0.115, swing[i].a[0], Math.max(hz + swing[i].a[1], 0.08)], w = v.weight[i], goal = w > 0.01 ? mix3(free, v.feet[i], w) : free;
      const j = PlayerRenderer.joint(hip, goal, TH, SH, [s * 0.10, 1, 0.12]), ank = j.end, shin = Math.atan2(ank[1] - j.mid[1], j.mid[2] - ank[2]), pitch = clamp(shin * 0.9 + w * -0.35, -1.25, 0.45), lift = ank[2] < 0.12 ? 0 : 1;
      const pt = lift ? pitch : Math.max(pitch, -0.25); J.legs[i] = { hip, knee: j.mid, ank, toe: [ank[0] + s * 0.02, ank[1] + 0.185 * Math.cos(pt), Math.max(ank[2] - 0.045 + 0.185 * Math.sin(pt), 0.035)], heel: [ank[0], ank[1] - 0.05 * Math.cos(pt), Math.max(ank[2] - 0.045 - 0.05 * Math.sin(pt), 0.035)] };
    });
    const up = norm3([v.side, Math.sin(v.lean), Math.cos(v.lean)]), base = [0, 0, hz - 0.02], at = h => [base[0] + up[0] * h, base[1] + up[1] * h, base[2] + up[2] * h];
    const ct = Math.cos(v.twist), st = Math.sin(v.twist), right = [ct, st, 0], fwd = [-st, ct, 0]; right[2] = -(right[0] * up[0] + right[1] * up[1]) / Math.max(up[2], 0.3); fwd[2] = -(fwd[0] * up[0] + fwd[1] * up[1]) / Math.max(up[2], 0.3);
    Object.assign(J, { up, right: norm3(right), fwd: norm3(fwd), base, at, neck: at(0.545), head: at(0.735) });
    const lift = J.at(0.49)[2] - 1.43;                     // 手の目標は立位の高さで決めてあるので、上体の沈みに合わせる
    [-1, 1].forEach((s, i) => {
      const c = at(0.49), sh = [c[0] + J.right[0] * s * 0.195, c[1] + J.right[1] * s * 0.195, c[2] + J.right[2] * s * 0.195], h = v.hands[i], held = p.ball && !p.placed; let hand = [h[0], h[1] + (held ? 0 : up[1] * 0.30), h[2] + (held ? 0 : lift)];
      if (v.reach > 0.01) { const e = at(1.02); hand = mix3(hand, [e[0] + J.right[0] * s * 0.10, e[1] + 0.06, Math.max(e[2], 0.08)], v.reach); }
      const j = PlayerRenderer.joint(sh, hand, 0.29, 0.27, [s * 0.55, -0.75, -0.45]); J.arms[i] = { sh, elb: j.mid, hand: j.end };
    });
    J.pelvis = [-0.075, 0.075].map(x => [x, 0, base[2] + 0.01]); if (Math.abs(v.roll) > 0.01 || v.lift > 0.005) PlayerRenderer.tilt(J, v.roll, v.lift);
    v.J = J; return J;
  }
  /** 全関節を、足元を支点に横 (右が +) へ angle だけ倒し、lift だけ浮かせる */
  static tilt(J, angle, lift) {
    const c = Math.cos(angle), s = Math.sin(angle), z0 = 0.12, turn = v => [v[0] * c + v[2] * s, v[1], v[2] * c - v[0] * s], move = p => { const q = turn([p[0], p[1], p[2] - z0]); return [q[0], q[1], Math.max(q[2] + z0 + lift, 0.05)]; };
    for (const g of J.legs) for (const k of ['hip', 'knee', 'ank', 'toe', 'heel']) g[k] = move(g[k]); for (const g of J.arms) for (const k of ['sh', 'elb', 'hand']) g[k] = move(g[k]);
    const base = move(J.base), up = turn(J.up), at = h => [base[0] + up[0] * h, base[1] + up[1] * h, base[2] + up[2] * h]; J.pelvis = J.pelvis.map(move); Object.assign(J, { base, up, right: turn(J.right), fwd: turn(J.fwd), at, neck: at(0.545), head: at(0.735) });
  }

  /* ----- 描画 ----- */
  frameOf(p) { const c = Math.cos(p.facingAngle), s = Math.sin(p.facingAngle); return { c, s, W: j => [p.x + j[1] * c + j[0] * s, p.y + j[1] * s - j[0] * c, j[2]], D: j => [j[1] * c + j[0] * s, j[1] * s - j[0] * c, j[2]] }; }

  /** 光源ごとに、向きと長さが変わる楕円の影。太陽の影には脚の動きも重ねる */
  drawShadow(br, p) {
    const v = this.views.get(p); if (!v) return; const { W } = this.frameOf(p), q = {}, a = {}; if (!br.cam.project(p.x, p.y, 0, a)) return;
    for (const l of br.shadowLights(p.x, p.y)) {
      const top = br.castTo(l, ...W(v.J.head), {}), low = br.castTo(l, ...W(v.J.at(-0.22)), q), dx = top.x - low.x, dy = top.y - low.y, len = Math.hypot(dx, dy) || 1e-3, ux = dx / len, uy = dy / len, col = k => `rgba(4,8,14,${(l.k * k).toFixed(3)})`;
      if (Math.abs(top.x) > CONFIG.pitch.boardX + 1 || Math.abs(top.y) > CONFIG.pitch.boardY + 1) continue;
      br.groundBlob((top.x + low.x) / 2, (top.y + low.y) / 2, ux, uy, len / 2 + 0.17, 0.235, [[0, col(0.92)], [0.78, col(0.86)], [1, col(0)]]);
      if (a.s > 13) for (const g of v.J.legs) { const h = W(g.hip), k = W(g.knee), f = W(g.ank); br.tubeShadow(l, ...f, ...k, 0.055, 0.72); br.tubeShadow(l, ...k, ...h, 0.085, 0.72); }
    }
    for (const g of v.J.legs) if (g.ank[2] < 0.3) { const f = W([g.ank[0], g.ank[1] + 0.06, 0]); br.groundBlob(f[0], f[1], Math.cos(p.facingAngle), Math.sin(p.facingAngle), 0.24, 0.13, [[0, `rgba(3,6,5,${(0.60 * (1 - g.ank[2] / 0.3)).toFixed(3)})`], [1, 'rgba(3,6,5,0)']]); }
  }

  /** drawBall は、この選手が触れているボールを描く関数 (無ければ null) */
  draw(br, p, drawBall) {
    const v = this.views.get(p); if (!v) return; const J = v.J, L = this.look(p), { cam, light, ctx } = br, F = this.frameOf(p), W = F.W, a = {};
    if (!cam.project(p.x, p.y, 1, a) || a.x < -120 || a.x > cam.W + 120) return;
    const vis = light.sunVisible(p.x, p.y), depth = j => { const w = W(j); return (w[0] - cam.px) * cam.F[0] + (w[1] - cam.py) * cam.F[1]; }, limb = (s, e, r0, r1, c, cap = true) => br.tube(...W(s), ...W(e), r0, r1, c, { vis, cap });
    const d0 = depth(J.at(0.3)), parts = [];
    J.legs.forEach(g => parts.push({ d: depth(g.knee) * 0.2 + d0 * 0.8 + 0.42, f: () => {
      const hem = mix3(g.hip, g.knee, 0.66), calf = mix3(g.knee, g.ank, 0.30), cuff = mix3(g.knee, g.ank, 0.20);
      limb(g.heel, g.toe, 0.043, 0.036, L.boots);
      limb(calf, g.ank, 0.056, 0.038, L.socks); limb(g.knee, calf, 0.053, 0.056, L.skin); limb(cuff, calf, 0.057, 0.058, L.trim, false);
      limb(g.hip, g.knee, 0.084, 0.054, L.skin); limb(g.hip, hem, 0.108, 0.098, L.shorts);
    } }));
    parts.push({ d: d0 + 0.01, f: () => { limb(...J.pelvis, 0.108, 0.108, L.shorts); this.torso(br, p, J, L, F, vis, a.s, d0); } });
    J.arms.forEach(g => parts.push({ d: (depth(g.elb) + depth(g.hand)) / 2 - 0.02, f: () => {
      const hem = mix3(g.sh, g.elb, 0.72); limb(g.elb, g.hand, 0.043, 0.034, L.skin); limb(g.sh, g.elb, 0.056, 0.044, L.skin); limb(g.sh, hem, 0.074, 0.064, L.sleeve); limb(mix3(g.sh, g.elb, 0.62), hem, 0.066, 0.066, L.trim, false); br.sphere(...W(g.hand), 0.047, L.hand, vis);
    } }));
    parts.push({ d: d0 - 0.06 - 0.10 * Math.max(0, -(F.c * cam.F[0] + F.s * cam.F[1]) * J.up[1]), f: () => this.head(br, J, L, F, vis) });
    if (p.action && p.action.type === 'card') { const h = J.arms[1].hand, c = { yellow: [0.95, 0.72, 0.02], red: [0.80, 0.02, 0.02], black: [0.012, 0.012, 0.014] }[p.action.color]; parts.push({ d: depth(h) - 0.05, f: () => { const o = W([h[0], h[1], h[2] + 0.10]), k = cam.R; br.poly([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [o[0] + k[0] * i * 0.055, o[1] + k[1] * i * 0.055, o[2] + j * 0.08]), light.css(c, -cam.F[0], -cam.F[1], 0.4, 1, a.d)); } }); }
    if (drawBall) { const b = p.ball; parts.push({ d: (b.x - cam.px) * cam.F[0] + (b.y - cam.py) * cam.F[1], f: drawBall }); }
    ctx.lineJoin = 'round'; parts.sort((m, n) => n.d - m.d).forEach(q => q.f());
  }

  /** 楕円断面を積み重ねた胴。模様と背番号は表面の座標で貼る */
  torso(br, p, J, L, F, vis, scale, dist) {
    const { ctx, cam, light } = br, W = F.W, R = F.D(J.right), N = F.D(J.fwd), Uw = F.D(J.up), rings = [[-0.05, 0.158, 0.112], [0.10, 0.152, 0.106], [0.30, 0.186, 0.124], [0.44, 0.192, 0.112], [0.52, 0.140, 0.090], [0.56, 0.062, 0.058]];
    const ha = R[0] * cam.R[0] + R[1] * cam.R[1], hb = N[0] * cam.R[0] + N[1] * cam.R[1], q = {}, lo = {}, hi = {};
    if (!cam.project(...W(J.at(-0.05)), lo) || !cam.project(...W(J.at(0.5)), hi)) return;
    let ax = hi.x - lo.x, ay = hi.y - lo.y; const al = Math.hypot(ax, ay) || 1; ax /= al; ay /= al; const px = -ay, py = ax, left = [], right = []; let wMax = 1;
    for (const [h, a, b] of rings) { if (!cam.project(...W(J.at(h)), q)) return; const w = Math.max(Math.hypot(a * ha, b * hb) * q.s, 0.6); wMax = Math.max(wMax, w); left.push([q.x - px * w, q.y - py * w]); right.push([q.x + px * w, q.y + py * w]); }
    const mx = (lo.x + hi.x) / 2, my = (lo.y + hi.y) / 2, g = ctx.createLinearGradient(mx - px * wMax, my - py * wMax, mx + px * wMax, my + py * wMax);
    for (const t of [-0.94, -0.5, 0, 0.5, 0.94]) g.addColorStop((t + 1) / 2, br.shade(L.main, px, py, t, vis, dist));
    const outline = [...left, ...right.reverse()], n = outline.length; ctx.save(); ctx.beginPath();
    for (let i = 0; i < n; i++) { const c = outline[i], d = outline[(i + 1) % n], m = [(c[0] + d[0]) / 2, (c[1] + d[1]) / 2]; if (!i) { const e = outline[n - 1]; ctx.moveTo((c[0] + e[0]) / 2, (c[1] + e[1]) / 2); } ctx.quadraticCurveTo(c[0], c[1], m[0], m[1]); }
    ctx.closePath(); ctx.fillStyle = g; ctx.fill();
    if (scale > 9) {
      ctx.clip();
      const size = h => { let i = 0; while (i < rings.length - 2 && rings[i + 1][0] < h) i++; const t = clamp((h - rings[i][0]) / (rings[i + 1][0] - rings[i][0]), 0, 1); return [lerp(rings[i][1], rings[i + 1][1], t), lerp(rings[i][2], rings[i + 1][2], t)]; };
      const surf = (w, h) => { const [a, b] = size(h), c = J.at(h), s = Math.sin(w) * a, f = Math.cos(w) * b; return W([c[0] + J.right[0] * s + J.fwd[0] * f, c[1] + J.right[1] * s + J.fwd[1] * f, c[2] + J.right[2] * s + J.fwd[2] * f]); };
      const Vr = -(R[0] * cam.F[0] + R[1] * cam.F[1] + R[2] * cam.F[2]), Vf = -(N[0] * cam.F[0] + N[1] * cam.F[1] + N[2] * cam.F[2]), centre = Math.atan2(Vr / 0.19, Vf / 0.12);   // カメラに見えている側の中心
      const patch = (w0, w1, h0, h1, col) => {
        const m = wrapAngle((w0 + w1) / 2 - centre), half = (w1 - w0) / 2, s0 = Math.max(m - half, -1.62), s1 = Math.min(m + half, 1.62); if (s0 >= s1) return;
        const cuts = Math.max(1, Math.ceil((s1 - s0) / 0.7));
        for (let i = 0; i < cuts; i++) {
          const x0 = centre + lerp(s0, s1, i / cuts), x1 = centre + lerp(s0, s1, (i + 1) / cuts) + (i < cuts - 1 ? 0.04 : 0), w = (x0 + x1) / 2, pts = [], sn = Math.sin(w), cs = Math.cos(w);
          for (let j = 0; j <= 4; j++) pts.push(surf(x0, lerp(h0, h1, j / 4))); for (let j = 4; j >= 0; j--) pts.push(surf(x1, lerp(h0, h1, j / 4)));
          br.poly(pts, light.css(col, R[0] * sn + N[0] * cs, R[1] * sn + N[1] * cs, 0.15, vis, dist));
        }
      };
      /** 高さが角度に沿って変わる帯。タスキ掛けに使う。f(w) = その角度での帯の中心の高さ */
      const belt = (w0, w1, f, half, col) => {
        const cuts = 10; for (let i = 0; i < cuts; i++) {
          const x0 = lerp(w0, w1, i / cuts), x1 = lerp(w0, w1, (i + 1) / cuts), w = (x0 + x1) / 2; if (Math.abs(wrapAngle(w - centre)) > 1.62) continue;
          const sn = Math.sin(w), cs = Math.cos(w); br.poly([surf(x0, f(x0) - half), surf(x1 + 0.02, f(x1) - half), surf(x1 + 0.02, f(x1) + half), surf(x0, f(x0) + half)], light.css(col, R[0] * sn + N[0] * cs, R[1] * sn + N[1] * cs, 0.15, vis, dist));
        }
      };
      if (L.pattern === 'stripes') { for (const w of [0.62, 1.42, 2.22]) for (const s of [-1, 1]) patch(s * w - 0.13, s * w + 0.13, -0.06, 0.53, L.sub); }
      else if (L.pattern === 'hoops') { for (const h of [0.02, 0.17, 0.32, 0.47]) patch(-Math.PI, Math.PI - 0.001, h, h + 0.075, L.sub); }
      else if (L.pattern === 'sash') { belt(-1.6, 1.6, w => 0.235 - w * 0.19, 0.058, L.sub); belt(Math.PI - 1.6, Math.PI + 1.6, w => 0.235 + (w - Math.PI) * 0.19, 0.058, L.sub); patch(-Math.PI, Math.PI - 0.001, -0.05, -0.02, L.sub); }   // 右肩から左腰へ。背中も同じ肩からつながる
      else if (L.pattern === 'shoulders') { patch(-Math.PI, Math.PI - 0.001, 0.405, 0.545, L.sub); patch(-Math.PI, Math.PI - 0.001, -0.05, -0.02, L.sub); }
      else if (L.pattern === 'solid') patch(-Math.PI, Math.PI - 0.001, -0.05, -0.025, L.sub);
      else { patch(-Math.PI, Math.PI - 0.001, 0.395, 0.455, L.sub); patch(-Math.PI, Math.PI - 0.001, -0.05, -0.02, L.sub); }
      if (['stripes', 'hoops', 'sash'].includes(L.pattern)) patch(Math.PI - 0.95, Math.PI + 0.95, 0.05, 0.385, L.main);   // 背番号が読めるように、下を地色にする
      patch(-Math.PI, Math.PI - 0.001, 0.525, 0.58, L.trim);  // 襟
      /* 背番号: 背中の面に沿って変形させる */
      const c = {}, r = {}, u = {}, back = surf(Math.PI, 0.22), k = 0.5;
      if (Vf < -0.12 && scale > 14 && cam.project(...back, c) && cam.project(back[0] + R[0] * k, back[1] + R[1] * k, back[2] + R[2] * k, r) && cam.project(back[0] + Uw[0] * k, back[1] + Uw[1] * k, back[2] + Uw[2] * k, u)) {
        const m = 0.0029 / k; ctx.transform((r.x - c.x) * m, (r.y - c.y) * m, -(u.x - c.x) * m, -(u.y - c.y) * m, c.x, c.y);
        ctx.font = '700 100px "Avenir Next Condensed","Bahnschrift","Roboto Condensed","Arial Narrow",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = light.css(L.number, -N[0], -N[1], 0.25, vis, dist, clamp((-Vf - 0.12) * 4, 0, 1)); ctx.fillText(p.number, 0, 4);
      }
    }
    ctx.restore();
  }

  /** 頭: だ円体の表面を 1 ピクセルずつ計算し、向きに応じて髪・目・耳の位置を決める */
  head(br, J, L, F, vis) {
    const { ctx, cam, light } = br, W = F.W, H = J.head, c = {}, R = F.D(J.right), N = F.D(J.fwd), U = F.D(J.up), A = 0.084, B = 0.104, C = 0.126;
    br.tube(...W(J.at(0.50)), ...W(J.at(0.66)), 0.058, 0.052, L.skin, { vis });
    if (L.style === 'long') br.tube(...W([J.at(0.52)[0] - J.fwd[0] * 0.065, J.at(0.52)[1] - J.fwd[1] * 0.065, J.at(0.52)[2]]), ...W([H[0] - J.fwd[0] * 0.05, H[1] - J.fwd[1] * 0.05, H[2]]), 0.045, 0.085, L.hair, { vis, cap: true });
    if (!cam.project(...W([H[0] + J.fwd[0] * 0.015, H[1] + J.fwd[1] * 0.015, H[2]]), c)) return;
    const dR = v => v[0] * cam.R[0] + v[1] * cam.R[1] + v[2] * cam.R[2], dU = v => v[0] * cam.U[0] + v[1] * cam.U[1] + v[2] * cam.U[2], dpr = ctx.getTransform().a || 1;
    const rx = Math.max(Math.hypot(A * dR(R), B * dR(N)) * c.s, 1.3), ry = Math.max(C * c.s, 1.7), px = Math.min(rx * dpr, 58), py = Math.min(ry * dpr, 58), w = Math.ceil(px) * 2 + 4, h = Math.ceil(py) * 2 + 4;
    const roll = Math.atan2(dR(U), dU(U)), cr = Math.cos(roll), sr = Math.sin(roll), X = [0, 1, 2].map(i => cam.R[i] * cr - cam.U[i] * sr), Y = [0, 1, 2].map(i => cam.R[i] * sr + cam.U[i] * cr);
    const img = this.faceCtx.createImageData(w, h), d = img.data, Lc = light.cur, S = Lc.sunDir, lut = light.toneTable(), fog = 1 - Math.exp(-c.d * Lc.fogDen), aa = 1.3 / py, [front, back] = HAIRLINES[L.style], fine = py > 9;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const sx = (i + 0.5 - w / 2) / px, sy = (h / 2 - j - 0.5) / py, q = sx * sx + sy * sy; if (q > (1 + aa) ** 2) continue;
      const k = Math.sqrt(Math.max(0, 1 - q)), n = [0, 1, 2].map(m => X[m] * sx + Y[m] * sy - cam.F[m] * k), r = dot3(n, R), f = dot3(n, N), u = dot3(n, U), ar = Math.abs(r);
      const line = lerp(back, front, smooth(-0.45, 0.42, f)) - 0.10 * smooth(0.45, 0.8, ar) * (f > 0 ? 1 : 0), hair = smooth(line - aa, line + aa, u);
      let shade = 0.62 + 0.38 * smooth(-1.05, -0.35, u), a = L.skin;
      if (fine && f > 0.1 && hair < 1) {                   // 目・眉・口・鼻
        const e = Math.hypot((ar - 0.36) / 0.13, (u - 0.04) / 0.075), brow = Math.max(Math.abs(ar - 0.37) / 0.18, Math.abs(u - 0.20) / 0.035), mouth = Math.max(ar / 0.24, Math.abs(u + 0.50) / 0.035);
        shade *= 1 - 0.80 * (1 - smooth(0.7, 1.2, e)) - 0.55 * (1 - smooth(0.8, 1.2, brow)) - 0.45 * (1 - smooth(0.8, 1.3, mouth)); shade *= 1 + 0.12 * (1 - smooth(0.06, 0.16, ar)) * smooth(-0.32, -0.2, u) * (1 - smooth(0.0, 0.2, u));
      }
      if (ar > 0.6) { const e = Math.hypot((f + 0.06) / 0.19, (u + 0.05) / 0.26); shade *= 1 - 0.28 * smooth(0.45, 0.85, e) * (1 - smooth(1.0, 1.25, e)); }   // 耳の輪郭
      a = hair > 0 ? mix3(a, scale3(L.hair, 0.85 + 0.30 * Math.sin(r * 34 + f * 27) * Math.sin(f * 41 - r * 11)), hair) : a;
      if (L.style === 'band' && u > 0.30 && u < 0.46) { a = L.trim; shade = 1; }
      const nd = Math.max(0, dot3(n, S)) * vis, up = 0.64 + 0.36 * n[2], fl = Lc.night * (1.02 + 0.35 * n[2] - 0.14 * n[1]), o = (j * w + i) * 4;
      for (let ch = 0; ch < 3; ch++) { const v = a[ch] * shade * (Lc.sunCol[ch] * nd + Lc.amb[ch] * up + (1 - n[2]) * [0.05, 0.075, 0.02][ch] * (nd + 0.6) + fl) * (1 - fog) + Lc.fogCol[ch] * fog; d[o + ch] = lut[Math.min(2047, (v / 5 * 2048) | 0)]; }
      d[o + 3] = clamp((1 - Math.sqrt(q)) * py + 0.5, 0, 1) * 255;
    }
    this.faceCtx.clearRect(0, 0, 128, 128); this.faceCtx.putImageData(img, 0, 0);
    const kx = rx / px, ky = ry / py; ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(roll); ctx.imageSmoothingEnabled = true; ctx.drawImage(this.face, 0, 0, w, h, -w / 2 * kx, -h / 2 * ky, w * kx, h * ky); ctx.restore();
  }

  /* ----- 操作中の選手の HUD ----- */
  /** 地面に寝かせた扇形の帯 */
  band(br, x, y, r0, r1, a0, a1, style) {
    const pts = [], n = Math.max(3, Math.ceil(Math.abs(a1 - a0) / 0.13)); for (let i = 0; i <= n; i++) { const t = lerp(a0, a1, i / n); pts.push([x + Math.cos(t) * r1, y + Math.sin(t) * r1, 0.01]); } for (let i = n; i >= 0; i--) { const t = lerp(a0, a1, i / n); pts.push([x + Math.cos(t) * r0, y + Math.sin(t) * r0, 0.01]); }
    br.poly(pts, style);
  }
  /** 足元のリング (4 ステップ) と照準。選手より先に描く */
  drawGroundHud(br, p, time, target) {
    const { ctx } = br, blink = 0.5 + 0.5 * Math.sin(time * 16), q = Math.PI / 2, gap = 0.13;
    br.groundBlob(p.x, p.y, 1, 0, 1.05, 1.05, [[0, 'rgba(6,14,16,.30)'], [0.7, 'rgba(6,14,16,.22)'], [1, 'rgba(6,14,16,0)']]);
    for (let i = 0; i < 4; i++) {
      const a0 = -q - q * i - gap / 2, a1 = a0 - q + gap, on = p.hasBall && i < p.steps, last = i === 3;   // 手前から時計回りに埋まる
      let c = `rgba(${HUD.white},${p.hasBall ? 0.34 : 0.62})`; if (on) c = last ? `rgba(${blink > 0.5 ? HUD.red : HUD.amber},${(0.72 + 0.28 * blink).toFixed(2)})` : `rgba(${i % 2 ? HUD.white : HUD.cyan},.95)`;
      this.band(br, p.x, p.y, on ? (last ? 0.66 : 0.70) : 0.74, on ? (last ? 0.94 : 0.88) : 0.82, a0, a1, c);
    }
    if (target) { const m = target.player; this.band(br, m.x, m.y, 0.68, 0.74, 0, TAU, `rgba(${HUD.cyan},.75)`); }
    if (p.charge && !(p.charge.quiet && p.charge.t < CONFIG.assist.simple.tap)) {   // 照準の矢印 + 緑 → 黄 → 赤のパワー
      const k = p.chargeRatio, c = Math.cos(p.facingAngle), s = Math.sin(p.facingAngle), LEN = 7, at = (f, r, z = 0.01) => [p.x + c * f + s * r, p.y + s * f - c * r, z], a = {}, b = {}, r0 = 1.05, r1 = r0 + LEN, w = f => lerp(0.20, 0.42, (f - r0) / LEN);
      br.poly([at(r0, -w(r0) - 0.05), at(r1, -w(r1) - 0.05), at(r1, w(r1) + 0.05), at(r0, w(r0) + 0.05)], 'rgba(6,12,10,.50)');
      if (br.cam.project(...at(r0, 0), a) && br.cam.project(...at(r1, 0), b)) {
        const g = ctx.createLinearGradient(a.x, a.y, b.x, b.y); g.addColorStop(0, 'rgb(58,206,96)'); g.addColorStop(0.5, 'rgb(250,214,62)'); g.addColorStop(1, 'rgb(240,58,40)');
        const e = r0 + LEN * Math.max(k, 0.03); br.poly([at(r0, -w(r0)), at(e, -w(e)), at(e, w(e)), at(r0, w(r0))], g);
        if (p.charge.ideal != null) { const i = r0 + LEN * p.charge.ideal, good = Math.abs(k - p.charge.ideal) < 0.12; for (const [f, h, c] of [[i - 0.34, i - 0.18, 0], [i + 0.18, i + 0.34, 0]]) br.poly([at(f, -0.78), at(h, -0.78), at(h, 0.78), at(f, 0.78)], good ? `rgba(${HUD.cyan},1)` : 'rgba(255,255,255,.95)'); }   // ちょうどよい強さの目印
        const tip = k >= 1 ? `rgba(${HUD.red},${(0.65 + 0.35 * blink).toFixed(2)})` : 'rgba(255,255,255,.92)'; br.poly([at(r1 + 0.12, -0.85), at(r1 + 1.35, 0), at(r1 + 0.12, 0.85)], tip);
      }
      ctx.setLineDash([5, 7]); ctx.lineWidth = 1.4; ctx.strokeStyle = 'rgba(255,255,255,.40)'; ctx.beginPath(); let open = false; for (let f = r1 + 1.6; f < 46; f += 4) if (br.cam.project(...at(f, 0), a)) { open ? ctx.lineTo(a.x, a.y) : ctx.moveTo(a.x, a.y); open = true; } ctx.stroke(); ctx.setLineDash([]);
    }
  }
  /** スタミナと「次はソロ」の札。最後に重ねて描く */
  drawOverlay(br, p, time) {
    const { ctx, cam } = br, a = {}, b = {}; if (!cam.project(p.x, p.y, 0, a) || !cam.project(p.x, p.y - 0.88, 0, b)) return;
    const w = clamp(a.s * 1.35, 40, 78), h = 4, x = a.x - w / 2; let y = b.y + 7; const k = p.stamina / CONFIG.stamina.max, blink = Math.sin(time * 14) > 0;
    const box = (x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, r) : ctx.rect(x, y, w, h); ctx.fill(); };
    ctx.fillStyle = 'rgba(6,12,10,.62)'; box(x - 1.5, y - 1.5, w + 3, h + 3, 3.5);
    ctx.fillStyle = p.fatigued ? (blink ? 'rgb(255,58,40)' : 'rgba(255,58,40,.40)') : k < 0.35 ? 'rgb(255,170,50)' : 'rgb(150,232,120)'; if (k > 0.01) box(x, y, w * k, h, 2);
    if (p.hasBall && p.lastPlayAction === 'bounce') {
      y += h + 5; ctx.font = '700 10px "Avenir Next","Segoe UI",system-ui,sans-serif'; const t = 'SOLO NEXT', tw = ctx.measureText(t).width + 12; ctx.fillStyle = `rgba(${HUD.amber},.95)`; box(a.x - tw / 2, y, tw, 15, 3); ctx.fillStyle = '#1b1205'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(t, a.x, y + 8);
    }
  }

  /* ----- 個人操作の目印 ----- */
  /** 担当エリアの円と、そこへ向かう足元の矢印。zone = { x, y, d, inside } */
  drawZone(br, p, zone, time) {
    const R = CONFIG.rating.zoneRadius, k = zone.inside ? 0.30 : 0.62; this.band(br, zone.x, zone.y, R - 0.28, R, 0, TAU, `rgba(${HUD.amber},${k})`);
    if (zone.inside) return; const a = Math.atan2(zone.y - p.y, zone.x - p.x), c = Math.cos(a), s = Math.sin(a), slide = (time * 1.6) % 1, at = (f, r) => [p.x + c * f + s * r, p.y + s * f - c * r, 0.01];
    for (let i = 0; i < 3; i++) { const f = 1.7 + (i + slide) * 0.75, o = Math.sin(clamp((i + slide) / 3, 0, 1) * Math.PI); br.poly([at(f, -0.42), at(f + 0.42, 0), at(f, 0.42), at(f + 0.20, 0.42), at(f + 0.62, 0), at(f + 0.20, -0.42)], `rgba(${HUD.amber},${(0.95 * o).toFixed(2)})`); }
  }
  /** 頭上の「パス要求」「シュート要求」の吹き出し */
  drawCall(br, p, time) {
    const { ctx, cam } = br, a = {}; if (!cam.project(p.x, p.y, 2.25, a)) return; const text = p.request.kind === 'pass' ? 'CALL FOR PASS' : 'SHOOT!', col = p.request.kind === 'pass' ? HUD.cyan : HUD.amber, up = Math.abs(Math.sin(time * 6)) * 4;
    ctx.font = '700 13px "Avenir Next Condensed","Bahnschrift","Arial Narrow",system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; const w = ctx.measureText(text).width + 20, h = 24, x = a.x - w / 2, y = a.y - h - 11 - up;
    ctx.fillStyle = `rgba(${col},.96)`; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, 4) : ctx.rect(x, y, w, h); ctx.fill(); ctx.beginPath(); ctx.moveTo(a.x - 6, y + h - 0.5); ctx.lineTo(a.x + 6, y + h - 0.5); ctx.lineTo(a.x, y + h + 7); ctx.fill();
    ctx.fillStyle = '#0d1512'; ctx.fillText(text, a.x, y + h / 2 + 0.5);
  }
  /** ボールが画面の外にあるとき、その方向を画面の端に示す。safe = { l, r, t, b } 文字の表示と重ならない余白 */
  drawBallPointer(br, b, p, safe) {
    const { ctx, cam } = br, dx = b.x - cam.px, dy = b.y - cam.py, dz = b.z - cam.pz, f = dx * cam.F[0] + dy * cam.F[1] + dz * cam.F[2], r = dx * cam.R[0] + dy * cam.R[1], u = dx * cam.U[0] + dy * cam.U[1] + dz * cam.U[2], a = {};
    const L = safe.l, R = cam.W - safe.r, T = safe.t, B = cam.H - safe.b; if (f > 0.6 && cam.project(b.x, b.y, b.z, a) && a.x > L - 30 && a.x < R + 30 && a.y > 10 && a.y < cam.H - 10) return;
    let vx = r, vy = f > 0.6 ? -u : Math.max(Math.abs(r) * 0.4, -f); const n = Math.hypot(vx, vy) || 1; vx /= n; vy /= n; const cx = (L + R) / 2, cy = (T + B) / 2, t = Math.min(Math.abs(vx) > 1e-3 ? (R - L) / 2 / Math.abs(vx) : 1e9, Math.abs(vy) > 1e-3 ? (B - T) / 2 / Math.abs(vy) : 1e9), x = cx + vx * t, y = cy + vy * t, g = Math.atan2(vy, vx);
    ctx.save(); ctx.translate(x, y); ctx.fillStyle = 'rgba(8,14,11,.78)'; ctx.beginPath(); ctx.arc(0, 0, 22, 0, TAU); ctx.fill(); ctx.strokeStyle = `rgba(${HUD.amber},.95)`; ctx.lineWidth = 2; ctx.stroke();
    ctx.save(); ctx.rotate(g); ctx.fillStyle = `rgba(${HUD.amber},1)`; ctx.beginPath(); ctx.moveTo(33, 0); ctx.lineTo(24, -7.5); ctx.lineTo(24, 7.5); ctx.fill(); ctx.restore();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(0, -5, 5, 0, TAU); ctx.fill(); ctx.font = '700 11px "Avenir Next Condensed","Bahnschrift","Arial Narrow",system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(Math.round(Math.hypot(b.x - p.x, b.y - p.y)) + 'm', 0, 9.5); ctx.restore();
  }
}

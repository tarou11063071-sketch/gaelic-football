'use strict';
/* ---------------------------------------------------------------------
   Player  (選手 1 人の移動・スタミナ・保持・アクション)
   描画・音・入力機器には依存しない。外から intent と start〜() を呼んで動かし、
   起きたことは onEvent(種類, 選手, 詳細) で知らせる。CPU AI も同じ入口を使える。
   --------------------------------------------------------------------- */
class Player {
  constructor(o) {
    this.id = o.id; this.team = o.team; this.number = o.number; this.role = o.role;    // role: GK / DF / MF / FW。試合では GK / FB / HB / MF / HF / FF
    this.lookIndex = o.lookIndex || 0;                     // 肌・髪・靴の組み合わせ
    this.radius = CONFIG.player.radius; this.onEvent = null;
    this.judgeTackle = null;                               // (自分, 相手) => 'win' | 'miss' | 'foul'。無ければ必ず成功 (練習モード)
    this.home = { x: o.x, y: o.y };                        // 右へ攻める場合の基準位置
    this.isKeeper = o.role === 'GK'; this.cards = 0; this.cardColor = 'yellow'; this.fouls = 0; this.out = null;   // out = 退場中なら { type, t }
    this.rating = CONFIG.rating.start; this.lastRate = null; // 個人の評価 (6.0〜10.0) と、直前の増減 { key, v, t }
    this.reset(o.x, o.y, o.facingAngle || 0);
  }

  reset(x, y, facingAngle) {
    if (this.ball) this.ball.carriedBy = null;
    this.x = x; this.y = y; this.vx = 0; this.vy = 0; this.facingAngle = facingAngle;
    this.intent = { x: 0, y: 0, dash: false };           // 進みたい向き (長さ 0..1) とダッシュ
    this.lookAt = null;                                    // 立ち止まっているとき、ゆっくり向く先
    this.stamina = CONFIG.stamina.max; this.fatigued = false; this.dashing = false;
    this.ball = null; this.hasBall = false;                // ball = 触れているボール。hasBall = 保持が確定している
    this.steps = 0; this.carryDistance = 0; this.lastPlayAction = null;
    this.action = null; this.charge = null;
    this.stunTimer = 0; this.tackleCooldown = 0; this.catchCooldown = 0;
    this.runPhase = 0; this.grab = null; this.spinX = 0;
    this.placed = null;                                    // 地面に置いたボールの位置。セットプレーで蹴る前だけ入る
    this.protect = null;                                   // タックルされない範囲 { x, y, t }
    this.request = null;                                   // 味方の CPU への要求 { kind: 'pass' | 'shot', t }
    this.target = null; this.thinkTimer = Math.random() * 0.3; this.plan = null; this.holdTime = 0;   // CPU 用: 向かう先、次に考えるまで、予約した動作、保持した時間
  }

  get speed() { return Math.hypot(this.vx, this.vy); }
  get isBusy() { return !!this.action || this.stunTimer > 0; }
  get chargeRatio() { return this.charge ? clamp(this.charge.t / CONFIG.action[this.charge.type].charge, 0, 1) : 0; }
  emit(type, data) { if (this.onEvent) this.onEvent(type, this, data || {}); }

  /* ----- 個人操作 (プレイヤーロック) 用の接続口 ----- */
  /** ボールを持つ味方の CPU に頼む。kind = 'pass' (自分へパス) | 'shot' (シュートを打つ)。判断は AIController が行う */
  callFor(kind) { if (this.ball || this.stunTimer > 0) return false; this.request = { kind, t: CONFIG.action.call.time }; this.emit('call', { kind }); return true; }
  requestPass() { return this.callFor('pass'); }
  requestShot() { return this.callFor('shot'); }
  /** 評価を動かす。key は CONFIG.rating.gain の名前 */
  rate(key, k = 1) {
    const R = CONFIG.rating, v = R.gain[key] * k; this.rating = clamp(this.rating + v, R.min, R.max);
    if (R.names[key]) this.lastRate = { key, v, t: 2.4 };
  }

  /* ----- 1 ステップ進める。opponents = タックルの対象になる相手 ----- */
  step(dt, opponents) {
    this.stunTimer = Math.max(0, this.stunTimer - dt); this.tackleCooldown = Math.max(0, this.tackleCooldown - dt); this.catchCooldown = Math.max(0, this.catchCooldown - dt);
    if (this.charge) this.charge.t += dt;
    if (this.request && ((this.request.t -= dt) <= 0 || this.ball)) this.request = null;
    if (this.lastRate && (this.lastRate.t -= dt) <= 0) this.lastRate = null;
    if (this.protect && ((this.protect.t -= dt) <= 0 || Math.hypot(this.x - this.protect.x, this.y - this.protect.y) > CONFIG.rules.protect.dist)) this.protect = null;
    this.updateAction(dt, opponents);
    if (this.placed) { this.stepPlaced(dt); return; }
    this.move(dt);
    this.updateStamina(dt);
    this.countSteps(dt);
    this.runPhase = (this.runPhase + TAU * this.speed / (1.1 + 0.38 * this.speed) * dt) % TAU;
    if (this.ball) this.carry(dt);
  }

  /** ボールを地面に置いて構える。方向キーでボールの周りを回り、狙いを決める */
  setPlaced(b, angle) {
    this.loseBall(); this.action = null; this.stunTimer = 0; this.ball = b; b.carriedBy = this; this.hasBall = true; this.placed = { x: b.x, y: b.y }; this.facingAngle = angle; this.stepPlaced(0);
  }
  stepPlaced(dt) {
    const I = this.intent, a = this.action, len = Math.hypot(I.x, I.y), back = a && a.launch ? lerp(0.95, 0.42, clamp(a.t / a.dur / CONFIG.action[a.type].contact, 0, 1)) : 0.95;
    if (len > 0.05 && !(a && a.launch)) this.facingAngle = turnTo(this.facingAngle, Math.atan2(I.y, I.x), (this.charge ? CONFIG.player.aimTurnRate * 0.6 : CONFIG.player.aimTurnRate) * dt);
    this.x = this.placed.x - Math.cos(this.facingAngle) * back; this.y = this.placed.y - Math.sin(this.facingAngle) * back; this.vx = this.vy = 0; this.dashing = false; this.updateStamina(dt); this.carry(dt);
  }

  move(dt) {
    const P = CONFIG.player, I = this.intent, a = this.action;
    let ix = I.x, iy = I.y; const len = Math.hypot(ix, iy);
    if (len > 1) { ix /= len; iy /= len; }
    const moving = len > 0.05 && this.stunTimer <= 0, lunging = a && a.type === 'tackle';
    this.dashing = moving && I.dash && !this.fatigued && this.stamina > 0 && !lunging;

    let tx = 0, ty = 0, rate = P.friction;
    if (lunging) {                                         // 踏み込み: 立ったままでも時間内に約 1.6m 進む
      const T = CONFIG.action.tackle, v = Math.max(T.lunge / T.time, a.speed0);
      this.vx = Math.cos(this.facingAngle) * v; this.vy = Math.sin(this.facingAngle) * v;
    } else if (a && a.type === 'dive') { const k = 1 - smooth(0.42, 0.72, a.t / a.dur); this.vx = a.vx * k; this.vy = a.vy * k; }
    else {
      if (moving) {
        let max = this.ball ? (this.dashing ? P.carryDash : P.carryRun) : (this.dashing ? P.dash : P.run);
        if (a && a.type === 'pickup') max *= CONFIG.action.pickup.slow;
        tx = ix * max; ty = iy * max; rate = P.accel;
      }
      const dx = tx - this.vx, dy = ty - this.vy, d = Math.hypot(dx, dy), k = d > rate * dt ? rate * dt / d : 1;
      this.vx += dx * k; this.vy += dy * k;
    }
    this.x += this.vx * dt; this.y += this.vy * dt;

    /* 向き。チャージ中はゆっくり回り、方向キーで照準を細かく合わせられる */
    if (lunging || this.stunTimer > 0 || (a && (a.launch || a.type === 'dive'))) return;
    if (moving) this.facingAngle = turnTo(this.facingAngle, Math.atan2(iy, ix), (this.charge ? P.aimTurnRate : P.turnRate) * dt);
    else if (this.lookAt && !this.charge) { const lx = this.lookAt.x - this.x, ly = this.lookAt.y - this.y; if (lx * lx + ly * ly > 0.3) this.facingAngle = turnTo(this.facingAngle, Math.atan2(ly, lx), P.idleTurnRate * dt); }
  }

  updateStamina(dt) {
    const S = CONFIG.stamina;
    this.stamina = clamp(this.stamina + (this.dashing ? -S.dashCost : this.speed < 0.3 ? S.idleRegen : S.moveRegen) * dt, 0, S.max);
    if (this.stamina < S.tiredBelow) this.fatigued = true; else if (this.stamina >= S.recoverAt) this.fatigued = false;
  }

  /** 保持したまま動いた距離から歩数を数える。ソロとバウンスの最中はボールが手を離れているので数えない */
  countSteps(dt) {
    if (!this.hasBall || (this.action && (this.action.type === 'solo' || this.action.type === 'bounce'))) return;
    this.carryDistance += this.speed * dt; this.steps = Math.floor(this.carryDistance / CONFIG.steps.length + 1e-9);
    if (this.steps > CONFIG.steps.limit) { this.clearSteps(); this.emit('foul', { type: 'overcarry' }); }
  }
  clearSteps() { this.steps = 0; this.carryDistance = 0; }

  /* ----- ボールの保持 ----- */
  canCatch(b) {
    const H = CONFIG.hold;
    return !this.ball && !b.carriedBy && !this.isBusy && this.catchCooldown <= 0 && b.z <= H.maxZ && Math.hypot(b.x - this.x, b.y - this.y) <= H.reach;
  }
  /** 地面のボールは足ですくい上げてから、浮いているボールはそのまま手で取る */
  catchBall(b) {
    const low = b.z < CONFIG.hold.groundZ;
    this.ball = b; b.carriedBy = this; this.grab = { t: 0, x: b.x - this.x, y: b.y - this.y, z: b.z };
    if (low) { this.action = { type: 'pickup', t: 0, dur: CONFIG.action.pickup.time }; this.emit('pickup'); } else this.gain();
  }
  gain() { this.hasBall = true; this.clearSteps(); this.lastPlayAction = null; this.emit('possession'); }
  /** ボールを直接持たせる (配置のリセット用) */
  give(b) { this.placed = null; this.ball = b; b.carriedBy = this; this.grab = null; this.action = null; this.gain(); this.carry(0); }
  loseBall(cooldown) {
    const b = this.ball; if (b) b.carriedBy = null;
    this.ball = null; this.hasBall = false; this.placed = null; this.charge = null; this.grab = null; this.clearSteps(); this.lastPlayAction = null; this.catchCooldown = Math.max(this.catchCooldown, cooldown || 0);
    return b;
  }

  /** 保持中のボールの位置を、動作に合わせて決める */
  carry(dt) {
    const H = CONFIG.hold, A = CONFIG.action, b = this.ball, a = this.action, u = a ? clamp(a.t / a.dur, 0, 1) : 0, r = b.r;
    if (this.placed) { b.x = this.placed.x; b.y = this.placed.y; b.z = r; this.sync(b, 0, 0); return; }
    let f = H.offset, z = H.z, spin = 0;
    if (a && a.type === 'solo') {
      const S = A.solo, c = S.contact;
      if (u < c) { const q = u / c; z = H.z - (H.z - S.lowZ) * q * q; f = H.offset + 0.20 * q; }
      else {                                               // 足元 lowZ → 頂点 topZ → 手元 H.z を通る放物線
        const q = (u - c) / (1 - c), up = S.topZ - S.lowZ, g = H.z - S.lowZ, k = 2 * up - g + 2 * Math.sqrt(up * (up - g));
        z = S.lowZ + (g + k) * q - k * q * q; f = H.offset + 0.20 * (1 - q); spin = 26;
      }
    } else if (a && a.type === 'bounce') { const q = Math.abs(u * 2 - 1); z = r + (H.z - r) * (u < 0.5 ? 1 - (1 - q) ** 2 : 1 - (1 - q) ** 1.6); f = H.offset + 0.12 * (1 - q); spin = u < 0.5 ? 0 : -14; }
    else if (a && a.type === 'pickup') {
      const q = smooth(0.35, 1, u), n = smooth(0, 0.4, u), fx = Math.cos(this.facingAngle), fy = Math.sin(this.facingAngle), G = this.grab;   // 足元へ寄せてから、すくい上げる
      b.x = this.x + lerp(G.x, fx * lerp(0.42, H.offset, q), n); b.y = this.y + lerp(G.y, fy * lerp(0.42, H.offset, q), n); b.z = lerp(G.z, H.z, q);
      this.sync(b, 20 * q, dt); if (u >= 1) this.grab = null; return;
    } else if (a && a.launch) { const q = clamp(u / A[a.type].contact, 0, 1); z = lerp(H.z, 0.34, q * q); f = lerp(H.offset, 0.55, q); }
    let x = this.x + Math.cos(this.facingAngle) * f, y = this.y + Math.sin(this.facingAngle) * f;
    if (this.grab) {                                       // 捕った位置から手元まで短く引き寄せる
      const G = this.grab; G.t += dt; const k = smooth(0, H.blend, G.t);
      x = lerp(this.x + G.x, x, k); y = lerp(this.y + G.y, y, k); z = lerp(G.z, z, k); if (k >= 1) this.grab = null;
    }
    b.x = x; b.y = y; b.z = z; this.sync(b, spin, dt);
  }
  sync(b, spin, dt) {
    b.vx = this.vx; b.vy = this.vy; b.vz = 0; b.onGround = false;
    b.wx = Math.sin(this.facingAngle) * spin; b.wy = -Math.cos(this.facingAngle) * spin; b.wz = 0; if (spin && dt) b.spin(dt);
  }

  /* ----- アクションの開始。できない状態なら false を返す ----- */
  startSolo() {
    if (!this.hasBall || this.placed || this.isBusy || this.charge) return false;
    this.action = { type: 'solo', t: 0, dur: CONFIG.action.solo.time }; return true;
  }
  startBounce() {
    if (!this.hasBall || this.placed || this.isBusy || this.charge) return false;
    const foul = this.lastPlayAction === 'bounce';
    this.action = { type: 'bounce', t: 0, dur: CONFIG.action.bounce.time, foul };
    if (foul) this.emit('foul', { type: 'doubleBounce' });
    return true;
  }
  /** ハンドパスの相手: 正面 ±35 度、3〜18m のうち最も角度が近い味方 */
  passTarget(mates) {
    const A = CONFIG.action.handpass; let best = null;
    for (const m of mates) {
      if (m === this) continue;
      const dx = m.x - this.x, dy = m.y - this.y, dist = Math.hypot(dx, dy), off = wrapAngle(Math.atan2(dy, dx) - this.facingAngle);
      if (dist < A.assistMin || dist > A.assistMax || Math.abs(off) > A.assistAngle * Math.PI / 180) continue;
      if (!best || Math.abs(off) < Math.abs(best.off)) best = { player: m, off, dist };
    }
    return best;
  }
  /** aim = { player, dir, dist } を渡すと、その向きへ正確に出す (CPU 用) */
  startHandpass(mates, aim) {
    if (!this.hasBall || this.placed || this.isBusy || this.charge) return false;
    const A = CONFIG.action.handpass, t = aim || this.passTarget(mates), dir = aim ? aim.dir : this.facingAngle + (t ? t.off * A.assist : 0);
    const v = t ? lerp(A.vMin, A.vMax, clamp((t.dist - A.assistMin) / (A.assistMax - A.assistMin), 0, 1)) : (A.vMin + A.vMax) / 2;
    const b = this.loseBall(CONFIG.action.regrab.pass);
    this.action = { type: 'handpass', t: 0, dur: A.time };
    b.release({ vx: Math.cos(dir) * v, vy: Math.sin(dir) * v, vz: A.vz, wx: 0, wy: 0, wz: 0 });
    this.emit('handpass', { dir, speed: v, target: t && t.player }); return true;
  }
  /** type = 'kick' (低弾道) | 'high' (ハイシュート) */
  startCharge(type) { if (!this.hasBall || this.isBusy || this.charge) return false; this.charge = { type, t: 0 }; return true; }
  /** launch を渡すと、その速度で蹴る (操作の補助用)。無ければ、向きとためた強さから決める */
  releaseCharge(launch) {
    if (!this.charge) return false;
    const { type } = this.charge, ratio = this.chargeRatio; this.charge = null;
    if (!this.hasBall || this.isBusy) return false;
    const A = CONFIG.action[type], c = Math.cos(this.facingAngle), s = Math.sin(this.facingAngle), v = A.v0 + A.v1 * ratio;
    this.action = { type, t: 0, dur: A.time, ratio, launch: launch || { vx: c * v, vy: s * v, vz: A.vz0 + A.vz1 * ratio, wx: s * A.spin, wy: -c * A.spin, wz: 0 } };   // spin はバックスピン
    return true;
  }
  /** 蹴り出しの速度を直接決めて蹴る (CPU とアシスト付きキックアウト用) */
  startKick(type, launch, ratio) {
    this.charge = null; if (!this.hasBall || this.isBusy) return false;
    this.facingAngle = Math.atan2(launch.vy, launch.vx); this.action = { type, t: 0, dur: CONFIG.action[type].time, ratio, launch }; return true;
  }
  /** 横っ飛びで体を倒す角度 (rad)。低いボールほど水平に近い */
  static diveAngle(z) { return Math.acos(clamp((z - 0.35) / 2.0, 0.12, 0.92)); }
  /** 横っ飛び。(vx, vy) へ跳び、z の高さへ手を伸ばす */
  startDive(vx, vy, z) {
    if (this.ball || this.isBusy) return false;
    const right = vx * Math.sin(this.facingAngle) - vy * Math.cos(this.facingAngle);
    this.action = { type: 'dive', t: 0, dur: CONFIG.action.dive.time, vx, vy, z, s: right >= 0 ? 1 : -1 }; this.emit('lunge'); return true;
  }
  startTackle() {
    if (this.ball || this.isBusy || this.tackleCooldown > 0) return false;
    const T = CONFIG.action.tackle;
    this.tackleCooldown = T.cooldown; this.action = { type: 'tackle', t: 0, dur: T.time, speed0: this.speed, hit: false }; this.emit('lunge'); return true;
  }

  updateAction(dt, opponents) {
    const a = this.action; if (!a) return;
    const u0 = a.t / a.dur; a.t += dt; const u = a.t / a.dur, A = CONFIG.action, passed = k => u0 < k && u >= k;
    if (a.type === 'solo') { if (passed(A.solo.contact)) this.emit('touch', { type: 'solo' }); }
    else if (a.type === 'bounce') { if (passed(0.5)) this.emit('touch', { type: 'bounce' }); }
    else if (a.type === 'tackle') { if (!a.hit) this.tryTackle(a, opponents || []); }
    else if (a.launch && passed(A[a.type].contact) && this.ball) {
      this.carry(0); const b = this.loseBall(A.regrab.kick); b.release(a.launch);
      this.emit('kick', { type: a.type, ratio: a.ratio, launch: a.launch });
    }
    if (u < 1) return;
    this.action = null;
    if (a.type === 'pickup' && this.ball) { this.gain(); this.grab = null; }
    else if (a.type === 'solo') { this.clearSteps(); this.lastPlayAction = 'solo'; }
    else if (a.type === 'bounce' && !a.foul) { this.clearSteps(); this.lastPlayAction = 'bounce'; }
  }

  tryTackle(a, opponents) {
    const T = CONFIG.action.tackle, fx = Math.cos(this.facingAngle), fy = Math.sin(this.facingAngle);
    for (const o of opponents) {
      if (!o.ball) continue;
      const dx = o.x - this.x, dy = o.y - this.y, d = Math.hypot(dx, dy);
      if (d > T.reach || dx * fx + dy * fy < T.cone * d) continue;
      a.hit = true;
      const verdict = this.judgeTackle ? this.judgeTackle(this, o) : 'win'; if (verdict === 'miss') return;
      if (verdict === 'foul') { o.vx += fx * 2.4; o.vy += fy * 2.4; o.stunTimer = CONFIG.action.tackle.stun; this.emit('foul', { type: 'tackle', victim: o }); return; }
      const dir = this.facingAngle + (Math.random() * 2 - 1) * T.spread * Math.PI / 180, v = lerp(T.vMin, T.vMax, Math.random()), b = o.loseBall(CONFIG.action.regrab.tackled);
      o.action = null; o.stunTimer = T.stun; o.vx += fx * 2.4; o.vy += fy * 2.4;
      this.catchCooldown = CONFIG.action.regrab.tackler;
      b.release({ vx: Math.cos(dir) * v, vy: Math.sin(dir) * v, vz: T.vz, wx: Math.random() * 20 - 10, wy: Math.random() * 20 - 10, wz: 0 });
      this.emit('tackle', { victim: o }); return;
    }
  }

  /* ----- ぶつかり合い ----- */
  static separate(players) {
    for (let i = 0; i < players.length; i++) for (let j = i + 1; j < players.length; j++) {
      const a = players[i], b = players[j], dx = b.x - a.x, dy = b.y - a.y, R = a.radius + b.radius;
      if (dx >= R || dx <= -R || dy >= R || dy <= -R) continue;
      const d = Math.hypot(dx, dy); if (d >= R || a.placed || b.placed) continue;
      const nx = d > 1e-4 ? dx / d : 1, ny = d > 1e-4 ? dy / d : 0, push = (R - d) / 2, vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
      if (vn < 0) { a.vx += nx * vn * 0.5; a.vy += ny * vn * 0.5; b.vx -= nx * vn * 0.5; b.vy -= ny * vn * 0.5; }
    }
  }
  /** ピッチの外周・ゴールの枠とネット・立っている人をすり抜けない。posts = [{x, y, r}] */
  constrain(posts) {
    const P = CONFIG.pitch, L = CONFIG.player, G = CONFIG.goal, r = this.radius, s = Math.sign(this.x) || 1, X = this.x * s - P.hx, hw = G.width / 2, back = G.netBottom + r, side = hw + r;
    this.x = clamp(this.x, -P.hx - L.limitX - r, P.hx + L.limitX + r); this.y = clamp(this.y, -P.hy - L.limitY, P.hy + L.limitY);
    if (X > 0 && X < back && Math.abs(this.y) < side) {
      if (X < 0.95 && Math.abs(this.y) < hw - 0.05) { this.x = s * (P.hx + Math.min(X, 0.8)); this.y = clamp(this.y, r - hw, hw - r); }   // ゴールの口からは少しだけ入れる
      else if (back - X < side - Math.abs(this.y)) this.x = s * (P.hx + back); else this.y = Math.sign(this.y) * side;
    }
    for (const c of posts) { const dx = this.x - c.x, dy = this.y - c.y, d = Math.hypot(dx, dy), R = r * 0.8 + c.r; if (d < R && d > 1e-4) { this.x = c.x + dx / d * R; this.y = c.y + dy / d * R; } }
  }
}

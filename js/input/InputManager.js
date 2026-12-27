'use strict';
/* ---------------------------------------------------------------------
   InputManager  (キーボード入力)
   物理キーの状態を CONFIG.keys の「動作名」に読み替える。
     isDown(name)      押されている間 true
     pressed(name)     押した瞬間のフレームだけ true
     released(name)    離した瞬間のフレームだけ true
     holdTime(name)    押し続けている秒数
   pressed / released は endFrame() で消える。
   --------------------------------------------------------------------- */
class InputManager {
  constructor(target = window) {
    this.enabled = false;                                  // true の間だけ、ゲームのキーをブラウザの既定動作から切り離す
    this.names = {}; for (const [name, codes] of Object.entries(CONFIG.keys)) for (const c of codes) (this.names[c] = this.names[c] || []).push(name);
    this.codes = new Set(); this.held = new Map(); this.down = new Set(); this.up = new Set();
    target.addEventListener('keydown', ev => this.onDown(ev)); target.addEventListener('keyup', ev => this.onUp(ev));
    target.addEventListener('blur', () => this.clear()); document.addEventListener('visibilitychange', () => { if (document.hidden) this.clear(); });
  }

  onDown(ev) {
    const names = this.names[ev.code]; if (!names || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (this.enabled) ev.preventDefault();                 // Tab のフォーカス移動、Space のボタン操作やスクロールを止める
    if (ev.repeat || this.codes.has(ev.code)) return;
    this.codes.add(ev.code);
    for (const n of names) if (!this.held.has(n)) { this.held.set(n, 0); this.down.add(n); }
  }
  onUp(ev) {
    const names = this.names[ev.code]; if (!names) return;
    if (this.enabled) ev.preventDefault();
    this.codes.delete(ev.code);
    for (const n of names) if (this.held.has(n) && !CONFIG.keys[n].some(c => this.codes.has(c))) { this.held.delete(n); this.up.add(n); }
  }
  /** ウィンドウが裏に回ると keyup が届かないので、押しっぱなしを防ぐ */
  clear() { this.codes.clear(); this.held.clear(); this.down.clear(); this.up.clear(); }

  isDown(n) { return this.held.has(n); }
  pressed(n) { return this.down.has(n); }
  released(n) { return this.up.has(n); }
  holdTime(n) { return this.held.get(n) || 0; }

  /** 移動の向き。ピッチの軸にそろえる: 右 = +x, 上 = 奥 (+y) */
  moveVector() {
    const x = this.isDown('right') - this.isDown('left'), y = this.isDown('up') - this.isDown('down'), l = Math.hypot(x, y) || 1;
    return { x: x / l, y: y / l };
  }
  update(dt) { for (const [n, t] of this.held) this.held.set(n, t + dt); }
  endFrame() { this.down.clear(); this.up.clear(); }
}

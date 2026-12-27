'use strict';
/* ---------------------------------------------------------------------
   InputManager  (キーボード入力)
   物理キーの状態を CONFIG.keys の「動作名」に読み替える。
     isDown(name)      押されている間 true
     pressed(name)     押した瞬間のフレームだけ true
     released(name)    離した瞬間のフレームだけ true
     holdTime(name)    押し続けている秒数
   pressed / released は endFrame() で消える。
   割り当てを変えたら rebuild()、画面に出すキーの名前は keyCap(動作名)。
   --------------------------------------------------------------------- */
const DEFAULT_KEYS = JSON.parse(JSON.stringify(CONFIG.keys));
/** KeyboardEvent.code → 画面に出す短い名前 */
function keyLabel(code) {
  const N = { Space: 'Space', Tab: 'Tab', Escape: 'Esc', ShiftLeft: 'Shift', ShiftRight: '右Shift', ControlLeft: 'Ctrl', ControlRight: '右Ctrl', AltLeft: 'Alt', AltRight: '右Alt', Enter: 'Enter', Backspace: 'BS', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Backslash: '\\', IntlRo: '\\', IntlYen: '¥', Backquote: '`' };
  return N[code] || code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'テンキー');
}
/** 動作名 → 今の割り当ての名前 / <kbd> の HTML。案内文に使う */
const keyName = name => keyLabel(CONFIG.keys[name][name === 'switch' && CONFIG.keys.switch.length > 1 ? 1 : 0]), keyCap = name => `<kbd>${keyName(name)}</kbd>`;

class InputManager {
  constructor(target = window) {
    this.enabled = false;                                  // true の間だけ、ゲームのキーをブラウザの既定動作から切り離す
    this.blocked = false;                                  // true の間 (メニュー表示中) は、キーを受け取らない
    this.rebuild();
    this.codes = new Set(); this.held = new Map(); this.down = new Set(); this.up = new Set();
    target.addEventListener('keydown', ev => this.onDown(ev)); target.addEventListener('keyup', ev => this.onUp(ev));
    target.addEventListener('blur', () => this.clear()); document.addEventListener('visibilitychange', () => { if (document.hidden) this.clear(); });
  }

  /** CONFIG.keys から、キー → 動作名の表を作り直す */
  rebuild() { this.names = {}; for (const [name, codes] of Object.entries(CONFIG.keys)) for (const c of codes) (this.names[c] = this.names[c] || []).push(name); }
  /** 保存した割り当て { 動作名: code } を反映する。書かれていない動作は既定のまま */
  static applyKeys(custom) { for (const name of Object.keys(CONFIG.keyNames)) CONFIG.keys[name] = custom[name] ? [custom[name]] : [...DEFAULT_KEYS[name]]; }

  onDown(ev) {
    const names = this.names[ev.code]; if (!names || this.blocked || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (this.enabled) ev.preventDefault();                 // Tab のフォーカス移動、Space のボタン操作やスクロールを止める
    if (ev.repeat || this.codes.has(ev.code)) return;
    this.codes.add(ev.code);
    for (const n of names) if (!this.held.has(n)) { this.held.set(n, 0); this.down.add(n); }
  }
  onUp(ev) {
    const names = this.names[ev.code]; if (!names || this.blocked) return;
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

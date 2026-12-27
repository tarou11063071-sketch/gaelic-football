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
const TOUCH_NAMES = { handpass: 'パス', kick: 'キック', high: 'シュート', solo: 'ソロ', bounce: 'バウンス', tackle: 'タックル', switch: '切替', mark: 'マーク', dash: 'ダッシュ', view: '視点' };
const keyName = name => InputManager.touch && TOUCH_NAMES[name] || keyLabel(CONFIG.keys[name][name === 'switch' && CONFIG.keys.switch.length > 1 ? 1 : 0]), keyCap = name => `<kbd>${keyName(name)}</kbd>`;

class InputManager {
  constructor(target = window) {
    this.enabled = false;                                  // true の間だけ、ゲームのキーをブラウザの既定動作から切り離す
    this.blocked = false;                                  // true の間 (メニュー表示中) は、キーを受け取らない
    this.touchStick = null; this.padStick = null; this.padDown = new Set(); this.padMenu = [];   // スティックの傾き (無ければ null)、ゲームパッドの押されているボタンと、メニュー用に溜めた操作
    this.rebuild();
    this.codes = new Set(); this.held = new Map(); this.down = new Set(); this.up = new Set();
    target.addEventListener('keydown', ev => this.onDown(ev)); target.addEventListener('keyup', ev => this.onUp(ev));
    target.addEventListener('blur', () => this.clear()); document.addEventListener('visibilitychange', () => { if (document.hidden) this.clear(); });
  }

  /** CONFIG.keys から、キー → 動作名の表を作り直す */
  rebuild() { this.names = {}; for (const [name, codes] of Object.entries(CONFIG.keys)) for (const c of codes) (this.names[c] = this.names[c] || []).push(name); for (const n of Object.keys(CONFIG.keys)) for (const s of ['Pad:', 'Touch:']) this.names[s + n] = [n]; }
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
    for (const n of names) if (this.held.has(n) && ![...CONFIG.keys[n], 'Pad:' + n, 'Touch:' + n].some(c => this.codes.has(c))) { this.held.delete(n); this.up.add(n); }
  }
  /** ウィンドウが裏に回ると keyup が届かないので、押しっぱなしを防ぐ */
  clear() { this.codes.clear(); this.held.clear(); this.down.clear(); this.up.clear(); }
  /** 画面のボタンやゲームパッドからの入力。code = 'Touch:動作名' | 'Pad:動作名' */
  virtual(code, on) { const ev = { code, preventDefault() {} }; if (on) this.onDown(ev); else this.onUp(ev); }
  /** ゲームパッドを読む。毎フレーム 1 回。メニュー表示中は padMenu に溜める */
  poll() {
    const g = navigator.getGamepads ? [...navigator.getGamepads()].find(p => p && p.connected && p.mapping === 'standard') : null; if (!g) { if (this.padDown.size) { for (const i of this.padDown) for (const n of InputManager.pad[i] || []) this.virtual('Pad:' + n, false); this.padDown.clear(); } this.padStick = null; return; }
    const x = g.axes[0] || 0, y = -(g.axes[1] || 0), l = Math.hypot(x, y), k = l > 0.18 ? Math.min((l - 0.18) / 0.72, 1) / l : 0, dir = l > 0.6 ? Math.abs(x) > Math.abs(y) ? x > 0 ? 'right' : 'left' : y > 0 ? 'up' : 'down' : ''; this.padStick = k ? { x: x * k, y: y * k } : null;
    if (dir !== this.padDir) { this.padDir = dir; if (dir) this.padMenu.push(dir); }
    g.buttons.forEach((b, i) => {
      const on = b.pressed || b.value > 0.5; if (on === this.padDown.has(i)) return; if (on) this.padDown.add(i); else this.padDown.delete(i);
      if (on) { const m = { 0: 'ok', 1: 'back', 9: 'pause', 12: 'up', 13: 'down', 14: 'left', 15: 'right' }[i]; if (m) this.padMenu.push(m); } for (const n of InputManager.pad[i] || []) this.virtual('Pad:' + n, on);
    });
  }

  isDown(n) { return this.held.has(n); }
  pressed(n) { return this.down.has(n); }
  released(n) { return this.up.has(n); }
  holdTime(n) { return this.held.get(n) || 0; }

  /** 移動の向き。ピッチの軸にそろえる: 右 = +x, 上 = 奥 (+y) */
  moveVector() {
    const s = this.touchStick || this.padStick; if (s) return { x: s.x, y: s.y };
    const x = this.isDown('right') - this.isDown('left'), y = this.isDown('up') - this.isDown('down'), l = Math.hypot(x, y) || 1;
    return { x: x / l, y: y / l };
  }
  update(dt) { for (const [n, t] of this.held) this.held.set(n, t + dt); }
  endFrame() { this.down.clear(); this.up.clear(); }
}
/** 指で操作している間 true。案内文のキー名をボタン名に替える */
InputManager.touch = false;
/** ゲームパッドの割り当て。操作方法 (かんたん / くわしい) で切り替える */
InputManager.pad = CONFIG.pad;

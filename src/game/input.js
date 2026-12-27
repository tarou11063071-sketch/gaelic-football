import { KEY_BINDINGS } from '../config.js';

// キー入力を「アクション」に変換する。ゲーム側はキーコードを知らなくてよい。
export class Input {
  #held = new Set();
  #pressed = new Set();
  #actionByCode = new Map();

  constructor(target = window, bindings = KEY_BINDINGS) {
    for (const [action, codes] of Object.entries(bindings)) {
      for (const code of codes) this.#actionByCode.set(code, action);
    }

    target.addEventListener('keydown', (event) => {
      const action = this.#actionByCode.get(event.code);
      // Ctrl+R などのブラウザ操作は奪わない
      if (!action || event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      if (!event.repeat) this.#pressed.add(action);
      this.#held.add(event.code);
    });
    target.addEventListener('keyup', (event) => this.#held.delete(event.code));
    // フォーカスを失うと keyup が届かず、押しっぱなしになるのを防ぐ
    target.addEventListener('blur', () => this.clear());
  }

  isHeld(action) {
    for (const code of this.#held) {
      if (this.#actionByCode.get(code) === action) return true;
    }
    return false;
  }

  // 押された瞬間を1回だけ受け取る
  consumePress(action) {
    return this.#pressed.delete(action);
  }

  // 画面基準の移動量。right: 右が正、forward: 奥が正。長さは最大1。
  getMove() {
    const right = Number(this.isHeld('right')) - Number(this.isHeld('left'));
    const forward = Number(this.isHeld('up')) - Number(this.isHeld('down'));
    const length = Math.hypot(right, forward) || 1;
    return { right: right / length, forward: forward / length };
  }

  clear() {
    this.#held.clear();
    this.#pressed.clear();
  }
}

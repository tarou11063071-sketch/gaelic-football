'use strict';
/* ---------------------------------------------------------------------
   TouchControls  (指での操作: 左側のスティックと、右側の 5 つのボタン)
   ボタンの役目は、ボールを持っているかどうかで入れ替わる。
   入力は InputManager に 'Touch:動作名' として渡すので、ゲーム側はキーボードと区別しない。
   スティックを端まで倒すとダッシュ。
   --------------------------------------------------------------------- */
class TouchControls {
  constructor(engine) {
    this.e = engine; this.root = $('touch'); this.zone = $('touchStick'); this.base = this.zone.querySelector('i'); this.knob = this.base.querySelector('b'); this.id = null; this.buttons = [...this.root.querySelectorAll('button')].map(el => ({ el, name: '', held: null, text: '' }));
    this.zone.addEventListener('pointerdown', ev => { if (this.id !== null) return; ev.preventDefault(); this.id = ev.pointerId; this.zone.setPointerCapture(ev.pointerId); const r = this.zone.getBoundingClientRect(); this.x = clamp(ev.clientX, r.left + 56, r.right - 40); this.y = clamp(ev.clientY, r.top + 40, r.bottom - 56); this.base.style.left = this.x - r.left + 'px'; this.base.style.top = this.y - r.top + 'px'; this.base.classList.add('on'); this.tilt(ev); });
    this.zone.addEventListener('pointermove', ev => { if (ev.pointerId === this.id) this.tilt(ev); });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) this.zone.addEventListener(type, ev => { if (ev.pointerId === this.id) this.centre(); });
    for (const b of this.buttons) {
      b.el.addEventListener('pointerdown', ev => { ev.preventDefault(); if (b.held || !b.name) return; b.el.setPointerCapture(ev.pointerId); b.held = b.name; b.el.classList.add('on'); this.e.input.virtual('Touch:' + b.held, true); });
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) b.el.addEventListener(type, () => this.lift(b));
    }
    this.root.addEventListener('contextmenu', ev => ev.preventDefault());
    addEventListener('pointerdown', ev => { if (ev.pointerType === 'touch') this.use(true); }, { capture: true }); addEventListener('keydown', () => this.use(false)); this.use(!matchMedia('(any-hover: hover)').matches);
  }
  /** 指で触れたらタッチ操作、キーを押したらキーボード操作の表示にする */
  use(v) { if (InputManager.touch === v) return; InputManager.touch = v; $('app').classList.toggle('touch', v); if (!v) this.release(); if (this.e.ui) { this.e.ui.syncKeys(); this.e.ui.layout(); } }
  tilt(ev) {
    const R = 46, dx = ev.clientX - this.x, dy = ev.clientY - this.y, d = Math.hypot(dx, dy), k = Math.min(d, R) / (d || 1), I = this.e.input; this.knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
    I.touchStick = d < 7 ? null : { x: dx * k / R, y: -dy * k / R }; const dash = d > R * 1.12; this.base.classList.toggle('dash', dash); I.virtual('Touch:dash', dash);
  }
  centre() { this.id = null; this.base.classList.remove('on', 'dash'); this.base.style.left = this.base.style.top = ''; this.knob.style.transform = ''; this.e.input.touchStick = null; this.e.input.virtual('Touch:dash', false); }
  lift(b) { if (!b.held) return; this.e.input.virtual('Touch:' + b.held, false); b.held = null; b.el.classList.remove('on'); }
  release() { for (const b of this.buttons) this.lift(b); if (this.id !== null) this.centre(); }

  /** 毎フレーム、ボタンの役目を今の状況に合わせる */
  frame() {
    if (!InputManager.touch) return; const e = this.e, p = e.active; if (e.assist.simple) { const L = e.helper.labels(p); this.assign([L.a ? ['handpass', L.a] : null, ['high', L.b]]); return; }
    const M = e.match, ball = p.hasBall, call = e.canCall, spot = !!p.placed, duel = e.matchMode && M.scripted;
    const mark = e.matchMode && M.offer && M.offer.player === p, go = e.matchMode && M.canGo && M.sp && M.sp.taker === p, set = ball ? [duel ? null : ['handpass', 'パス'], ['kick', 'キック'], ['high', 'シュート'], spot ? go ? ['solo', 'ソロ&ゴー'] : null : ['solo', 'ソロ'], spot ? null : mark ? ['mark', 'マーク'] : ['bounce', 'バウンス']]
      : call ? [['handpass', 'パス要求'], ['tackle', 'タックル'], ['high', 'シュート要求'], null, null] : [duel || e.locked ? null : ['switch', '切替'], ['tackle', p.isKeeper && duel ? '横っ飛び' : 'タックル'], null, null, null];
    this.assign(set);
  }
  assign(set) {
    this.buttons.forEach((b, i) => { const [name, text] = set[i] || ['', '']; if (b.name === name && b.text === text) return; b.name = name; b.text = text; b.el.textContent = text; b.el.hidden = !name && !b.held; });
  }
}

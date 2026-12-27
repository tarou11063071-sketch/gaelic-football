'use strict';
/* ---------------------------------------------------------------------
   UIPanel  (得点・風・テスト用コントロール・通知)
   --------------------------------------------------------------------- */
class UIPanel {
  constructor(engine) {
    this.e = engine; const e = engine;
    document.querySelectorAll('.seg').forEach(seg => seg.addEventListener('click', ev => { const b = ev.target.closest('button'); if (b) e.set(seg.dataset.group, b.dataset.v); }));
    $('panelToggle').addEventListener('click', () => this.togglePanel());
    $('loft').addEventListener('input', ev => e.kicker.setLoft(+ev.target.value)); $('curve').addEventListener('input', ev => e.kicker.setCurve(ev.target.value / 100));
    $('windDir').addEventListener('input', ev => { e.weather.dir = ev.target.value * Math.PI / 180; this.syncWind(); });
    $('spots').addEventListener('click', ev => { const b = ev.target.closest('button'); if (b) e.placeSpot(+b.dataset.d, +b.dataset.a); });
    $('btnSide').addEventListener('click', () => { e.side *= -1; $('btnSide').textContent = '狙うゴール：' + (e.side > 0 ? '右' : '左'); e.placeSpot(e.spot.d, e.spot.a); });
    $('btnPlace').addEventListener('click', () => this.setPlacing(!e.kicker.placing));
    $('btnPreview').addEventListener('click', () => { const v = e.kicker.preview = !e.kicker.preview; $('btnPreview').setAttribute('aria-pressed', v); $('btnPreview').textContent = '弾道予測 ' + (v ? '表示' : '非表示'); });
    $('btnReset').addEventListener('click', () => e.resetBall());
    $('btnSound').addEventListener('click', () => { e.sound.unlock(); e.sound.setMuted(!e.sound.isMuted); this.syncSound(); if (!e.sound.isMuted) e.sound.playSoloBounce(); });
    $('btnDummy').addEventListener('click', () => e.giveToOpponent());
    /* マウスで触ったあとにフォーカスが残ると、Space や Tab が選手操作に届かなくなる */
    $('panel').addEventListener('click', ev => { if (ev.detail > 0) ev.target.blur(); }); $('panel').addEventListener('change', ev => { if (ev.target.type === 'range' && e.playerMode) ev.target.blur(); });
    this.keyEls = [...document.querySelectorAll('#guide [data-act]')].map(el => ({ el, acts: el.dataset.act.split(' '), need: el.dataset.need }));
    if (innerWidth <= 900 || innerHeight <= 520) this.togglePanel();
  }
  togglePanel() { const c = $('panel').classList.toggle('closed'); $('panelToggle').setAttribute('aria-expanded', !c); this.e.resize(); }
  setPlacing(v) { this.e.kicker.placing = v; $('btnPlace').setAttribute('aria-pressed', v); if (v && innerWidth <= 900 && !$('panel').classList.contains('closed')) this.togglePanel(); }
  syncGroup(g, v) { document.querySelectorAll(`.seg[data-group="${g}"] button`).forEach(b => b.setAttribute('aria-pressed', b.dataset.v === v)); }
  syncKick() { const k = this.e.kicker, c = Math.round(k.curve * 100); $('loft').value = k.loft; $('loftOut').textContent = k.loft + '°'; $('curve').value = c; $('curveOut').textContent = c === 0 ? 'なし' : (c > 0 ? '右へ ' : '左へ ') + Math.abs(c) + '%'; }
  syncWind() { const d = Math.round(this.e.weather.dir * 180 / Math.PI) % 360, n = ['右ゴール側へ', '右奥へ', '奥へ', '左奥へ', '左ゴール側へ', '左手前へ', '手前へ', '右手前へ'][Math.round(d / 45) % 8]; $('windDir').value = d; $('windDirOut').textContent = n; }
  syncScore() { const s = this.e.judge.score, f = t => `${t.g}-${String(t.p).padStart(2, '0')}<small>(${t.g * 3 + t.p})</small>`; $('scoreR').innerHTML = f(s[1]); $('scoreL').innerHTML = f(s[-1]); }
  toast(title, sub, color, sec) { const b = $('banner'); b.style.setProperty('--flag', color); b.querySelector('strong').textContent = title; b.querySelector('em').textContent = sub; b.classList.add('show'); this.until = performance.now() + sec * 1000; }
  /** 反則の警告。得点の表示とは別の場所 (画面上部) に出す */
  foulToast(title, sub) { const f = $('foul'); f.querySelector('strong').textContent = title; f.querySelector('em').textContent = sub; f.classList.remove('show'); void f.offsetWidth; f.classList.add('show'); this.foulUntil = performance.now() + 2200; }
  hideFoul() { this.foulUntil = 0; $('foul').classList.remove('show'); }
  syncSound() { const m = this.e.sound.isMuted; $('btnSound').setAttribute('aria-pressed', !m); $('btnSound').textContent = 'サウンド ' + (m ? 'OFF' : 'ON'); }
  /** キーガイドがパネルの真下まで伸びる幅では、その高さのぶんパネルを短くする */
  layout() {
    const s = $('app').style; s.setProperty('--guide-h', '0px'); const g = $('guide').getBoundingClientRect(), p = $('panel').getBoundingClientRect();
    if (g.width > 0 && g.right > p.left) s.setProperty('--guide-h', Math.ceil(g.height) + 8 + 'px');
  }
  syncControl(mode) { $('app').dataset.control = mode; this.layout(); $('btnReset').textContent = mode === 'player' ? '最初の配置へ（R）' : 'やり直す（R）'; }
  /** キーガイド: 押しているキーを光らせ、今は使えない操作を薄くする */
  syncGuide(input, p) {
    for (const k of this.keyEls) {
      k.el.classList.toggle('on', k.acts.some(a => input.isDown(a))); k.el.classList.toggle('off', k.need === 'ball' ? !p.hasBall : k.need === 'free' ? !!p.ball : false);
    }
  }
  hideToast() { $('banner').classList.remove('show'); this.until = 0; }

  frame(cam, weather) {
    const w = weather, fx = Math.cos(w.dir), fy = Math.sin(w.dir), h = Math.hypot(cam.F[0], cam.F[1]) || 1, ax = fx * cam.R[0] + fy * cam.R[1], ay = (fx * cam.F[0] + fy * cam.F[1]) / h;
    $('windArrow').setAttribute('transform', `rotate(${(Math.atan2(-ay, ax) * 180 / Math.PI).toFixed(1)}) scale(${(0.72 + Math.min(w.speed, 16) / 16 * 0.38).toFixed(2)})`);
    const t = (w.speed * w.gust).toFixed(1) + ' m/s'; if (t !== this.ws && (!this.wt || performance.now() - this.wt > 220)) { this.ws = t; this.wt = performance.now(); $('windSpeed').textContent = t; }
    $('windBox').classList.toggle('strong', w.speed > 9);
    if (this.until && performance.now() > this.until) this.hideToast();
    if (this.foulUntil && performance.now() > this.foulUntil) this.hideFoul();
    const s = this.e.kicker.shot; $('readout').classList.toggle('show', !!s);
    if (s) { $('roPower').textContent = s.speed.toFixed(1) + ' m/s'; $('roLoft').textContent = s.loft + '°'; $('roDist').textContent = s.zone.dist.toFixed(1) + ' m'; const z = $('roZone'); z.classList.toggle('two', s.zone.two); z.querySelector('b').textContent = s.zone.two ? '2点（アーク外）' : '1点（アーク内）'; }
  }
}

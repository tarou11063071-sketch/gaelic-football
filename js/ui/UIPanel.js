'use strict';
/* ---------------------------------------------------------------------
   UIPanel  (右上のクイックメニュー・観戦の操作・キーガイド・風・練習の得点と通知)
   --------------------------------------------------------------------- */
class UIPanel {
  constructor(engine) {
    this.e = engine; const e = engine;
    document.querySelectorAll('.seg').forEach(seg => seg.addEventListener('click', ev => { const b = ev.target.closest('button'); if (b) { e.choose(seg.dataset.group, b.dataset.v); if (ev.detail > 0) b.blur(); } }));
    $('panelToggle').addEventListener('click', () => this.togglePanel());
    $('loft').addEventListener('input', ev => e.kicker.setLoft(+ev.target.value)); $('curve').addEventListener('input', ev => e.kicker.setCurve(ev.target.value / 100));
    $('windDir').addEventListener('input', ev => { e.weather.dir = ev.target.value * Math.PI / 180; this.syncWind(); });
    $('spots').addEventListener('click', ev => { const b = ev.target.closest('button'); if (b) e.placeSpot(+b.dataset.d, +b.dataset.a); });
    $('btnSide').addEventListener('click', () => { e.setSide(-e.side); this.syncSide(); e.placeSpot(e.spot.d, e.spot.a); });
    $('btnView').addEventListener('click', () => e.nextView()); $('btnPause').addEventListener('click', () => e.pause(true)); $('btnTake').addEventListener('click', ev => { ev.currentTarget.blur(); e.takeControl(); });
    $('btnPlace').addEventListener('click', () => this.setPlacing(!e.kicker.placing));
    $('btnPreview').addEventListener('click', () => { const v = e.kicker.preview = !e.kicker.preview; $('btnPreview').setAttribute('aria-pressed', v); $('btnPreview').textContent = '弾道予測 ' + (v ? '表示' : '非表示'); });
    $('btnReset').addEventListener('click', () => e.resetBall());
    $('btnSound').addEventListener('click', () => { e.sound.unlock(); e.sound.setMuted(!e.sound.isMuted); e.store.data.audio.muted = e.sound.isMuted; e.store.save(); this.syncSound(); if (!e.sound.isMuted) e.sound.playSoloBounce(); });
    $('btnDummy').addEventListener('click', () => e.giveToOpponent());
    /* マウスで触ったあとにフォーカスが残ると、Space や Tab が選手操作に届かなくなる */
    $('panel').addEventListener('click', ev => { if (ev.detail > 0) ev.target.blur(); }); $('panel').addEventListener('change', ev => { if (ev.target.type === 'range' && e.playerMode) ev.target.blur(); });
    this.keyEls = [...document.querySelectorAll('#guide [data-act]')].map(el => ({ el, acts: el.dataset.act.split(' '), need: el.dataset.need, call: el.dataset.call, label: el.dataset.call && el.querySelector('span'), text: el.dataset.call && el.querySelector('span').textContent }));
    this.safe = { l: 40, r: 40, t: 40, b: 40 }; this.syncKeys();
  }
  /** 割り当てたキーの名前を、画面の案内へ書き込む */
  syncKeys() { document.querySelectorAll('[data-key]').forEach(el => { el.textContent = keyName(el.dataset.key); }); }
  closePanel() { if (!$('panel').classList.contains('closed')) this.togglePanel(); }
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
  syncSide() { $('btnSide').textContent = '狙うゴール：' + (this.e.side > 0 ? '右' : '左'); }
  syncAuto() { $('app').classList.toggle('watching', this.e.autoPlay); this.layout(); }
  syncSound() { const m = this.e.sound.isMuted; $('btnSound').setAttribute('aria-pressed', !m); $('btnSound').textContent = 'サウンド ' + (m ? 'OFF' : 'ON'); }
  /** キーガイド (観戦中は操作バー) がパネルやミニマップの下まで伸びる幅では、その高さのぶん上へずらす */
  layout() {
    const s = $('app').style, set = (k, v) => s.setProperty(k, Math.ceil(v) + 'px'); set('--guide-h', 0); set('--map-b', 0); const g = $(this.e.matchMode && this.e.autoPlay ? 'watchBar' : 'guide').getBoundingClientRect(), p = $('panel').getBoundingClientRect(), m = $('minimap').getBoundingClientRect();
    if (g.width > 0 && g.right > p.left) set('--guide-h', g.height + 8);
    if (g.width > 0 && m.width > 0 && g.right > m.left - 8) set('--map-b', g.height + 8);
    /* 操作案内がミニマップに重なる幅では、左へ寄せる。寄せる幅も無ければ、ミニマップの上へ出す */
    const q = $('minimap').getBoundingClientRect(), cx = parseFloat(s.getPropertyValue('--cx')) || innerWidth / 2, tight = q.width > 0 && cx + Math.min(310, cx - 14) > q.left - 10, shift = tight && q.left > 420;
    s.setProperty('--prompt-x', shift ? q.left / 2 + 'px' : 'var(--cx, 50%)'); s.setProperty('--prompt-w', shift ? q.left - 24 + 'px' : 'calc(var(--cx, 50vw) * 2 - 28px)'); set('--prompt-b', tight && !shift ? innerHeight - q.top + 8 : g.height + 26); this.safe = { l: 44, r: 44, t: innerHeight < 520 ? 60 : 84, b: g.height + (q.width > 0 && innerWidth < 760 ? q.height + 60 : 58) };
    if (InputManager.touch && !this.e.autoPlay) this.safe = { l: 44, r: 44, t: 150, b: innerHeight > innerWidth ? 250 : 60 };
  }
  syncControl(mode) { $('app').dataset.control = mode; const M = this.e.match; $('app').classList.toggle('partial', mode === 'match' && !M.full); $('app').classList.toggle('spot-kicks', mode === 'match' && !!M.scripted); $('tackleName').textContent = M.scripted ? 'GK の横っ飛び' : 'タックル'; this.layout(); $('btnReset').textContent = mode === 'player' ? '最初の配置へ（R）' : 'やり直す（R）'; }
  /** キーガイド: 押しているキーを光らせ、今は使えない操作を薄くする */
  syncGuide(input, p) {
    const call = this.e.canCall; if (this.e.assist.simple) { const L = this.e.helper.labels(p); for (const [k, id] of [['a', 'easyA'], ['b', 'easyB']]) if (this[id] !== L[k]) { this[id] = L[k]; $(id).textContent = L[k]; $(id).parentNode.hidden = !L[k]; } }
    for (const k of this.keyEls) {
      if (k.call && k.asked !== call) { k.asked = call; k.label.textContent = call ? k.call : k.text; }
      k.el.classList.toggle('on', k.acts.some(a => input.isDown(a))); k.el.classList.toggle('off', k.need === 'ball' ? !p.hasBall && !(call && k.call) : k.need === 'free' ? !!p.ball : k.need === 'mark' ? !(this.e.match.offer && this.e.match.offer.player === p) : false);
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

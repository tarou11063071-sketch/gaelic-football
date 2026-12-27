'use strict';
/* ---------------------------------------------------------------------
   MenuUI  (タイトル・モード選択・カスタマイズ・設定・ポーズ・交代・トーナメント表・優勝の画面)
   画面ごとに HTML を作り、#menu に入れる。選んだ値は SettingsStorage に入れてすぐ保存する。
     data-go="画面名"        画面を移る
     data-act="名前"         actions の処理を呼ぶ
     .seg[data-path]         保存する値を選ぶ (例 match.size)
     .seg[data-live]         試合中の値をその場で変える (GameEngine.choose)
   矢印キーで項目を移り、Enter で決定、Esc で戻る。
   --------------------------------------------------------------------- */
const escHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const MENU_LABELS = {
  size: [[7, '7人'], [11, '11人'], [15, '15人']], half: [[1, '1分'], [3, '3分'], [5, '5分'], [10, '10分']],
  difficulty: [['beginner', '初級'], ['club', 'クラブ'], ['county', 'カウンティ'], ['all_ireland', '全アイルランド']], rules: [['2026', '2026年'], ['classic', 'クラシック']], hooter: [['now', '即終了'], ['dead', '止まるまで']],
  weather: [['clear', '晴れ'], ['rain', '雨'], ['fog', '霧'], ['wind', '強風']], time: [['day', '昼'], ['dusk', '夕方'], ['night', 'ナイター']],
  tactic: [['attacking', '攻撃的'], ['balanced', 'バランス'], ['counter', 'カウンター']], awayTactic: [['auto', '自動'], ['attacking', '攻撃的'], ['balanced', 'バランス'], ['counter', 'カウンター']],
  camera: [['broadcast', 'ブロードキャスト'], ['endline', '縦視点'], ['player', '個人カメラ'], ['tactical', '全体戦術']], style: [['team', 'チーム操作'], ['pro', '個人操作'], ['watch', '観戦']], foes: [['none', '相手なし'], ['gk', 'GKのみ'], ['defenders', 'DF 3人とGK']]
};
const ROLE_GROUPS = [['FW', ['HF', 'FF']], ['MF', ['MF']], ['DF', ['FB', 'HB']], ['GK', ['GK']]];

/** ユニフォームの小さな絵。柄の向きは PlayerRenderer と同じ */
function jerseySvg(kit) {
  const id = 'kit' + (jerseySvg.n = (jerseySvg.n || 0) + 1), S = kit.sub, body = 'M18 6 24 4Q30 10 36 4L42 6V52H18Z', rect = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${S}"/>`;
  const art = { solid: rect(18, 50, 24, 2), stripes: rect(20, 0, 4.4, 56) + rect(27.8, 0, 4.4, 56) + rect(35.6, 0, 4.4, 56), hoops: [12, 23, 34, 45].map(y => rect(18, y, 24, 5.5)).join(''), sash: `<path d="M18 7 27 4 42 34V46Z" fill="${S}"/>`, shoulders: rect(18, 0, 24, 17), band: rect(18, 22, 24, 10) }[kit.pattern] || '', arm = kit.pattern === 'shoulders' ? S : kit.main;
  return `<svg class="jersey" viewBox="4 2 52 52" aria-hidden="true"><clipPath id="${id}"><path d="${body}"/></clipPath><path d="M18 6 6 16 11 26 18 21Z M42 6 54 16 49 26 42 21Z" fill="${arm}"/><path d="${body}" fill="${kit.main}"/><g clip-path="url(#${id})">${art}</g><path d="M24 4Q30 10 36 4" fill="none" stroke="${kit.trim || S}" stroke-width="1.8"/><path d="${body} M18 6 6 16 11 26 18 21 M42 6 54 16 49 26 42 21" fill="none" stroke="rgb(0 0 0 / 45%)" stroke-width=".9"/></svg>`;
}

/** カスタマイズ画面の選手。試合と同じ PlayerRenderer で描き、ゆっくり回す */
class KitPreview {
  constructor(engine) {
    this.view = new PlayerRenderer(); this.cam = new Camera(); this.light = new LightingSystem(); this.light.time = 'day'; this.weather = { preset: engine.weather.preset }; this.t = 0;
    this.p = new Player({ id: 'preview', team: 'home', number: 14, role: 'FF', x: 0, y: 0, lookIndex: 2 });
  }
  setKit(kit) { this.p.kit = kit; this.view.refresh(); }
  draw(canvas, dt) {
    const w = canvas.clientWidth, h = canvas.clientHeight, d = Math.min(devicePixelRatio || 1, 2); if (!w || !h) return; if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) { canvas.width = Math.round(w * d); canvas.height = Math.round(h * d); }
    const ctx = canvas.getContext('2d'), C = this.cam, p = this.p, v = 2.6; if (!this.brush || this.brush.ctx !== ctx) this.brush = new Brush(ctx, C, this.light); this.t += dt;
    C.W = w; C.H = h; C.cx = w / 2; C.px = 0; C.py = -7; C.pz = 1.55; C.yaw = 0; C.pitch = -0.093; C.lf = Math.log(Math.min(h * 3.2, w * 5)); C.basis(); this.light.update(0, this.weather, true);
    p.facingAngle = wrapAngle(-Math.PI / 2 + Math.sin(this.t * 0.35) * 0.5 + this.t * 0.55); p.vx = Math.cos(p.facingAngle) * v; p.vy = Math.sin(p.facingAngle) * v; p.runPhase = (p.runPhase + TAU * v / (1.1 + 0.38 * v) * dt) % TAU; this.view.update(p, dt, this.t);
    ctx.setTransform(d, 0, 0, d, 0, 0); ctx.clearRect(0, 0, w, h); const o = {}; if (C.project(0, 0, 0, o)) { const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, 'rgba(2,6,4,.62)'); g.addColorStop(0.5, 'rgba(2,6,4,.36)'); g.addColorStop(1, 'rgba(2,6,4,0)'); ctx.save(); ctx.translate(o.x, o.y); ctx.scale(o.s * 0.62, o.s * 0.15); ctx.fillStyle = g; ctx.fillRect(-1, -1, 2, 2); ctx.restore(); }
    this.view.draw(this.brush, p, null);
  }
}

class MenuUI {
  constructor(engine) {
    this.e = engine; this.store = engine.store; this.teams = engine.teams; this.root = $('menu'); this.screen = null; this.preview = null; this.binding = null; this.confirm = null;
    this.root.addEventListener('click', ev => this.onClick(ev)); this.root.addEventListener('input', ev => this.onInput(ev)); addEventListener('keydown', ev => this.onKey(ev), { capture: true });
  }
  get d() { return this.store.data; }

  /* ----- 画面の切り替え ----- */
  show(name) {
    const focus = this.screen !== name; this.screen = name; this.binding = null; this.confirm = null; const app = $('app'); app.dataset.screen = name; app.classList.add('menu-open'); this.root.hidden = false; this.root.dataset.screen = name; this.root.innerHTML = this[name + 'Html']();
    this.e.input.blocked = true; this.e.input.clear(); if (name === 'custom') { this.preview = this.preview || new KitPreview(this.e); this.preview.setKit(this.teams.custom.kit); } if (name === 'trophy') this.party = null;
    if (focus) { this.root.scrollTop = 0; const f = this.root.querySelector('[data-first]') || this.root.querySelector('button'); if (f) f.focus({ preventScroll: true }); }
  }
  hide() { this.screen = null; delete $('app').dataset.screen; $('app').classList.remove('menu-open'); this.root.hidden = true; this.root.innerHTML = ''; this.e.input.blocked = false; this.e.input.clear(); if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); }
  /** 今の画面を作り直す。選んでいた項目とスクロール位置は残す */
  redraw() {
    const all = () => [...this.root.querySelectorAll('button, input, select')], i = all().indexOf(document.activeElement), top = this.root.scrollTop; this.show(this.screen); this.root.scrollTop = top; if (i >= 0 && all()[i]) all()[i].focus({ preventScroll: true });
  }
  back() {
    if (this.screen === 'title') return; if (this.screen === 'pause') { this.e.pause(false); return; }
    this.show(this.e.frozen ? 'pause' : 'title');
  }

  /* ----- 入力 ----- */
  onKey(ev) {
    if (this.binding) { ev.preventDefault(); ev.stopPropagation(); this.bindKey(ev.code); return; }
    if (ev.code === 'Escape' && !ev.repeat) { ev.preventDefault(); if (this.screen) this.back(); else if (this.e.kicker.drag || this.e.kicker.placing) { this.e.kicker.cancel(); this.e.ui.setPlacing(false); } else this.e.pause(true); return; }
    if (!this.screen) return; const D = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[ev.code], a = document.activeElement; if (!D) return;
    if (a && a.tagName === 'INPUT' && (a.type === 'text' || a.type === 'color' || D[0])) return; ev.preventDefault(); this.move(...D);
  }
  /** ゲームパッド: c = 'up' | 'down' | 'left' | 'right' | 'ok' | 'back' | 'pause' */
  padInput(c) {
    const D = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }[c], a = document.activeElement; if (this.binding) { this.binding = null; this.redraw(); return; }
    if (D && a && a.type === 'range' && D[0]) { a.value = +a.value + D[0] * 0.05; a.dispatchEvent(new Event('input', { bubbles: true })); } else if (D) this.move(...D); else if (c === 'ok') { if (a && this.root.contains(a)) a.click(); } else if (c === 'back' || this.screen === 'pause') this.back();
  }
  /** 矢印キー: その向きで最も近い項目へ移る */
  move(dx, dy) {
    const list = [...this.root.querySelectorAll('button:not([disabled]), input')].filter(el => el.offsetWidth > 0), a = document.activeElement; if (!list.includes(a)) { if (list[0]) list[0].focus(); return; }
    const r = a.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2; let best = null, bs = 1e9;
    for (const el of list) {
      if (el === a) continue; const q = el.getBoundingClientRect(), ox = clamp(cx, q.left, q.right) - cx, oy = clamp(cy, q.top, q.bottom) - cy, gx = q.left + q.width / 2 - cx, gy = q.top + q.height / 2 - cy, along = dx ? gx * dx : gy * dy, off = dx ? Math.abs(oy) : Math.abs(ox); if (along < 4) continue;
      if (dy && (dy > 0 ? q.top < r.bottom - 4 : q.bottom > r.top + 4)) continue; if (dx && (dx > 0 ? q.left < r.right - 4 : q.right > r.left + 4)) continue; const s = along + off * 2.6; if (s < bs) { bs = s; best = el; }
    }
    if (best) { best.focus(); best.scrollIntoView({ block: 'nearest' }); }
  }
  onClick(ev) {
    const b = ev.target.closest('button'); if (!b || b.disabled) return; const seg = b.closest('[data-path], [data-live]'); if (b.dataset.act !== this.confirm) this.confirm = null;
    if (b.dataset.go) { this.show(b.dataset.go); return; }
    if (b.dataset.bind) { this.binding = b.dataset.bind; b.textContent = 'キーを押す'; b.classList.add('wait'); return; }
    if (b.dataset.act) { this.act(b.dataset.act, b); return; }
    if (seg && b.dataset.v !== undefined) { seg.querySelectorAll('button').forEach(o => o.setAttribute('aria-pressed', o === b)); if (seg.dataset.live) this.live(seg.dataset.live, b.dataset.v); else this.assign(seg.dataset.path, b.dataset.v); }
  }
  onInput(ev) {
    const el = ev.target, path = el.dataset.path; if (!path) return; if (path === 'team.abbr') { const s = TeamBook.abbr(el.value); if (el.value !== s) el.value = s; this.put(path, s || 'JPN'); } else this.put(path, el.type === 'range' ? +el.value : el.type === 'text' ? el.value.slice(0, 16).trim() || 'Japan' : el.value);
    if (path === 'audio.volume') { this.e.sound.unlock(); this.e.sound.setVolume(this.d.audio.volume); this.e.sound.setMuted(this.d.audio.muted = this.d.audio.volume === 0); this.e.ui.syncSound(); const o = this.root.querySelector('[data-out="volume"]'); if (o) o.textContent = Math.round(this.d.audio.volume * 100) + '%'; } else if (path.startsWith('team.')) this.teamChanged();
  }
  value(path) { return path.split('.').reduce((o, k) => o[k], this.d); }
  put(path, v) { const [a, b] = path.split('.'); this.d[a][b] = v; this.store.save(); }
  /** 保存する値を選んだ。元の値と同じ型にそろえる */
  assign(path, v) {
    const old = this.value(path); this.put(path, typeof old === 'number' ? +v : typeof old === 'boolean' ? v === 'true' : v);
    const M = this.d.match, T = this.d.team; if (path === 'match.home' || path === 'team.tactic') { if (M.home === 'CUSTOM') M.tactic = T.tactic; } if (path === 'match.away' || path === 'team.tactic') { if (M.away === 'CUSTOM') M.awayTactic = T.tactic; }   // カスタムチームは、自分の戦術プリセットで始める
    if (path.startsWith('team.')) this.teamChanged(); if (path === 'match.size') { this.d.match.number = Math.min(this.d.match.number, this.d.match.size); this.redraw(); } else if (['match.style', 'match.home', 'match.away', 'shootout.away', 'match.number'].includes(path)) this.redraw();
    if (path === 'assist.simple') { this.e.syncAssist(); this.redraw(); }
    if (path === 'match.time' || path === 'match.weather') this.e.set(path.slice(6), this.value(path));                   // 背景の試合にもすぐ反映して、見た目を確かめられるようにする
  }
  /** ポーズ中に選んだ */
  live(group, v) {
    if (group === 'number') { this.d.match.number = +v; this.store.save(); this.e.setStyle('pro', +v); this.redraw(); return; }
    if (group === 'style') { this.e.setStyle(v, v === 'pro' && this.e.style !== 'team' ? this.d.match.number : 0); if (this.e.session === 'quick') { this.d.match.style = v; this.d.match.number = this.e.lockNumber; this.store.save(); } this.redraw(); return; }
    this.e.choose(group, v);
  }
  teamChanged() {
    const c = this.teams.custom; if (this.preview) this.preview.setKit(c.kit); const n = this.root.querySelector('[data-out="team"]'); if (n) n.innerHTML = `${escHtml(c.name)} <small>${c.abbr}</small>`;
    this.root.querySelectorAll('[data-pattern]').forEach(el => { el.innerHTML = jerseySvg({ ...c.kit, pattern: el.dataset.pattern }) + `<span>${KIT_PATTERNS[el.dataset.pattern]}</span>`; }); this.root.querySelectorAll('input[type=color]').forEach(el => { el.value = this.value(el.dataset.path); });
  }
  bindKey(code) {
    const name = this.binding, fixed = ['up', 'down', 'left', 'right'].flatMap(k => CONFIG.keys[k]); this.binding = null; if (code === 'Escape') { this.redraw(); return; }
    if (fixed.includes(code) || /^(Meta|OS|F\d|Lang|Convert|NonConvert|KanaMode|CapsLock)/.test(code)) { this.redraw(); this.note(`${keyLabel(code)} は割り当てられません`); return; }
    const K = this.d.keys, other = Object.keys(CONFIG.keyNames).find(k => k !== name && CONFIG.keys[k].includes(code)), old = CONFIG.keys[name][name === 'switch' && CONFIG.keys.switch.length > 1 ? 1 : 0]; K[name] = code; if (other) K[other] = old; this.applyKeys(); this.redraw(); if (other) this.note(`「${CONFIG.keyNames[other]}」と入れ替えました`);
  }
  applyKeys() { InputManager.applyKeys(this.d.keys); this.e.input.rebuild(); this.e.ui.syncKeys(); this.store.save(); }
  note(text) { const n = this.root.querySelector('.note'); if (n) n.textContent = text; }

  /** ボタンの処理 */
  act(name, b) {
    const e = this.e, sure = text => { if (this.confirm === name) return true; this.confirm = name; b.textContent = text; b.classList.add('sure'); return false; };
    if (name === 'back') this.back();
    else if (name === 'startQuick') e.startQuick();
    else if (name === 'startShootout') e.startShootout({ home: this.d.match.home, away: this.d.shootout.away, difficulty: this.d.shootout.difficulty });
    else if (name === 'startTraining') e.startTraining({ drill: this.d.training.drill, foes: this.d.training.foes });
    else if (name === 'createCup') { e.cup.create(this.d.match.home, this.d.match); this.show('cup'); }
    else if (name === 'playCup') e.startCupMatch();
    else if (name === 'restCup') { e.cup.simulateRest(); this.show('cup'); }
    else if (name === 'dropCup') { if (sure('もう一度押すと、今の大会を消します')) { e.cup.abandon(); this.show('cup'); } }
    else if (name === 'newCup') { e.cup.abandon(); this.show('cup'); }
    else if (name === 'resume') e.pause(false);
    else if (name === 'restart') { if (sure('もう一度押すと、最初からやり直します')) { e.frozen = false; this.hide(); if (e.matchMode) e.match.start(); else e.resetBall(); } }
    else if (name === 'quit') { if (e.session === 'lab' || e.session === 'training' || sure(e.session === 'cup' ? 'もう一度押すと、この試合を中断して戻ります' : 'もう一度押すと、試合をやめて戻ります')) { const s = e.session; e.toTitle(); if (s === 'cup') this.show('cup'); else if (s === 'training' || s === 'lab') this.show('training'); } }
    else if (name === 'sub') { const p = e.home.find(q => q.id === b.dataset.id); if (p && e.substitute(p)) this.redraw(); }
    else if (name === 'mute') { e.sound.unlock(); e.sound.setMuted(!e.sound.isMuted); this.d.audio.muted = e.sound.isMuted; this.store.save(); e.ui.syncSound(); this.redraw(); }
    else if (name === 'defaultKeys') { this.d.keys = {}; this.applyKeys(); this.redraw(); this.note('キーを最初の割り当てに戻しました'); }
    else if (name === 'wipe') { if (sure('もう一度押すと、すべて消えます')) { this.store.reset(); this.applyKeys(); e.assist = this.d.assist; e.syncAssist(); e.sound.setVolume(this.d.audio.volume); e.sound.setMuted(false); e.ui.syncSound(); this.redraw(); this.note('保存したデータを消しました'); } }
  }

  /* ----- 部品 ----- */
  seg(path, options, o = {}) { const v = String(o.value !== undefined ? o.value : this.value(path)); return `<div class="seg${o.two ? ' two' : ''}" ${o.live ? `data-live="${path}" data-group="${path}"` : `data-path="${path}"`} role="group" aria-label="${o.label || ''}">${options.map(([k, t]) => `<button type="button" data-v="${k}" aria-pressed="${String(k) === v}">${t}</button>`).join('')}</div>`; }
  row(label, body, hint) { return `<div class="row"><div class="lab"><span>${label}</span>${hint ? `<span>${hint}</span>` : ''}</div>${body}</div>`; }
  opt(label, key, o = {}) { return this.row(label, this.seg(o.live ? key : (o.root || 'match') + '.' + key, MENU_LABELS[o.list || key], { ...o, label }), o.hint); }
  head(title, sub) { return `<header class="mhead"><button type="button" class="ghost" data-act="back">戻る</button><div><h2>${title}</h2><p>${sub}</p></div></header>`; }
  teamPick(path, label) {
    const cur = this.value(path), t = this.teams.get(cur); return `<div class="pick" data-path="${path}" role="group" aria-label="${label}"><div class="pick-head"><span>${label}</span><b>${escHtml(t.name)}</b></div><div class="pick-list">${this.teams.list().map(q => `<button type="button" data-v="${q.id}" aria-pressed="${q.id === cur}" title="${escHtml(q.name)}">${jerseySvg(q.kit)}<span>${q.abbr}</span></button>`).join('')}</div></div>`;
  }
  /** 個人操作のポジションと背番号 */
  numberPick(size, live) {
    const cur = live ? this.e.lockNumber : this.d.match.number, list = FORMATIONS[size]; return `<div class="numbers" ${live ? 'data-live="number"' : 'data-path="match.number"'} role="group" aria-label="操作する選手">${ROLE_GROUPS.map(([g, roles]) => `<div><span>${g}</span>${list.filter(l => roles.includes(l[1])).map(l => `<button type="button" data-v="${l[0]}" aria-pressed="${l[0] === cur}">${l[0]}</button>`).join('')}</div>`).join('')}</div>`;
  }
  styleNote(s) { return { team: this.e.assist.simple ? `ボールに近い味方を操作。${keyName('handpass')} と ${keyName('high')} の 2 つで、攻めも守りもできる` : this.e.hasKeys ? `ボールに近い味方を操作。${keyName('switch')} か Tab で切り替え` : 'ボールに近い味方を操作。「切替」で選手を変える', pro: `選んだ 1 人だけを最後まで操作。味方が持っているときは ${keyName('handpass')} でパス、${keyName('high')} でシュートを要求`, watch: '両チームとも CPU。再生速度・戦術・天候を変えられ、途中から乱入できる' }[s]; }

  /* ----- タイトル ----- */
  titleHtml() {
    const c = this.e.cup, f = c.fixture, R = this.d.records, cup = !c.data ? '8 チームの勝ち抜き戦' : c.data.champion ? '前の大会は終了' : f ? `${CUP_ROUND_NAMES[f.stage]} vs ${this.teams.get(f.foe).abbr} から再開` : '敗退。残りの試合を進める';
    const mode = (go, t, s, first) => `<button type="button" class="mode" data-go="${go}"${first ? ' data-first' : ''}><b>${t}</b><span>${s}</span></button>`;
    return `<div class="scr title"><header><h1><span>GAELIC</span> <span>FOOTBALL</span></h1><p>ゲーリックフットボール</p></header>
      <nav class="modes" aria-label="モード選択">${mode('quick', 'QUICK MATCH', 'チームと条件を選んで 1 試合', true)}${mode('cup', 'CHAMPIONSHIP', cup)}${mode('shootout', 'SHOOTOUT', `11m と 40m を蹴り合う 5 本勝負${R.shootoutBest ? `。ベスト ${R.shootoutBest} 点` : ''}`)}${mode('training', 'TRAINING', '連続ソロ、的当て、キックアウト')}</nav>
      <nav class="sub"><button type="button" data-go="custom">カスタマイズ</button><button type="button" data-go="settings">操作と設定</button><button type="button" data-go="records">記録</button></nav>${this.e.hasKeys ? '<p class="keys"><kbd>矢印</kbd>選ぶ<kbd>Enter</kbd>決定<kbd>Esc</kbd>戻る</p>' : ''}</div>`;
  }

  /* ----- クイックマッチ ----- */
  quickHtml() {
    const m = this.d.match; return `<div class="scr form">${this.head('QUICK MATCH', 'チームと条件を選びます。次に開いたときも同じ設定で始められます')}
      <div class="cols"><section>${this.teamPick('match.home', '自チーム')}${this.teamPick('match.away', '相手チーム')}</section>
      <section>${this.row('操作スタイル', this.seg('match.style', MENU_LABELS.style))}<p class="tip">${this.styleNote(m.style)}</p>${m.style === 'pro' ? this.row('操作する選手', this.numberPick(m.size), `${m.number}番`) : ''}
        ${this.opt('視点', 'camera', { two: true })}<div class="duo">${this.opt('人数', 'size')}${this.opt('前後半の長さ', 'half')}</div>${this.opt('相手の強さ', 'difficulty')}<div class="duo">${this.opt('ルール', 'rules')}${this.opt('時間切れ', 'hooter')}</div></section>
      <section>${this.opt('自チームの戦術', 'tactic')}${this.opt('相手の戦術', 'awayTactic', { hint: '自動は点差で変化' })}${this.opt('天候', 'weather')}${this.opt('時間帯', 'time')}</section></div>
      <footer class="go"><button type="button" class="primary" data-act="startQuick" data-first>試合開始</button></footer></div>`;
  }

  /* ----- 選手権 ----- */
  cupHtml() {
    const c = this.e.cup.data; if (!c) { const m = this.d.match; return `<div class="scr form">${this.head('CHAMPIONSHIP', '8 チームの勝ち抜き戦。準々決勝、準決勝、決勝の 3 試合に勝つと優勝です')}
      <div class="cols two"><section>${this.teamPick('match.home', '出場するチーム')}<p class="tip">カスタムチームで出ると、カウンティの 1 チームと入れ替わります</p></section>
      <section>${this.row('操作スタイル', this.seg('match.style', MENU_LABELS.style))}<p class="tip">${this.styleNote(m.style)}</p>${m.style === 'pro' ? this.row('操作する選手', this.numberPick(m.size), `${m.number}番`) : ''}<div class="duo">${this.opt('人数', 'size')}${this.opt('前後半の長さ', 'half')}</div>${this.opt('相手の強さ', 'difficulty')}<div class="duo">${this.opt('ルール', 'rules')}${this.opt('時間切れ', 'hooter')}</div></section></div>
      <footer class="go"><button type="button" class="primary" data-act="createCup" data-first>組み合わせを決める</button></footer></div>`; }
    const f = this.e.cup.fixture, champ = c.champion && this.teams.get(c.champion), W = { clear: '晴れ', rain: '雨', fog: '霧', wind: '強風' }, D = { day: '昼', dusk: '夕方', night: 'ナイター' };
    const line = (id, s, win, p) => { const t = id && this.teams.get(id); return `<div class="${win ? 'win' : ''}${id === c.team ? ' me' : ''}">${t ? jerseySvg(t.kit) : '<i class="blank"></i>'}<b>${t ? t.abbr : '---'}</b><span>${s ? TournamentManager.text(s) : ''}</span>${p !== undefined ? `<em>P${p}</em>` : ''}</div>`; };
    const tie = m => `<li class="tie${m && !m.r && (m.h === c.team || m.a === c.team) ? ' next' : ''}">${m ? line(m.h, m.r && m.r.h, m.r && m.r.win === 'h', m.r && m.r.pens ? m.r.pens[0] : undefined) + line(m.a, m.r && m.r.a, m.r && m.r.win === 'a', m.r && m.r.pens ? m.r.pens[1] : undefined) : line() + line()}</li>`;
    const status = champ ? `<h3>優勝 ${escHtml(champ.name)}</h3><p>${c.champion === c.team ? 'おめでとうございます。記録に残しました' : `${escHtml(this.teams.get(c.team).name)} は敗退しました`}</p>` : f ? `<h3>${CUP_ROUND_NAMES[f.stage]} ${this.teams.get(c.team).abbr} vs ${this.teams.get(f.foe).abbr}</h3><p>${W[f.weather]}、${D[f.time]}。同点のときは、ペナルティ戦で決めます</p>` : `<h3>${CUP_ROUND_NAMES[c.stage]}</h3><p>${escHtml(this.teams.get(c.team).name)} は敗退しました。残りの試合は自動で進められます</p>`;
    return `<div class="scr form">${this.head('CHAMPIONSHIP', '進行は 1 試合ごとに保存されます')}<div class="bracket">${CUP_ROUNDS.map((t, i) => `<section><h4>${t}<small>${CUP_ROUND_NAMES[i]}</small></h4><ol>${Array.from({ length: 4 >> i }, (_, k) => tie(c.rounds[i] && c.rounds[i][k])).join('')}</ol></section>`).join('')}<section class="champ"><h4>CHAMPION<small>優勝</small></h4><div>${MenuUI.trophySvg()}<b>${champ ? champ.abbr : ''}</b></div></section></div>
      <footer class="go split"><div>${status}</div>${champ ? '<button type="button" class="primary" data-act="newCup" data-first>新しい大会を始める</button>' : f ? '<button type="button" class="ghost" data-act="dropCup">大会をやめる</button><button type="button" class="primary" data-act="playCup" data-first>試合開始</button>' : '<button type="button" class="primary" data-act="restCup" data-first>残りの試合を進める</button>'}</footer></div>`;
  }

  /* ----- シュートアウトとトレーニング ----- */
  shootoutHtml() {
    return `<div class="scr form">${this.head('SHOOTOUT', '両チームが 1 本ずつ交互に蹴る 5 本勝負')}
      <div class="cols two"><section>${this.teamPick('match.home', '自チーム')}${this.teamPick('shootout.away', '相手チーム')}</section>
      <section><table class="rule"><tbody><tr><th>1・3・5 本目</th><td>11m ペナルティ</td><td>ゴール 3 点<br>バーの上 1 点</td></tr><tr><th>2・4 本目</th><td>40m アークの外</td><td>枠を通れば 2 点</td></tr><tr><th>5 本で同点</th><td colspan="2">決着がつくまで 1 本ずつ続ける</td></tr></tbody></table>
      <p class="tip">相手が蹴る番では GK を操作します。キッカーの体の向きを読み、${this.e.hasKeys ? `方向キー + ${keyName(this.e.assist.simple ? 'high' : 'tackle')}` : 'スティックを倒して「横っ飛び」'} で止めてください</p>${this.opt('相手の強さ', 'difficulty', { root: 'shootout' })}<div class="duo">${this.opt('天候', 'weather')}${this.opt('時間帯', 'time')}</div></section></div>
      <footer class="go"><button type="button" class="primary" data-act="startShootout" data-first>キック開始</button></footer></div>`;
  }
  trainingHtml() {
    const R = this.d.records, cur = this.d.training.drill, best = (v, u) => v ? `<em>ベスト ${v}${u}</em>` : '', card = (id, t, s, b) => `<button type="button" class="drill" data-v="${id}" aria-pressed="${id === cur}"><b>${t}</b><span>${s}</span>${b || ''}</button>`;
    return `<div class="scr form">${this.head('TRAINING', '反則や得点のあとも止まらず、すぐ続けられます')}
      <div class="drills" data-path="training.drill" role="group" aria-label="練習の種類">${card('free', 'フリー練習', '味方 3 人と自由に攻める')}${card('combo', '連続ソロ＆バウンス', '反則せずに続けた回数を記録', best(R.comboBest, ' 回'))}${card('target', '2ポイントの的当て', '40m アークの外から 10 本', best(R.targetBest, ' 点'))}${card('kickout', 'ロングキックアウト', '的の近くへ 10 本落とす', best(R.kickoutBest, ' 点'))}${card('dummy', '基本練習', '動かない相手と 5 対 5。操作の確認に')}${card('lab', 'キック実験室', 'マウスや指で引いて、弾道と回転を試す')}</div>
      <div class="cols two"><section>${this.opt('相手', 'foes', { root: 'training', hint: 'フリー・連続・的当てで有効' })}${this.opt('相手の強さ', 'difficulty')}</section><section>${this.opt('天候', 'weather')}${this.opt('時間帯', 'time')}</section></div>
      <footer class="go"><button type="button" class="primary" data-act="startTraining" data-first>練習開始</button></footer></div>`;
  }

  /* ----- カスタマイズと設定 ----- */
  tabs(cur) { return `<nav class="tabs">${[['custom', 'チーム'], ['settings', '操作と設定'], ['records', '記録']].map(([k, t]) => `<button type="button" data-go="${k}"${k === cur ? ' aria-current="page"' : ''}>${t}</button>`).join('')}</nav>`; }
  customHtml() {
    const t = this.d.team, c = this.teams.custom, color = (k, n) => `<label class="color"><span>${n}</span><input type="color" data-path="team.${k}" value="${t[k]}"></label>`;
    return `<div class="scr form">${this.head('CUSTOMISE', '変更はすぐ保存され、クイックマッチ・選手権・シュートアウトで使えます')}${this.tabs('custom')}
      <div class="cols kit"><section class="stage"><canvas id="kitCanvas" aria-label="ユニフォームのプレビュー"></canvas><p data-out="team">${escHtml(c.name)} <small>${c.abbr}</small></p></section>
      <section><div class="duo name">${this.row('チーム名', `<input type="text" data-path="team.name" maxlength="16" value="${escHtml(t.name)}" autocomplete="off" aria-label="チーム名">`)}${this.row('略称（英数字 3 文字）', `<input type="text" data-path="team.abbr" maxlength="3" value="${t.abbr}" autocomplete="off" autocapitalize="characters" aria-label="略称">`)}</div>
        ${this.row('カラー', `<div class="colors">${color('main', 'メイン')}${color('sub', 'サブ')}${color('shorts', 'ショーツ')}</div>`)}
        ${this.row('柄', `<div class="patterns" data-path="team.pattern" role="group" aria-label="柄">${['solid', 'stripes', 'hoops', 'sash', 'shoulders'].map(k => `<button type="button" data-v="${k}" data-pattern="${k}" aria-pressed="${k === t.pattern}">${jerseySvg({ ...c.kit, pattern: k })}<span>${KIT_PATTERNS[k]}</span></button>`).join('')}</div>`)}
        ${this.opt('戦術プリセット', 'tactic', { root: 'team', hint: 'このチームで始めるときに使う' })}</section></div></div>`;
  }
  settingsHtml() {
    const A = this.d.assist, mut = this.e.sound.isMuted, on = [['true', 'ON'], ['false', 'OFF']];
    return `<div class="scr form">${this.head('SETTINGS', '変更はすぐ保存されます')}${this.e.frozen ? '' : this.tabs('settings')}
      <div class="cols two"><section><h3>操作方法</h3>${this.row('ボタンの数', this.seg('assist.simple', [['true', 'かんたん'], ['false', 'くわしい']]), A.simple ? '移動と 2 ボタン' : 'すべてのキー')}<p class="tip">${A.simple && !this.e.hasKeys ? '「パス」は長押しで遠くへ。「シュート」は近くで短く押すとゴール狙い、長く押すとバーの上<br>ボールが無いときは「選手切替」と「タックル」に変わる。タックルは長押しで追いかける<br>ソロ、ダッシュ、蹴る強さは自動。マークは捕ったあと立ち止まる' : A.simple ? `ボールあり: ${keyName('handpass')} パス（長押しで遠くへ）、${keyName('high')} シュート（近くで短く押すとゴール狙い、長く押すとバーの上）<br>ボールなし: ${keyName('handpass')} 選手切替、${keyName('high')} タックル（長押しで追いかける）<br>ソロ、ダッシュ、蹴る強さは自動。マークは捕ったあと立ち止まる` : 'ソロ、バウンス、ダッシュ、キックの種類と強さを自分で操作する'}</p>${A.simple ? '' : this.row('オートソロ', this.seg('assist.autoSolo', on), '4 歩目で自動的にソロ。キック中は踏ん張る') + this.row('キック補助', this.seg('assist.kick', on), '向きと強さを、枠や味方へ寄せる')}${this.row('選手の自動切替', this.seg('assist.autoSwitch', on), '相手に渡ると、近い味方へ')}
        <h3>サウンド</h3><div class="row"><div class="lab"><span>音量</span><output data-out="volume">${Math.round(this.d.audio.volume * 100)}%</output></div><input type="range" min="0" max="1" step="0.05" value="${this.d.audio.volume}" data-path="audio.volume" aria-label="音量"></div><button type="button" class="ghost" data-act="mute">${mut ? '消音を解除する' : '消音にする'}</button>
        <h3>データ</h3><p class="tip">${this.store.persistent ? '設定・チーム・選手権の進行・記録は、このブラウザに保存されます' : 'このブラウザでは保存できないため、閉じると設定が消えます'}</p><button type="button" class="ghost" data-act="wipe">保存したデータをすべて消す</button></section>
      <section><h3>ゲームパッド</h3><p class="tip">つなぐだけで使えます。${A.simple ? '左スティックで移動、A パス / 切替、B シュート / タックル、BACK 視点、START ポーズ' : '左スティックで移動、RT ダッシュ、A パス、B キック、Y シュート、X ソロ / タックル、LT バウンス、LB 切替、RB マーク、BACK 視点、START ポーズ'}</p><h3>キー割り当て</h3><div class="binds">${Object.entries(A.simple ? CONFIG.keyNamesSimple : CONFIG.keyNames).map(([k, n]) => `<div><span>${n}</span><button type="button" data-bind="${k}">${keyName(k)}</button></div>`).join('')}<div><span>移動</span><b>WASD / 矢印</b></div><div><span>ポーズ</span><b>Esc</b></div></div><p class="note" role="status">変えたい操作を選んでから、キーを押してください</p><button type="button" class="ghost" data-act="defaultKeys">最初の割り当てに戻す</button></section></div></div>`;
  }
  recordsHtml() {
    const R = this.d.records, row = (n, v, s) => `<tr><th scope="row">${n}<small>${s}</small></th><td>${v}</td></tr>`;
    return `<div class="scr form">${this.head('RECORDS', 'これまでの最高記録')}${this.tabs('records')}<table class="records"><tbody>${row('選手権の優勝', `${R.cupWins} 回`, R.cupLast ? `最後の優勝: ${escHtml(R.cupLast.team)}（${escHtml(R.cupLast.date)}）` : 'まだ優勝していません')}${row('シュートアウト', `${R.shootoutBest} 点`, `勝利 ${R.shootoutWins} 回`)}${row('連続ソロ＆バウンス', `${R.comboBest} 回`, 'トレーニング')}${row('2ポイントの的当て', `${R.targetBest} 点`, '10 本。満点は 50 点')}${row('ロングキックアウト', `${R.kickoutBest} 点`, '10 本。満点は 50 点')}${row('個人の評価', R.ratingBest ? R.ratingBest.toFixed(1) : '-', '個人操作で試合を終えたとき')}</tbody></table></div>`;
  }

  /* ----- ポーズ ----- */
  pauseHtml() {
    const e = this.e, full = e.matchMode && e.match.full, live = (g, v, o = {}) => this.row(o.label, this.seg(g, MENU_LABELS[g], { live: true, value: v, two: o.two })), quit = { cup: 'トーナメント表へ戻る', training: '練習の選択へ戻る', lab: '練習の選択へ戻る' }[e.session] || 'タイトルへ戻る', left = full ? CONFIG.match.subs - e.match.subs.home : 0;
    return `<div class="scr pause"><section class="pmenu"><h2>PAUSE</h2><button type="button" class="primary" data-act="resume" data-first>再開する</button>${full && !e.autoPlay ? `<button type="button" class="ghost" data-go="subs">選手交代（残り ${left}）</button>` : ''}<button type="button" class="ghost" data-go="settings">操作と設定</button><button type="button" class="ghost" data-act="restart">最初からやり直す</button><button type="button" class="ghost" data-act="quit">${quit}</button></section>
      <section class="popts">${live('camera', e.camera.mode, { label: '視点', two: true })}${full ? live('style', e.style, { label: '操作スタイル' }) + `<p class="tip">${this.styleNote(e.style)}</p>` + (e.style === 'pro' ? this.row('操作する選手', this.numberPick(e.size, true), `${e.lockNumber}番`) : '') : ''}
        ${full ? `<div class="duo">${live('tactic', e.tactic, { label: `${CONFIG.teams.home.abbr} の戦術` })}${e.autoPlay ? live('awayTactic', e.awayTactic, { label: `${CONFIG.teams.away.abbr} の戦術` }) : ''}</div>` : ''}<div class="duo">${live('weather', e.weather.type, { label: '天候' })}${live('time', e.light.time, { label: '時間帯' })}</div>
        <div class="row"><div class="lab"><span>音量</span><output data-out="volume">${Math.round(this.d.audio.volume * 100)}%</output></div><input type="range" min="0" max="1" step="0.05" value="${this.d.audio.volume}" data-path="audio.volume" aria-label="音量"></div></section></div>`;
  }
  subsHtml() {
    const e = this.e, left = CONFIG.match.subs - e.match.subs.home; return `<div class="scr form">${this.head('SUBSTITUTIONS', `下げる選手を選びます。控えの選手が、同じポジションに入ります。残り ${left} 人`)}
      <div class="subs">${[...e.home].sort((a, b) => a.number - b.number).map(p => `<button type="button" data-act="sub" data-id="${p.id}" ${left < 1 || !e.canSubstitute(p) ? 'disabled' : ''}><b>${p.number}</b><span>${BroadcastUI.role(p.role)}</span><i>${p.cards ? '警告あり' : ''}</i><em>評価 ${p.rating.toFixed(1)}</em></button>`).join('')}</div></div>`;
  }

  /* ----- 優勝 ----- */
  trophyHtml() { const c = this.e.cup.data, t = this.teams.get(c.team), m = c.rounds[2][0], home = m.h === c.team; return `<div class="scr trophy"><canvas id="partyCanvas" aria-hidden="true"></canvas><div class="cupbox">${MenuUI.trophySvg()}<h2>ALL-IRELAND CHAMPIONS</h2><p class="who">${jerseySvg(t.kit)}${escHtml(t.name)}</p><p>決勝 ${TournamentManager.text(home ? m.r.h : m.r.a)} 対 ${TournamentManager.text(home ? m.r.a : m.r.h)} ${this.teams.get(home ? m.a : m.h).abbr}${m.r.pens ? '（ペナルティ戦で決着）' : ''}。優勝 ${this.d.records.cupWins} 回目</p><div class="ov-actions"><button type="button" class="primary" data-go="cup" data-first>トーナメント表を見る</button><button type="button" class="ghost" data-go="title">タイトルへ</button></div></div></div>`; }
  static trophySvg() {
    const n = MenuUI.cups = (MenuUI.cups || 0) + 1; return `<svg class="cup" viewBox="0 0 120 130" aria-hidden="true"><defs><linearGradient id="cupA${n}" x1="0" x2="1"><stop offset="0" stop-color="#6f7a78"/><stop offset=".22" stop-color="#f4f7f4"/><stop offset=".48" stop-color="#aeb9b5"/><stop offset=".72" stop-color="#eef2ee"/><stop offset="1" stop-color="#5d6765"/></linearGradient></defs>
      <g fill="none" stroke="url(#cupA${n})" stroke-width="6"><path d="M30 24C6 20 6 58 38 60"/><path d="M90 24c24-4 24 34-8 36"/></g><path d="M26 14h68c0 34-8 56-34 60C34 70 26 48 26 14Z" fill="url(#cupA${n})"/><ellipse cx="60" cy="14" rx="34" ry="6" fill="#dfe6e2"/><ellipse cx="60" cy="14.5" rx="29" ry="4" fill="#4e5856"/><path d="M54 72h12l3 20H51Z" fill="url(#cupA${n})"/><path d="M40 92h40v7H40Z" fill="url(#cupA${n})"/><path d="M34 99h52v20H34Z" fill="#20160e"/><path d="M44 104h32v9H44Z" fill="#e0ab2c"/><path d="M34 34c10 6 42 6 52 0" fill="none" stroke="#7b8683" stroke-width="1.6"/></svg>`;
  }
  /** 紙吹雪 */
  drawParty(c, dt) {
    const w = c.clientWidth, h = c.clientHeight, d = Math.min(devicePixelRatio || 1, 2), k = this.teams.get(this.e.cup.data.team).kit; if (!w) return; if (c.width !== Math.round(w * d)) { c.width = Math.round(w * d); c.height = Math.round(h * d); }
    const col = [k.main, k.sub, '#f39a2b', '#f3efe4'], make = y => ({ x: Math.random() * w, y, v: 70 + Math.random() * 90, s: 5 + Math.random() * 6, a: Math.random() * 6, r: 2 + Math.random() * 4, c: col[Math.random() * 4 | 0] }); this.party = this.party || Array.from({ length: 150 }, () => make(-Math.random() * h));
    const x = c.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); x.clearRect(0, 0, w, h); for (const p of this.party) { p.y += p.v * dt; p.a += p.r * dt; p.x += Math.sin(p.a) * 30 * dt; if (p.y > h + 12) Object.assign(p, make(-12)); x.save(); x.translate(p.x, p.y); x.rotate(p.a * 0.6); x.scale(1, Math.cos(p.a)); x.fillStyle = p.c; x.fillRect(-p.s / 2, -p.s / 3, p.s, p.s * 0.66); x.restore(); }
  }

  /** 毎フレーム。動く絵がある画面だけ描く */
  frame(dt) { if (this.screen === 'custom') { const c = $('kitCanvas'); if (c) this.preview.draw(c, dt); } else if (this.screen === 'trophy') { const c = $('partyCanvas'); if (c) this.drawParty(c, dt); } }
}

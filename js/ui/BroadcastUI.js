'use strict';
/* ---------------------------------------------------------------------
   BroadcastUI  (テレビ中継風の表示)
   スコアボード・時計・カード・得点と反則のバナー・操作の案内・ハーフタイムと試合終了の集計表。
   視点名の表示、個人操作の評価、シュートアウトとトレーニングの記録板もここで描く。
   値はすべて MatchManager から読むだけで、ここでは書き換えない。
   --------------------------------------------------------------------- */
class BroadcastUI {
  constructor(engine) {
    this.e = engine; this.left = 0; this.cache = {}; this.el = {}; const q = id => this.el[id] = $(id);
    for (const id of ['tv', 'tvClock', 'tvHalf', 'tvBanner', 'prompt', 'overlay', 'ovTitle', 'ovSub', 'ovScore', 'ovBody', 'ovAction', 'ovSecond', 'ovNote', 'viewName', 'sideHud']) q(id);
    for (const t of ['home', 'away']) { const row = this.el.tv.querySelector(`[data-team="${t}"]`); this.el[t] = { row, name: row.querySelector('b'), score: row.querySelector('.tv-score'), total: row.querySelector('.tv-total'), cards: row.querySelector('.tv-cards') }; }
    this.el.ovAction.addEventListener('click', ev => { ev.currentTarget.blur(); this.e.cardAction(0); }); this.el.ovSecond.addEventListener('click', ev => { ev.currentTarget.blur(); this.e.cardAction(1); }); this.syncTeams();
  }
  /** 対戦するチームの略称と色を、スコアボードとユニフォームへ反映する */
  syncTeams() {
    for (const t of ['home', 'away']) { const C = CONFIG.teams[t]; this.el[t].row.style.setProperty('--team', C.color); this.el[t].name.textContent = C.abbr; $('app').style.setProperty('--' + t, C.color); }
    document.querySelectorAll('[data-abbr]').forEach(el => { el.textContent = CONFIG.teams[el.dataset.abbr].abbr; }); if (this.e.playerView) this.e.playerView.refresh(); this.refresh();
  }
  /** 値が変わったときだけ書き込む */
  write(key, el, text) { if (this.cache[key] !== text) { this.cache[key] = text; el.textContent = text; } }
  refresh() { this.cache = {}; }
  static clockText(sec) { const s = Math.max(0, Math.floor(sec)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; }

  /* ----- バナー。画面の上からすべり降りる ----- */
  banner(title, sub, kind, sec) {
    const b = this.el.tvBanner; b.dataset.kind = kind || 'info'; b.querySelector('strong').textContent = title; b.querySelector('em').innerHTML = sub || ''; b.classList.remove('show'); void b.offsetWidth; b.classList.add('show'); this.left = sec || 1.6;
  }
  hideBanner() { this.left = 0; this.el.tvBanner.classList.remove('show'); }
  /** セットプレーの操作案内。空文字で消す */
  prompt(html) { if (InputManager.touch) html = html.replaceAll('方向キー', 'スティック'); if (this.cache.prompt === html) return; this.cache.prompt = html; if (html) this.el.prompt.innerHTML = html; this.el.prompt.classList.toggle('show', !!html); }
  /** 視点を切り替えたとき、画面の中央に名前を短く出す */
  viewName(v) { const el = this.el.viewName; el.innerHTML = `<strong>${v.title}</strong><span>${v.name}</span>`; el.classList.remove('show'); void el.offsetWidth; el.classList.add('show'); }
  /** 得点したチームの数字を一瞬強調する */
  bump(team) { const r = this.el[team].row; r.classList.remove('bump'); void r.offsetWidth; r.classList.add('bump'); }

  /* ----- 集計表 ----- */
  showCard(kind, m) {
    const full = kind === 'full', T = CONFIG.teams, h = m.score('home'), a = m.score('away'), E = this.el, win = h.total === a.total ? null : h.total > a.total ? 'home' : 'away', own = m.summary && m.summary();
    E.ovTitle.textContent = own ? own.title : full ? 'FULL TIME' : 'HALF TIME'; E.ovSub.textContent = own ? own.sub : !full ? '前半終了' : win ? `${T[win].name} の勝利` : '引き分け';
    E.ovScore.innerHTML = own && own.big ? `<div class="solo"><span>${own.big}</span></div>` : ['home', 'away'].map(t => `<div style="--team:${T[t].color}"><b>${T[t].abbr}</b><span>${m.scoreText(t)}</span><small>${m.totalText(t)}</small></div>`).join('');
    E.ovBody.innerHTML = (own ? own.rows : this.rows(m)).map(([label, x, y, bar]) => `<tr${bar ? ' class="bar"' : ''}><td>${x}</td><th scope="row">${label}${bar ? `<i style="--p:${bar}%"></i>` : ''}</th><td>${y}</td></tr>`).join('');
    const act = this.e.cardActions(kind); E.ovAction.textContent = act[0].label; E.ovSecond.hidden = !act[1]; if (act[1]) E.ovSecond.textContent = act[1].label; E.overlay.dataset.kind = kind; E.overlay.classList.add('show'); this.cache.note = null;
  }
  /** 表の行: [名前, ホーム, アウェイ, ホームの割合 (棒を付ける行だけ)] */
  rows(m) {
    const h = m.stats.home, a = m.stats.away, sum = h.possession + a.possession, p = sum > 0 ? Math.round(h.possession / sum * 100) : 50;
    return [['ポゼッション率', p + '%', 100 - p + '%', p], ['ゴール（3点）', h.goals, a.goals], ['2ポイント', h.twos, a.twos], ['1ポイント', h.points, a.points], ['シュート', h.shots, a.shots], ['ワイド', h.wides, a.wides], ['ファウル', h.fouls, a.fouls], ['イエローカード', h.yellow, a.yellow], ['ブラックカード', h.black, a.black], ['レッドカード', h.red, a.red], ...(this.e.style === 'pro' ? [[`${this.e.active.number}番の評価`, this.e.active.rating.toFixed(1), '']] : [])];
  }
  hideCard() { this.el.overlay.classList.remove('show'); }

  /* ----- 毎フレーム ----- */
  frame(m, dt) {
    const E = this.el; if (this.left > 0 && (this.left -= dt) <= 0) this.hideBanner();
    for (const t of ['home', 'away']) { this.write(t, E[t].score, m.scoreText(t)); this.write(t + 'T', E[t].total, m.totalText(t)); this.cards(t); }
    const c = m.clockView(); this.write('clock', E.tvClock, c.text); this.write('half', E.tvHalf, c.half); if (this.cache.late !== c.late) { this.cache.late = c.late; E.tv.classList.toggle('late', c.late); }
    if (m.state === 'HALFTIME') this.write('note', E.ovNote, `${Math.max(1, Math.ceil(CONFIG.match.halftime - m.t))} 秒後に自動で始まります`); else if (m.state === 'FULLTIME') this.write('note', E.ovNote, this.e.hasKeys ? `${keyLabel(CONFIG.keys.reset[0])} キーでも選べます` : ''); this.hud(m, dt);
  }
  /** 左の小さな札: 個人操作の評価、またはモードごとの記録 */
  hud(m) {
    const E = this.el.sideHud, own = m.hud && m.hud(); let html = '';
    if (own) html = `<h3>${own.title}</h3>${own.rows.map(([k, v]) => `<p><span>${k}</span><b>${v}</b></p>`).join('')}${own.extra || ''}`;
    else if (this.e.style === 'pro' && m.full) {
      const p = this.e.active, r = p.lastRate, z = this.e.zone, N = CONFIG.rating.names, out = p.out && !this.e.home.includes(p);
      html = `<h3>${p.number} ${BroadcastUI.role(p.role)}</h3><div class="rate" style="--p:${((p.rating - 6) / 4 * 100).toFixed(0)}%"><strong>${p.rating.toFixed(1)}</strong><i></i></div><p class="${r ? r.v > 0 ? 'up' : 'down' : ''}"><span>${r ? N[r.key] : 'マッチレーティング'}</span><b>${r ? (r.v > 0 ? '+' : '') + r.v.toFixed(2) : ''}</b></p><p><span>${out ? 'シンビン' : '担当エリア'}</span><b>${out ? Math.ceil(p.out.t) + '秒' : z ? z.inside ? '中にいる' : Math.round(z.d) + 'm' : '-'}</b></p>`;
    }
    if (this.cache.side !== html) { this.cache.side = html; E.innerHTML = html; E.classList.toggle('show', !!html); }
  }
  static role(r) { return { GK: 'GK（キーパー）', FB: 'DF（フルバック）', HB: 'DF（ハーフバック）', MF: 'MF（ミッドフィールド）', HF: 'FW（ハーフフォワード）', FF: 'FW（フルフォワード）' }[r] || r; }
  /** 警告を受けた選手と、退場中の選手の残り時間 */
  cards(team) {
    const list = [...this.e[team].filter(p => p.cards > 0).map(p => [p.cardColor, p.number, '']), ...this.e.bench.filter(p => p.team === team && p.out).map(p => [p.out.type, p.number, p.out.type === 'black' ? Math.ceil(p.out.t) + '秒' : ''])], key = JSON.stringify(list);
    if (this.cache['c' + team] === key) return; this.cache['c' + team] = key; const N = { yellow: 'イエローカード', black: 'シンビン', red: 'レッドカード' };
    this.el[team].cards.innerHTML = list.map(([type, n, sec]) => `<span class="${type}" title="${N[type]} ${n}番"><i>${n}</i>${sec}</span>`).join('');
  }
}

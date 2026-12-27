'use strict';
/* ---------------------------------------------------------------------
   BroadcastUI  (テレビ中継風の表示)
   スコアボード・時計・カード・得点と反則のバナー・操作の案内・ハーフタイムと試合終了の集計表。
   値はすべて MatchManager から読むだけで、ここでは書き換えない。
   --------------------------------------------------------------------- */
class BroadcastUI {
  constructor(engine) {
    this.e = engine; this.left = 0; this.cache = {}; this.el = {}; const q = id => this.el[id] = $(id);
    for (const id of ['tv', 'tvClock', 'tvHalf', 'tvBanner', 'prompt', 'overlay', 'ovTitle', 'ovSub', 'ovScore', 'ovBody', 'ovAction', 'ovNote']) q(id);
    for (const t of ['home', 'away']) { const row = this.el.tv.querySelector(`[data-team="${t}"]`), C = CONFIG.teams[t]; row.style.setProperty('--team', C.color); row.querySelector('b').textContent = C.abbr; this.el[t] = { row, score: row.querySelector('.tv-score'), total: row.querySelector('.tv-total'), cards: row.querySelector('.tv-cards') }; }
    this.el.ovAction.addEventListener('click', ev => { ev.currentTarget.blur(); const m = this.e.match; if (m.state === 'FULLTIME') m.start(); else m.secondHalf(); });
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
  prompt(html) { if (this.cache.prompt === html) return; this.cache.prompt = html; if (html) this.el.prompt.innerHTML = html; this.el.prompt.classList.toggle('show', !!html); }
  /** 得点したチームの数字を一瞬強調する */
  bump(team) { const r = this.el[team].row; r.classList.remove('bump'); void r.offsetWidth; r.classList.add('bump'); }

  /* ----- 集計表 ----- */
  showCard(kind, m) {
    const full = kind === 'full', T = CONFIG.teams, h = m.score('home'), a = m.score('away'), E = this.el, win = h.total === a.total ? null : h.total > a.total ? 'home' : 'away';
    E.ovTitle.textContent = full ? 'FULL TIME' : 'HALF TIME'; E.ovSub.textContent = !full ? '前半終了' : win ? `${T[win].abbr} の勝利` : '引き分け';
    E.ovScore.innerHTML = ['home', 'away'].map(t => { const s = m.score(t); return `<div style="--team:${T[t].color}"><b>${T[t].abbr}</b><span>${m.scoreText(t)}</span><small>(${s.total})</small></div>`; }).join('');
    E.ovBody.innerHTML = this.rows(m).map(([label, x, y, bar]) => `<tr${bar ? ' class="bar"' : ''}><td>${x}</td><th scope="row">${label}${bar ? `<i style="--p:${bar}%"></i>` : ''}</th><td>${y}</td></tr>`).join('');
    E.ovAction.textContent = full ? '再試合（REMATCH）' : '後半を始める'; E.overlay.dataset.kind = kind; E.overlay.classList.add('show'); this.cache.note = null;
  }
  /** 表の行: [名前, ホーム, アウェイ, ホームの割合 (棒を付ける行だけ)] */
  rows(m) {
    const h = m.stats.home, a = m.stats.away, sum = h.possession + a.possession, p = sum > 0 ? Math.round(h.possession / sum * 100) : 50;
    return [['ポゼッション率', p + '%', 100 - p + '%', p], ['ゴール（3点）', h.goals, a.goals], ['2ポイント', h.twos, a.twos], ['1ポイント', h.points, a.points], ['シュート', h.shots, a.shots], ['ワイド', h.wides, a.wides], ['ファウル', h.fouls, a.fouls], ['イエローカード', h.yellow, a.yellow], ['ブラックカード', h.black, a.black], ['レッドカード', h.red, a.red]];
  }
  hideCard() { this.el.overlay.classList.remove('show'); }

  /* ----- 毎フレーム ----- */
  frame(m, dt) {
    const E = this.el, L = m.halfLength, on = m.rules.on; if (this.left > 0 && (this.left -= dt) <= 0) this.hideBanner();
    for (const t of ['home', 'away']) { this.write(t, E[t].score, m.scoreText(t)); this.write(t + 'T', E[t].total, `(${m.score(t).total})`); this.cards(t); }
    const over = m.timeUp, text = m.state === 'FULLTIME' ? 'FT' : m.state === 'HALFTIME' ? 'HT' : on.countdown ? over ? '+' + BroadcastUI.clockText(m.clock - L) : BroadcastUI.clockText(Math.ceil(L - m.clock)) : BroadcastUI.clockText(m.clock + (m.half - 1) * L);
    this.write('clock', E.tvClock, text); this.write('half', E.tvHalf, m.half === 1 ? '1ST' : '2ND'); const late = over || (on.countdown && L - m.clock <= 10); if (this.cache.late !== late) { this.cache.late = late; E.tv.classList.toggle('late', late); }
    if (m.state === 'HALFTIME') this.write('note', E.ovNote, `${Math.max(1, Math.ceil(CONFIG.match.halftime - m.t))} 秒後に自動で始まります`); else if (m.state === 'FULLTIME') this.write('note', E.ovNote, 'R キーでも始められます');
  }
  /** 警告を受けた選手と、退場中の選手の残り時間 */
  cards(team) {
    const list = [...this.e[team].filter(p => p.cards > 0).map(p => [p.cardColor, p.number, '']), ...this.e.bench.filter(p => p.team === team && p.out).map(p => [p.out.type, p.number, p.out.type === 'black' ? Math.ceil(p.out.t) + '秒' : ''])], key = JSON.stringify(list);
    if (this.cache['c' + team] === key) return; this.cache['c' + team] = key; const N = { yellow: 'イエローカード', black: 'シンビン', red: 'レッドカード' };
    this.el[team].cards.innerHTML = list.map(([type, n, sec]) => `<span class="${type}" title="${N[type]} ${n}番"><i>${n}</i>${sec}</span>`).join('');
  }
}

'use strict';
/* ---------------------------------------------------------------------
   TournamentManager  (オールアイルランド選手権風の 8 チーム勝ち抜き戦)
   準々決勝 → 準決勝 → 決勝。自分以外の試合は、チームの強さから自動で計算する。
   進行は SettingsStorage の data.cup に入れ、1 試合ごとに保存する。画面には触れない。
     cup  = { v, team, cfg, stage, rounds, champion, out }
     試合 = { h, a, r }   r = { h: [ゴール, ポイント], a: [〃], pens: [h, a] | null, win: 'h' | 'a' }
   --------------------------------------------------------------------- */
const CUP_ROUNDS = ['QUARTER-FINALS', 'SEMI-FINALS', 'FINAL'], CUP_ROUND_NAMES = ['準々決勝', '準決勝', '決勝'];

class TournamentManager {
  constructor(store, teams) { this.store = store; this.teams = teams; if (this.data && !TournamentManager.valid(this.data)) this.abandon(); }
  get data() { return this.store.data.cup; }

  /** 保存されていた進行が、今の形で読めるか */
  static valid(c) {
    const ids = new Set([...CONFIG.counties.map(t => t.id), 'CUSTOM']), score = s => Array.isArray(s) && s.length === 2 && s.every(Number.isFinite), match = m => m && ids.has(m.h) && ids.has(m.a) && (!m.r || (score(m.r.h) && score(m.r.a) && ['h', 'a'].includes(m.r.win)));
    if (!c || c.v !== 1 || !ids.has(c.team) || !c.cfg || !Array.isArray(c.rounds) || !(c.stage >= 0 && c.stage <= 2) || c.rounds.length !== c.stage + 1) return false;
    return c.rounds.every((r, i) => Array.isArray(r) && r.length === 4 >> i && r.every(match)) && [7, 11, 15].includes(+c.cfg.size) && !!CONFIG.ai.difficulty[c.cfg.difficulty] && !!CONFIG.rules.presets[c.cfg.rules];
  }

  /** 組み合わせを作る。カスタムチームで出るときは、カウンティの 1 つと入れ替わる */
  create(team, cfg) {
    const ids = CONFIG.counties.map(c => c.id); if (team === 'CUSTOM') ids[Math.floor(Math.random() * ids.length)] = 'CUSTOM'; for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    const first = []; for (let i = 0; i < 8; i += 2) first.push(TournamentManager.tie(ids[i], ids[i + 1]));
    this.store.data.cup = { v: 1, team, cfg: { size: cfg.size, half: cfg.half, difficulty: cfg.difficulty, rules: cfg.rules, hooter: cfg.hooter, style: cfg.style, number: cfg.number }, stage: 0, rounds: [first], champion: null, out: false }; this.store.save(true); return this.data;
  }
  static tie(h, a) { const pick = l => l[Math.floor(Math.random() * l.length)]; return { h, a, weather: pick(['clear', 'clear', 'clear', 'rain', 'wind', 'fog']), time: pick(['day', 'day', 'dusk', 'night']), r: null }; }
  abandon() { this.store.data.cup = null; this.store.save(true); }

  /** 自分の次の試合 { foe, weather, time, stage }。無ければ null */
  get fixture() {
    const c = this.data; if (!c || c.out || c.champion) return null; const m = c.rounds[c.stage].find(t => !t.r && (t.h === c.team || t.a === c.team));
    return m ? { foe: m.h === c.team ? m.a : m.h, weather: m.weather || 'clear', time: m.time || 'day', stage: c.stage } : null;
  }

  /** 自分の試合の結果を記録し、同じ回戦のほかの試合も終わらせる。own, foe = [ゴール, ポイント]、pens = [自分, 相手] | null */
  report(own, foe, pens) {
    const c = this.data, m = c.rounds[c.stage].find(t => !t.r && (t.h === c.team || t.a === c.team)); if (!m) return;
    const total = s => s[0] * 3 + s[1], diff = pens ? pens[0] - pens[1] : total(own) - total(foe), home = m.h === c.team, won = diff > 0;
    m.r = { h: home ? own : foe, a: home ? foe : own, pens: pens ? home ? pens : [pens[1], pens[0]] : null, win: won === home ? 'h' : 'a' }; if (!won) c.out = true; this.finishRound();
  }
  /** 今の回戦の残りを計算し、次の回戦を作る */
  finishRound() {
    const c = this.data, round = c.rounds[c.stage]; for (const m of round) if (!m.r) m.r = this.simulate(m.h, m.a);
    const win = round.map(m => m.r.win === 'h' ? m.h : m.a);
    if (win.length === 1) { c.champion = win[0]; if (c.champion === c.team) { const R = this.store.data.records; R.cupWins++; R.cupLast = { team: this.teams.get(c.team).name, date: new Date().toLocaleDateString('ja-JP') }; } }
    else { const next = []; for (let i = 0; i < win.length; i += 2) next.push(TournamentManager.tie(win[i], win[i + 1])); c.rounds.push(next); c.stage++; }
    this.store.save(true);
  }
  /** 敗退したあと、決勝まで一気に進める */
  simulateRest() { while (this.data && !this.data.champion) this.finishRound(); }

  /** 強さの差と運で、ゲーリックフットボールらしいスコアを作る */
  simulate(h, a) {
    const edge = (this.teams.get(h).strength - this.teams.get(a).strength) * 16, side = k => { const goals = Math.max(0, Math.round(0.9 + k * 0.08 + gauss() * 0.9)), points = Math.max(5, Math.round(15 + k * 0.5 + gauss() * 3)); return [goals, points]; }, H = side(edge), A = side(-edge), t = s => s[0] * 3 + s[1];
    let pens = null; if (t(H) === t(A)) { const n = [3 + Math.floor(Math.random() * 7), 3 + Math.floor(Math.random() * 7)]; if (n[0] === n[1]) n[Math.random() < 0.5 ? 0 : 1] += 2; pens = n; }
    return { h: H, a: A, pens, win: (pens ? pens[0] > pens[1] : t(H) > t(A)) ? 'h' : 'a' };
  }
  static text(s) { return `${s[0]}-${String(s[1]).padStart(2, '0')}`; }
}

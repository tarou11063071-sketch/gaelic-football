'use strict';
/* ---------------------------------------------------------------------
   SettingsStorage  (設定・カスタムチーム・選手権の進行・記録の保存)
   localStorage に 1 つの JSON で保存する。使えない環境では、開いている間だけメモリーに持つ。
     data.match   試合設定        data.team     カスタムチーム
     data.assist  操作の補助      data.keys     変更したキー割り当て
     data.audio   音量            data.cup      選手権の進行 (無ければ null)
     data.records ハイスコアと優勝回数
   --------------------------------------------------------------------- */
const DEFAULT_DATA = {
  version: 1,
  match: { home: 'DUB', away: 'KER', size: 15, half: 3, difficulty: 'club', rules: '2026', hooter: 'now', weather: 'clear', time: 'day', style: 'team', number: 14, tactic: 'balanced', awayTactic: 'auto', camera: 'broadcast' },
  team: { name: 'Japan', abbr: 'JPN', main: '#c8102e', sub: '#ffffff', shorts: '#ffffff', pattern: 'sash', tactic: 'balanced' },
  assist: { simple: true, autoSolo: true, autoSwitch: true, kick: true },
  keys: {},
  audio: { volume: 0.75, muted: false },
  shootout: { away: 'KER', difficulty: 'club' },
  training: { drill: 'free', foes: 'gk' },
  cup: null,
  records: { cupWins: 0, cupLast: null, shootoutBest: 0, shootoutWins: 0, comboBest: 0, targetBest: 0, kickoutBest: 0, ratingBest: 0 }
};

class SettingsStorage {
  constructor(key = 'gaelic-football') { this.key = key; this.persistent = true; this.data = SettingsStorage.merge(DEFAULT_DATA, this.read()); this.check(); }

  read() { try { const t = localStorage.getItem(this.key); return t ? JSON.parse(t) : null; } catch (e) { this.persistent = e instanceof SyntaxError; return null; } }
  /** 変更のたびに呼ぶ。続けて呼ばれたら、最後の 1 回だけ書き込む */
  save(now) {
    clearTimeout(this.timer); const write = () => { try { localStorage.setItem(this.key, JSON.stringify(this.data)); this.persistent = true; } catch (e) { this.persistent = false; } };
    if (now) write(); else this.timer = setTimeout(write, 120);
  }
  reset() { const keep = JSON.parse(JSON.stringify(DEFAULT_DATA)); for (const k of Object.keys(this.data)) delete this.data[k]; Object.assign(this.data, keep); this.save(true); }

  /** 既定値の形に、保存されていた値を重ねる。知らない項目や型の違う値は捨てる */
  static merge(base, saved) {
    const out = {}; for (const [k, v] of Object.entries(base)) {
      const s = saved && typeof saved === 'object' ? saved[k] : undefined;
      if (v === null) out[k] = s === undefined ? null : s;
      else if (typeof v === 'object') out[k] = Object.keys(v).length ? SettingsStorage.merge(v, s) : s && typeof s === 'object' ? { ...s } : {};
      else out[k] = typeof s === typeof v && !(typeof s === 'number' && !Number.isFinite(s)) ? s : v;
    }
    return out;
  }
  /** 選べない値が入っていたら既定値へ戻す */
  check() {
    const d = this.data, D = DEFAULT_DATA, one = (o, k, list) => { if (!list.includes(o[k])) o[k] = D.match[k]; }, m = d.match, ids = [...CONFIG.counties.map(c => c.id), 'CUSTOM'];
    one(m, 'home', ids); one(m, 'away', ids); one(m, 'size', [7, 11, 15]); one(m, 'half', [1, 3, 5, 10]); one(m, 'difficulty', Object.keys(CONFIG.ai.difficulty)); one(m, 'rules', Object.keys(CONFIG.rules.presets)); one(m, 'hooter', ['now', 'dead']); one(m, 'weather', ['clear', 'rain', 'fog', 'wind']); one(m, 'time', ['day', 'dusk', 'night']); one(m, 'style', ['team', 'pro', 'watch']); one(m, 'tactic', Object.keys(CONFIG.ai.tactic)); one(m, 'awayTactic', ['auto', ...Object.keys(CONFIG.ai.tactic)]); one(m, 'camera', Object.keys(VIEWS)); m.number = clamp(Math.round(m.number), 1, m.size);
    const t = d.team, hex = /^#[0-9a-f]{6}$/i; for (const k of ['main', 'sub', 'shorts']) if (!hex.test(t[k])) t[k] = D.team[k]; if (!KIT_PATTERNS[t.pattern]) t.pattern = D.team.pattern; if (!CONFIG.ai.tactic[t.tactic]) t.tactic = 'balanced'; t.name = t.name.slice(0, 16) || D.team.name; t.abbr = TeamBook.abbr(t.abbr) || D.team.abbr;
    d.audio.volume = clamp(d.audio.volume, 0, 1); for (const [k, v] of Object.entries(d.keys)) if (!CONFIG.keys[k] || typeof v !== 'string') delete d.keys[k];
    if (!ids.includes(d.shootout.away)) d.shootout.away = 'KER'; if (!CONFIG.ai.difficulty[d.shootout.difficulty]) d.shootout.difficulty = 'club';
  }
  /** 記録を更新したら true */
  record(name, value) { const r = this.data.records; if (!(value > r[name])) return false; r[name] = value; this.save(); return true; }
}

/** 選べる柄。band は胸の帯で、カウンティと審判のユニフォームに使う */
const KIT_PATTERNS = { solid: '無地', stripes: '縦縞', hoops: '横縞', sash: 'タスキ掛け', shoulders: '肩切替', band: '胸帯' };

/* ---------------------------------------------------------------------
   TeamBook  (チームの一覧と、対戦する 2 チームのユニフォームの決め方)
   --------------------------------------------------------------------- */
class TeamBook {
  constructor(store) { this.store = store; }
  static abbr(s) { return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3); }
  get custom() { const t = this.store.data.team; return { id: 'CUSTOM', name: t.name, abbr: t.abbr, strength: 0.62, kit: { main: t.main, sub: t.sub, shorts: t.shorts, socks: t.main, trim: t.sub, pattern: t.pattern } }; }
  get(id) { return id === 'CUSTOM' ? this.custom : CONFIG.counties.find(c => c.id === id) || CONFIG.counties[0]; }
  list() { return [...CONFIG.counties, this.custom]; }

  /* ----- 色 ----- */
  static luma(hex) { const c = hexLinear(hex); return c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722; }
  /** 見た目の色の差。0.25 未満なら紛らわしい */
  static gap(a, b) { const f = h => hexLinear(h).map(v => Math.cbrt(v)), p = f(a), q = f(b); return Math.hypot(p[0] - q[0], (p[1] - q[1]) * 1.3, (p[2] - q[2]) * 0.8); }
  /** スコアボードの帯とミニマップの点に使う色。暗すぎる色と、芝に埋もれる濃い緑は避ける */
  static accent(kit, other) {
    const ok = c => TeamBook.luma(c) > 0.055 && TeamBook.gap(c, '#26542e') > 0.24 && (!other || TeamBook.gap(c, other) > 0.28);
    return [kit.main, kit.sub, kit.shorts, '#f39a2b', '#f3efe4', '#58b7ee'].find(ok) || '#f3efe4';
  }
  /** 相手と紛らわしいときは、アウェイが地色と柄色を入れ替えた服を着る */
  static away(home, kit) {
    if (TeamBook.gap(home.main, kit.main) > 0.30) return kit;
    const swap = { ...kit, main: kit.sub, sub: kit.main, trim: kit.main, socks: kit.sub }; if (TeamBook.gap(home.main, swap.main) > 0.30) return swap;
    const main = TeamBook.luma(home.main) > 0.3 ? '#1b2440' : '#f2f2ee'; return { ...kit, main, sub: kit.main, trim: kit.main, socks: main };
  }
  /** GK は、両チームのどちらとも違う色にする */
  static keeper(kit, avoid) { const c = ['#23282d', '#7a1f33', '#e4b81f', '#5d3a8c', '#d9641c', '#1f8f8a'].reduce((a, x) => { const g = Math.min(...avoid.map(v => TeamBook.gap(v, x))); return g > a.g ? { g, x } : a; }, { g: -1, x: '#23282d' }).x; return { main: c, sub: kit.main, shorts: c, socks: c, trim: kit.main, pattern: 'band' }; }
  /** 2 チームの表示とユニフォームを CONFIG.teams へ反映する */
  apply(homeId, awayId) {
    const h = this.get(homeId), a = this.get(awayId), T = CONFIG.teams, hk = { ...h.kit }, ak = { ...TeamBook.away(hk, a.kit) }, hg = TeamBook.keeper(hk, [hk.main, ak.main]), ag = TeamBook.keeper(ak, [hk.main, ak.main, hg.main]);
    Object.assign(T.home, { id: h.id, name: h.name, abbr: h.abbr, kit: hk, gkKit: hg, color: TeamBook.accent(hk) }); Object.assign(T.away, { id: a.id, name: a.name, abbr: a.id === h.id ? a.abbr.slice(0, 2) + '2' : a.abbr, kit: ak, gkKit: ag, color: TeamBook.accent(ak, T.home.color) });
  }
}

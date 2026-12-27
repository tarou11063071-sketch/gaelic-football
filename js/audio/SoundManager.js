'use strict';
/* ---------------------------------------------------------------------
   SoundManager  (Web Audio API による効果音の合成)
   音声ファイルは使わない。ブラウザの自動再生制限のため、
   最初の操作 (キーまたはポインター) で unlock() を呼んで音を有効にする。
   --------------------------------------------------------------------- */
class SoundManager {
  constructor() { this.ctx = null; this.isMuted = false; this.volume = CONFIG.audio.volume; this.scene = 1; }   // scene = 場面ごとの音量の割合 (タイトルの裏の試合は小さく)
  get level() { return this.isMuted ? 0 : this.volume * this.scene; }
  apply() { if (this.ctx) this.master.gain.setTargetAtTime(this.level, this.ctx.currentTime, 0.03); }
  setVolume(v) { this.volume = clamp(v, 0, 1); this.apply(); }
  setScene(k) { this.scene = k; this.apply(); }

  unlock() {
    if (!this.ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; this.attach(new AC()); }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }
  /** 出力の経路を作る。OfflineAudioContext も渡せる */
  attach(ctx) {
    this.ctx = ctx; this.master = ctx.createGain(); this.master.gain.value = this.level;
    const limiter = ctx.createDynamicsCompressor(); limiter.threshold.value = -10; limiter.ratio.value = 8; limiter.attack.value = 0.002; limiter.release.value = 0.12;
    this.master.connect(limiter); limiter.connect(ctx.destination);
    this.noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = this.noiseBuffer.getChannelData(0), rnd = makeRng(77); for (let i = 0; i < d.length; i++) d[i] = rnd() * 2 - 1;
  }
  setMuted(v) { this.isMuted = v; this.apply(); }
  get ready() { return !!this.ctx && !this.isMuted; }

  /** 立ち上がりが速く、指数で消える音量 */
  envelope(gain, dur, attack = 0.002) {
    const g = this.ctx.createGain(), t = this.ctx.currentTime;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(gain, 0.0002), t + attack); g.gain.exponentialRampToValueAtTime(Math.max(gain, 0.0002) * 0.004, t + dur);
    g.connect(this.master); return g;
  }
  /** 音程が f0 から f1 へ下がる音。slide = 下がりきるまでの秒数 */
  tone(type, f0, f1, dur, gain, slide = dur) {
    const o = this.ctx.createOscillator(), t = this.ctx.currentTime; o.type = type;
    o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + slide);
    o.connect(this.envelope(gain, dur)); o.start(t); o.stop(t + dur + 0.02);
  }
  noise(filter, freq, q, dur, gain) {
    const s = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), t = this.ctx.currentTime;
    s.buffer = this.noiseBuffer; f.type = filter; f.frequency.value = freq; f.Q.value = q; s.connect(f); f.connect(this.envelope(gain, dur, 0.001));
    s.start(t, Math.random() * 0.6); s.stop(t + dur + 0.02);
  }

  /** キック: 沈み込む低音 + 革を叩く短いノイズ。power = 0..1 */
  playKick(power = 0.6) {
    if (!this.ready) return; const p = clamp(power, 0, 1);
    this.tone('sine', 110, 40, 0.18 + p * 0.12, 0.9 + p * 0.9, 0.09);
    this.noise('bandpass', 900 + p * 900, 0.9, 0.045 + p * 0.02, 0.9 + p * 0.9);
  }
  /** ハンドパス: 乾いた「パシッ」 */
  playHandpass() { if (!this.ready) return; this.tone('triangle', 300, 150, 0.06, 1.0); this.noise('highpass', 3200, 0.7, 0.045, 0.75); }
  /** ソロとバウンド: 弾む短い音 */
  playSoloBounce(level = 1) { if (!this.ready) return; this.tone('sine', 180, 90, 0.12, 1.1 * level); this.noise('bandpass', 620, 1.1, 0.035, 0.5 * level); }
  /** タックル: 体がぶつかる鈍い音 */
  playTackle() { if (!this.ready) return; this.tone('sine', 80, 52, 0.20, 1.5); this.noise('lowpass', 420, 0.7, 0.15, 1.7); }
  /** ポストとクロスバー: 金属の倍音 */
  playPostHit(level = 1) { if (!this.ready) return; this.tone('sine', 620, 620, 0.45, 0.55 * level); this.tone('sine', 930, 930, 0.45, 0.34 * level); this.noise('highpass', 2500, 0.7, 0.02, 0.25 * level); }
  /** タイムアップのホーン (フーター): 少しずらした低い倍音の重なり */
  playHorn() {
    if (!this.ready) return; const c = this.ctx, t = c.currentTime, dur = 1.7, g = c.createGain(), f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1500; f.Q.value = 0.8;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.34, t + 0.05); g.gain.setValueAtTime(0.34, t + dur - 0.22); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); f.connect(g); g.connect(this.master);
    for (const [hz, k] of [[233, 0.40], [235.5, 0.32], [294, 0.26], [466, 0.14]]) { const o = c.createOscillator(), a = c.createGain(); o.type = 'sawtooth'; o.frequency.value = hz; a.gain.value = k; o.connect(a); a.connect(f); o.start(t); o.stop(t + dur + 0.02); }
  }
  /** 観客の歓声: 帯域を絞ったノイズを、ゆっくりしたうねりで揺らす。level = 0..1 */
  playCheer(level = 0.6) {
    if (!this.ready) return; const c = this.ctx, t = c.currentTime, dur = 2.2 + level * 1.4, out = c.createGain(); out.connect(this.master);
    out.gain.setValueAtTime(0.0001, t); out.gain.exponentialRampToValueAtTime(0.16 + 0.30 * level, t + 0.28); out.gain.setTargetAtTime(0.0001, t + dur * 0.45, dur * 0.17);
    for (const [hz, q, k, rate, depth] of [[620, 0.8, 1.0, 1.7, 180], [1250, 1.1, 0.62, 2.6, 320], [2300, 1.4, 0.24, 3.4, 500]]) {
      const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), l = c.createOscillator(), d = c.createGain(); s.buffer = this.noiseBuffer; s.loop = true; f.type = 'bandpass'; f.frequency.setValueAtTime(hz * 0.8, t); f.frequency.linearRampToValueAtTime(hz * (1.05 + 0.2 * level), t + 0.5); f.Q.value = q; g.gain.value = k;
      l.frequency.value = rate; d.gain.value = depth; l.connect(d); d.connect(f.frequency); s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.4); l.start(t); l.stop(t + dur + 0.4);
    }
  }
  /** ホイッスル。type = 'short' (反則) | 'long' */
  playWhistle(type = 'short') {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime, dur = type === 'long' ? 0.95 : 0.42, out = c.createGain(), lfo = c.createOscillator(), depth = c.createGain(), flutter = c.createGain();
    out.gain.setValueAtTime(0.0001, t); out.gain.exponentialRampToValueAtTime(0.30, t + 0.02); out.gain.setValueAtTime(0.30, t + dur - 0.07); out.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    lfo.frequency.value = 35; depth.gain.value = 150; lfo.connect(depth);                // 2950Hz を中心に 2800〜3100Hz で揺れる
    const trem = c.createGain(); trem.gain.value = 0.72; flutter.gain.value = 0.28; lfo.connect(flutter); flutter.connect(trem.gain); trem.connect(out); out.connect(this.master);
    for (const [k, g] of [[1, 0.75], [2, 0.10]]) { const o = c.createOscillator(), a = c.createGain(); o.type = 'sine'; o.frequency.value = 2950 * k; depth.connect(o.frequency); a.gain.value = g; o.connect(a); a.connect(trem); o.start(t); o.stop(t + dur + 0.02); }
    const s = c.createBufferSource(), f = c.createBiquadFilter(), n = c.createGain(); s.buffer = this.noiseBuffer; f.type = 'bandpass'; f.frequency.value = 3000; f.Q.value = 2.2; n.gain.value = 0.22; s.connect(f); f.connect(n); n.connect(trem); s.start(t); s.stop(t + dur + 0.02);   // 息の音
    lfo.start(t); lfo.stop(t + dur + 0.02);
  }
}

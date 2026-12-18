// Fully synthesized audio (no sample files): engines, tyres, wind, rain, thunder, sirens, horns,
// gunfire, impacts, footsteps, city/ocean ambience and two procedural radio stations.
import { G, clamp, lerp } from './core.js';

export class Audio {
  constructor() { this.ctx = null; this.ready = false; this.radioStation = 0; }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = this.ctx = new AC();
    this.master = c.createGain(); this.master.gain.value = G.settings.sound; this.master.connect(c.destination);
    this.sfx = c.createGain(); this.sfx.connect(this.master);
    this.musicBus = c.createGain(); this.musicBus.gain.value = G.settings.music; this.musicBus.connect(this.master);
    // shared noise buffer
    const len = c.sampleRate * 2; const buf = c.createBuffer(1, len, c.sampleRate); const d = buf.getChannelData(0);
    let b = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; d[i] = w; }
    this.noiseBuf = buf;
    const brown = c.createBuffer(1, len, c.sampleRate); const bd = brown.getChannelData(0); for (let i = 0; i < len; i++) { b = (b + 0.02 * (Math.random() * 2 - 1)) / 1.02; bd[i] = b * 3.5; }
    this.brownBuf = brown;
    // persistent loops
    this.wind = this.loop(this.noiseBuf, 'bandpass', 600, 0);
    this.rain = this.loop(this.noiseBuf, 'highpass', 2500, 0);
    this.city = this.loop(this.brownBuf, 'lowpass', 400, 0);
    this.ocean = this.loop(this.brownBuf, 'lowpass', 900, 0);
    this.screech = this.loop(this.noiseBuf, 'bandpass', 1800, 0); this.screech.f.Q.value = 6;
    this.engine = this.makeEngine();
    this.siren = this.makeSiren();
    this.ready = true;
    this.startRadio();
  }
  loop(buffer, type, freq, gain) {
    const c = this.ctx; const s = c.createBufferSource(); s.buffer = buffer; s.loop = true; s.loopStart = Math.random();
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; const g = c.createGain(); g.gain.value = gain;
    s.connect(f); f.connect(g); g.connect(this.sfx); s.start(); return { s, f, g };
  }
  makeEngine() {
    const c = this.ctx;
    const o1 = c.createOscillator(); o1.type = 'sawtooth'; const o2 = c.createOscillator(); o2.type = 'square'; const o3 = c.createOscillator(); o3.type = 'sine';
    const g1 = c.createGain(); g1.gain.value = 0.35; const g2 = c.createGain(); g2.gain.value = 0.18; const g3 = c.createGain(); g3.gain.value = 0.5;
    const shaper = c.createWaveShaper(); const curve = new Float32Array(256); for (let i = 0; i < 256; i++) { const x = i / 128 - 1; curve[i] = Math.tanh(x * 2.5); } shaper.curve = curve;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 800; lp.Q.value = 2;
    const am = c.createGain(); am.gain.value = 1; // lope modulation
    const out = c.createGain(); out.gain.value = 0;
    const nz = c.createBufferSource(); nz.buffer = this.noiseBuf; nz.loop = true; const nf = c.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 1200; const ng = c.createGain(); ng.gain.value = 0.05;
    o1.connect(g1); o2.connect(g2); o3.connect(g3); g1.connect(shaper); g2.connect(shaper); g3.connect(shaper); shaper.connect(lp); lp.connect(am); am.connect(out);
    nz.connect(nf); nf.connect(ng); ng.connect(out); out.connect(this.sfx);
    const lfo = c.createOscillator(); lfo.frequency.value = 6; const lfoG = c.createGain(); lfoG.gain.value = 0; lfo.connect(lfoG); lfoG.connect(am.gain);
    [o1, o2, o3, nz, lfo].forEach(o => o.start());
    return { o1, o2, o3, lp, out, ng, nf, lfo, lfoG, g3, g1 };
  }
  makeSiren() {
    const c = this.ctx; const o = c.createOscillator(); o.type = 'square'; const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2500; const g = c.createGain(); g.gain.value = 0;
    o.connect(f); f.connect(g); g.connect(this.sfx); o.start(); return { o, g };
  }
  // per-frame update from game state
  update(dt, s) {
    if (!this.ready) return; const t = this.ctx.currentTime; const k = 0.08;
    const E = this.engine;
    if (s.vehicle && !s.vehicle.spec.boatSilent) {
      const sp = s.vehicle.spec.sound || {}; const rpm = s.vehicle.rpm;
      if (sp.electric) {
        const f = 80 + rpm * 0.12;
        E.o1.frequency.setTargetAtTime(f, t, k); E.o2.frequency.setTargetAtTime(f * 1.5, t, k); E.o3.frequency.setTargetAtTime(f * 3, t, k);
        E.g1.gain.value = 0.04; E.g3.gain.value = 0.6; E.lp.frequency.setTargetAtTime(4000, t, k); E.lfoG.gain.value = 0;
        E.out.gain.setTargetAtTime(0.06 + s.vehicle.throttle * 0.1, t, k);
      } else {
        const cyl = sp.cyl || 6, fire = rpm / 60 * cyl / 2 * (sp.tone || 1) * 0.5;
        E.o1.frequency.setTargetAtTime(fire, t, k); E.o2.frequency.setTargetAtTime(fire * 0.5, t, k); E.o3.frequency.setTargetAtTime(fire * 2, t, k);
        E.g1.gain.value = 0.35; E.g3.gain.value = sp.diesel ? 0.2 : 0.45;
        E.lp.frequency.setTargetAtTime(350 + s.vehicle.throttle * 2600 + rpm * 0.15, t, k);
        E.lfo.frequency.value = fire / (cyl * 0.5) * 0.5; E.lfoG.gain.value = sp.lope ? 0.35 * sp.lope * clamp(1.6 - rpm / 3000, 0, 1) : 0;
        E.ng.gain.value = 0.03 + s.vehicle.throttle * 0.06; E.nf.frequency.value = 600 + rpm * 0.3;
        E.out.gain.setTargetAtTime(0.11 + s.vehicle.throttle * 0.16, t, k);
      }
    } else E.out.gain.setTargetAtTime(0, t, 0.15);
    this.screech.g.gain.setTargetAtTime(clamp(s.slip || 0, 0, 1) * 0.35, t, 0.05);
    this.wind.g.gain.setTargetAtTime(clamp(s.speed / 60, 0, 1) * 0.16 + G.U.uWind.value * 0.05, t, 0.2); this.wind.f.frequency.value = 400 + s.speed * 15;
    const rain = G.weather ? G.weather.cur.rain : 0; this.rain.g.gain.setTargetAtTime(rain * 0.14 * (s.indoor ? 0.3 : 1), t, 0.3);
    this.city.g.gain.setTargetAtTime(s.cityness * 0.12, t, 0.5);
    const og = s.oceanness * (0.08 + 0.05 * Math.sin(t * 0.6)); this.ocean.g.gain.setTargetAtTime(og, t, 0.3);
    // siren from nearest cop
    if (s.sirenDist < 250) { const sw = (Math.sin(t * 2.4) * 0.5 + 0.5); this.siren.o.frequency.setTargetAtTime(650 + sw * 700, t, 0.02); this.siren.g.gain.setTargetAtTime(0.06 * (1 - s.sirenDist / 250), t, 0.1); }
    else this.siren.g.gain.setTargetAtTime(0, t, 0.2);
    // horn
    if (s.horn && !this.hornNode) { const c = this.ctx; const g = c.createGain(); g.gain.value = 0.12; const o1 = c.createOscillator(), o2 = c.createOscillator(); o1.type = o2.type = 'square'; o1.frequency.value = 415; o2.frequency.value = 520; const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1800; o1.connect(f); o2.connect(f); f.connect(g); g.connect(this.sfx); o1.start(); o2.start(); this.hornNode = { g, o1, o2 }; }
    if (!s.horn && this.hornNode) { const h = this.hornNode; h.g.gain.setTargetAtTime(0, t, 0.03); setTimeout(() => { h.o1.stop(); h.o2.stop(); }, 200); this.hornNode = null; }
    this.musicBus.gain.setTargetAtTime(s.vehicle && this.radioStation > 0 ? G.settings.music : 0, t, 0.3);
    this.master.gain.value = G.settings.sound;
  }
  burst(type, gain = 0.4, freq = 800, dur = 0.4, q = 1) {
    if (!this.ready) return; const c = this.ctx, t = c.currentTime;
    const s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loopStart = Math.random();
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; const g = c.createGain();
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.sfx); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  tone(freq, dur = 0.12, type = 'sine', gain = 0.15, slide = 0) {
    if (!this.ready) return; const c = this.ctx, t = c.currentTime; const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur); o.connect(g); g.connect(this.sfx); o.start(); o.stop(t + dur + 0.02);
  }
  gunshot(dist = 0) { const a = clamp(1 - dist / 200, 0.05, 1); this.burst('lowpass', 0.6 * a, 2400 - dist * 8, 0.22); this.tone(110, 0.15, 'sine', 0.4 * a, 0.4); }
  crash(power) { const p = clamp(power, 0.1, 1); this.burst('lowpass', 0.7 * p, 500 + p * 600, 0.5 + p * 0.4); this.burst('highpass', 0.25 * p, 3000, 0.3); this.tone(70, 0.3, 'sine', 0.5 * p, 0.5); }
  glass() { for (let i = 0; i < 5; i++) setTimeout(() => this.tone(2500 + Math.random() * 3000, 0.08, 'triangle', 0.06), i * 25); this.burst('highpass', 0.3, 4000, 0.25); }
  thunder(delay = 1) { setTimeout(() => { this.burst('lowpass', 0.9, 140, 3.5); this.burst('lowpass', 0.5, 400, 1.2); }, delay * 1000); }
  step(surface) { this.burst('bandpass', 0.05, surface === 'grass' ? 700 : surface === 'sand' ? 500 : 1500, 0.07, 1.5); }
  ui() { this.tone(880, 0.06, 'triangle', 0.08); setTimeout(() => this.tone(1320, 0.08, 'triangle', 0.06), 50); }
  cash() { [1047, 1319, 1568].forEach((f, i) => setTimeout(() => this.tone(f, 0.12, 'triangle', 0.1), i * 70)); }
  splash() { this.burst('lowpass', 0.5, 900, 0.8); }
  shift() { this.burst('bandpass', 0.12, 300, 0.12, 2); }
  // ------------------------------------------------ procedural radio
  startRadio() {
    const c = this.ctx; this.beat = 0; this.nextNote = c.currentTime + 0.1;
    const tick = () => {
      if (!this.ctx) return;
      const st = this.radioStation; const bpm = st === 2 ? 124 : 104; const spb = 60 / bpm / 4;
      while (this.nextNote < c.currentTime + 0.25) { if (st > 0) this.playStep(this.beat, this.nextNote, st, spb); this.beat++; this.nextNote += spb; }
      setTimeout(tick, 60);
    };
    tick();
  }
  playStep(i, t, st, spb) {
    const c = this.ctx, bus = this.musicBus; const bar = Math.floor(i / 16) % 4, s = i % 16;
    const prog = st === 1 ? [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]] : [[50, 53, 57], [46, 50, 53], [41, 45, 48], [43, 47, 50]];
    const mtof = n => 440 * Math.pow(2, (n - 69) / 12);
    const hit = (type, f, d, g, at = t) => { const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, at); const gg = c.createGain(); gg.gain.setValueAtTime(g, at); gg.gain.exponentialRampToValueAtTime(0.001, at + d); o.connect(gg); gg.connect(bus); o.start(at); o.stop(at + d + 0.02); return o; };
    const nz = (f, d, g, type = 'highpass') => { const s2 = c.createBufferSource(); s2.buffer = this.noiseBuf; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; const gg = c.createGain(); gg.gain.setValueAtTime(g, t); gg.gain.exponentialRampToValueAtTime(0.001, t + d); s2.connect(fl); fl.connect(gg); gg.connect(bus); s2.start(t, Math.random()); s2.stop(t + d + 0.02); };
    if (s % 4 === 0) { const o = hit('sine', 150, 0.25, 0.5); o.frequency.exponentialRampToValueAtTime(45, t + 0.2); }
    if (s === 4 || s === 12) nz(1800, 0.18, 0.18, 'bandpass');
    if (st === 2 ? s % 2 === 1 : s % 2 === 0) nz(8000, 0.04, 0.05);
    const ch = prog[bar];
    if (s % 2 === 0) hit('sawtooth', mtof(ch[0] - 24 + (s % 8 === 6 ? 12 : 0)), spb * 1.6, 0.08);
    if (s === 0 || (st === 2 && s === 8)) for (const n of ch) { const o = hit(st === 1 ? 'sawtooth' : 'square', mtof(n), spb * 15, 0.018); }
    if (st === 1 && [0, 3, 6, 10, 12].includes(s)) hit('triangle', mtof(ch[(s / 3 | 0) % 3] + 12), spb * 2.5, 0.04);
    if (st === 2 && s % 4 === 2) hit('square', mtof(ch[(i / 4 | 0) % 3] + 24), spb, 0.025);
  }
  nextRadio() { this.radioStation = (this.radioStation + 1) % 3; return ['Radio Off', 'WAVE 103.4 — Synthwave', 'FLASH 99 — House'][this.radioStation]; }
}

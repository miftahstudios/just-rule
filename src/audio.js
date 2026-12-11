// Small WebAudio synth: soft percussion and tones, no files, no randomness.
const KEY = 'just-rule-muted-v1';

let ctx = null;
let master = null;
let noise = null;
let muted = false;
try { muted = localStorage.getItem(KEY) === '1'; } catch { muted = false; }

export function isMuted() { return muted; }
export function setMuted(v) {
  muted = !!v;
  try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch { /* ignore */ }
  if (master && ctx) master.gain.setTargetAtTime(muted ? 0 : 0.4, ctx.currentTime, 0.02);
}

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.4;
  master.connect(ctx.destination);
  noise = makeNoise(1.2);
}

function makeNoise(seconds) {
  const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let s = 22222;
  for (let i = 0; i < len; i++) {
    s = (s * 1664525 + 1013904223) % 4294967296;
    data[i] = s / 2147483648 - 1;
  }
  return buf;
}

function tone(freq, dur, { type = 'sine', gain = 0.1, delay = 0, slide = null, attack = 0.008 } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function kick(delay = 0, gain = 0.22, freq = 120) {
  if (!ctx) return;
  tone(freq, 0.3, { type: 'sine', gain, delay, slide: 42, attack: 0.004 });
}

function shaker(delay = 0, gain = 0.05) {
  if (!ctx || !noise) return;
  const t = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = 4200;
  f.Q.value = 0.8;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
  src.connect(f); f.connect(g); g.connect(master);
  src.start(t);
  src.stop(t + 0.12);
}

export const sfx = {
  click() { tone(540, 0.05, { type: 'triangle', gain: 0.035 }); },
  select() { tone(392, 0.12, { type: 'sine', gain: 0.05 }); tone(587.33, 0.1, { type: 'sine', gain: 0.025, delay: 0.02 }); },
  order() { tone(330, 0.1, { type: 'triangle', gain: 0.05 }); tone(495, 0.16, { type: 'triangle', gain: 0.04, delay: 0.06 }); },
  coin() { tone(1046.5, 0.09, { type: 'sine', gain: 0.04 }); tone(1568, 0.14, { type: 'sine', gain: 0.03, delay: 0.05 }); },
  error() { tone(150, 0.16, { type: 'sawtooth', gain: 0.03, slide: 120 }); },
  battle() {
    kick(0, 0.34, 110);
    shaker(0.02, 0.07);
    tone(98, 0.5, { type: 'triangle', gain: 0.1, slide: 62 });
    kick(0.14, 0.2, 90);
    shaker(0.18, 0.04);
  },
  season() {
    kick(0, 0.2, 120);
    kick(0.17, 0.15, 96);
    kick(0.34, 0.11, 84);
    tone(523.25, 0.5, { type: 'sine', gain: 0.035, delay: 0.04 });
    tone(392, 0.45, { type: 'sine', gain: 0.03, delay: 0.2 });
  },
  alliance() { tone(440, 0.18, { type: 'sine', gain: 0.05 }); tone(659.25, 0.24, { type: 'sine', gain: 0.04, delay: 0.09 }); },
  win() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.55, { type: 'sine', gain: 0.06, delay: i * 0.14 }));
    kick(0, 0.18, 110);
  },
  lose() {
    [392, 329.63, 261.63, 196].forEach((f, i) => tone(f, 0.6, { type: 'triangle', gain: 0.05, delay: i * 0.16 }));
  },
  start() {
    kick(0, 0.18, 110);
    tone(261.63, 0.7, { type: 'sine', gain: 0.05, delay: 0.05 });
    tone(392, 0.7, { type: 'sine', gain: 0.04, delay: 0.14 });
  },
};

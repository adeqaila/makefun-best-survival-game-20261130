// Sound, synthesized live with WebAudio: no audio files, no network. Every
// effect is a few oscillators or a burst of filtered noise, so the game stays a
// handful of static files and still sounds like a forest at night.

let context = null;
let master = null;
let fireNodes = null;

function audioContext() {
  if (context) return context;
  try {
    const Ctor = window.AudioContext ?? window.webkitAudioContext;
    if (!Ctor) return null;
    context = new Ctor();
    master = context.createGain();
    master.gain.value = 0.4;
    master.connect(context.destination);
  } catch {
    return null;
  }
  return context;
}

/** Unlock audio on the first user gesture; browsers block it before that. */
export function unlockAudio() {
  const ctx = audioContext();
  if (ctx && ctx.state === 'suspended') void ctx.resume();
}

function tone(freq, dur, type, vol, slideTo) {
  const ctx = audioContext();
  if (!ctx) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), ctx.currentTime + dur);
  gain.gain.setValueAtTime(vol, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
  osc.connect(gain).connect(master);
  osc.start();
  osc.stop(ctx.currentTime + dur);
}

function noise(dur, filterFreq, vol, type = 'lowpass') {
  const ctx = audioContext();
  if (!ctx) return;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = filterFreq;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(vol, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
  src.connect(filter).connect(gain).connect(master);
  src.start();
}

export const sfx = {
  chop() { tone(180, 0.08, 'square', 0.16, 90); noise(0.06, 900, 0.12); },
  pickup() { tone(660, 0.09, 'sine', 0.14, 990); },
  gather() { tone(520, 0.07, 'triangle', 0.12, 760); },
  build() { tone(140, 0.14, 'square', 0.18, 70); noise(0.12, 500, 0.14); },
  eat() { tone(300, 0.08, 'sine', 0.14, 200); tone(240, 0.1, 'sine', 0.12, 160); },
  cook() { noise(0.25, 2400, 0.1, 'highpass'); tone(880, 0.15, 'sine', 0.08, 1320); },
  hurt() { tone(110, 0.22, 'sawtooth', 0.2, 55); },
  wolfDie() { tone(320, 0.3, 'sawtooth', 0.14, 60); },
  trap() { noise(0.1, 1800, 0.2, 'bandpass'); tone(90, 0.12, 'square', 0.16, 50); },
  // A wolf howl: one long note sliding up, then down, through a bandpass.
  howl() {
    const ctx = audioContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 700;
    filter.Q.value = 6;
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(280, ctx.currentTime);
    osc.frequency.linearRampToValueAtTime(520, ctx.currentTime + 0.7);
    osc.frequency.linearRampToValueAtTime(380, ctx.currentTime + 1.4);
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.09, ctx.currentTime + 0.25);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 1.5);
    osc.connect(filter).connect(gain).connect(master);
    osc.start();
    osc.stop(ctx.currentTime + 1.55);
  },
  splash() { noise(0.3, 700, 0.16); tone(500, 0.2, 'sine', 0.08, 220); },
  sleep() { tone(392, 0.5, 'sine', 0.08); tone(330, 0.7, 'sine', 0.07, 330); },
};

/** A soft looping crackle while a campfire burns nearby; call with 0 to stop. */
export function setFireLevel(level) {
  const ctx = audioContext();
  if (!ctx) return;
  if (level <= 0) {
    if (fireNodes) {
      try { fireNodes.src.stop(); } catch { /* already stopped */ }
      fireNodes = null;
    }
    return;
  }
  if (!fireNodes) {
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(filter).connect(gain).connect(master);
    src.start();
    fireNodes = { src, gain };
  }
  fireNodes.gain.gain.setTargetAtTime(0.05 * Math.min(1, level), ctx.currentTime, 0.4);
}

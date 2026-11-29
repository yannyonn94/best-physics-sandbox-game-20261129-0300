// Salvage Yard — audio.js: every sound is synthesized with WebAudio.
// No sound files, no network: clunks, cracks, booms and coin pings made from
// oscillators and filtered noise, started on the first user gesture.
//
// Two primitives — a tone and a noise burst — and every game sound is a
// short recipe over them. A dispatcher (playSound) lets the game call a
// sound by name; the named exports stay for the direct calls.

export function createAudio() {
  return { ctx: null, enabled: true, master: null };
}

function ensure(audio) {
  if (!audio.ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    audio.ctx = new AC();
    audio.master = audio.ctx.createGain();
    audio.master.gain.value = 0.25;
    audio.master.connect(audio.ctx.destination);
  }
  if (audio.ctx.state === 'suspended') audio.ctx.resume();
  return audio.ctx;
}

// Primitive 1: an oscillator that slides from freq down to slideTo and
// fades out over dur seconds.
function tone(audio, freq, dur, type = 'sine', vol = 0.5, slideTo = null) {
  const ctx = ensure(audio);
  if (!ctx || !audio.enabled) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, ctx.currentTime);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), ctx.currentTime + dur);
  gain.gain.setValueAtTime(vol, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
  osc.connect(gain);
  gain.connect(audio.master);
  osc.start();
  osc.stop(ctx.currentTime + dur);
}

// Primitive 2: filtered noise that decays over dur seconds — the body of
// every crack, boom and grind.
function noise(audio, dur, vol = 0.5, low = 400) {
  const ctx = ensure(audio);
  if (!ctx || !audio.enabled) return;
  const len = Math.floor(ctx.sampleRate * dur);
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = low;
  const gain = ctx.createGain();
  gain.gain.value = vol;
  src.connect(filter);
  filter.connect(gain);
  gain.connect(audio.master);
  src.start();
}

// A short two-note chime, used by the coin and win sounds.
function chime(audio, notes, gap, dur, type, vol) {
  notes.forEach((f, i) => setTimeout(() => tone(audio, f, dur, type, vol), i * gap));
}

export function playClick(audio) { tone(audio, 660, 0.06, 'square', 0.2); }
export function playClunk(audio) { tone(audio, 140, 0.12, 'triangle', 0.5, 70); noise(audio, 0.08, 0.3, 500); }
export function playCrack(audio) { noise(audio, 0.18, 0.5, 1800); tone(audio, 300, 0.1, 'sawtooth', 0.25, 90); }
export function playBoom(audio) { noise(audio, 0.5, 0.8, 300); tone(audio, 90, 0.4, 'sine', 0.7, 35); }
export function playCoin(audio) { chime(audio, [880, 1320], 70, 0.12, 'sine', 0.35); }
export function playLaunch(audio) { tone(audio, 220, 0.3, 'sawtooth', 0.3, 660); }
export function playGrind(audio) { noise(audio, 0.22, 0.35, 900); tone(audio, 70, 0.2, 'sawtooth', 0.2, 55); }
export function playThud(audio) { tone(audio, 110, 0.15, 'triangle', 0.55, 55); noise(audio, 0.1, 0.35, 350); }
export function playWin(audio) { chime(audio, [523, 659, 784, 1046], 110, 0.18, 'triangle', 0.4); }

// Call any sound by name — the game loop's hooks use this where the exact
// sound depends on the event, not the call site.
export const SOUND_NAMES = ['click', 'clunk', 'crack', 'boom', 'coin', 'launch', 'grind', 'win'];

export function playSound(audio, name) {
  const sounds = {
    click: playClick, clunk: playClunk, crack: playCrack, boom: playBoom,
    coin: playCoin, launch: playLaunch, grind: playGrind, win: playWin,
  };
  const fn = sounds[name];
  if (fn) fn(audio);
}

export function toggleSound(audio) {
  audio.enabled = !audio.enabled;
  return audio.enabled;
}

export function setVolume(audio, vol) {
  if (audio.master) audio.master.gain.value = Math.max(0, Math.min(1, vol));
}

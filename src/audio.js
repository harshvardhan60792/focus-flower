// Soft white / pink / brown noise + gentle chimes, made with the Web Audio API (no sound files).
let ctx, noise, gain;

function ac() {
  ctx ||= new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

export const NOISE_TYPES = { pink: 'Pink noise', white: 'White noise', brown: 'Brown noise' };
const buffers = {};
function noiseBuffer(a, type) {
  if (buffers[type]) return buffers[type];
  const len = a.sampleRate * 4;
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    if (type === 'white') d[i] = w * 0.25;
    else if (type === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3; }
    else {                                                  // pink (Paul Kellet's filter)
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;    b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;    b5 = -0.7616 * b5 - w * 0.016898;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
  }
  return (buffers[type] = buf);
}

export function setNoise(on, volume = 0.18, type = 'pink') {
  if (noise && (!on || noise.kind !== type)) {
    const n = noise, g = gain, a = ac();
    g.gain.cancelScheduledValues(a.currentTime);
    g.gain.setValueAtTime(g.gain.value, a.currentTime);
    g.gain.linearRampToValueAtTime(0, a.currentTime + 0.8);
    setTimeout(() => n.stop(), 900);
    noise = gain = null;
  }
  if (on && !noise) {
    const a = ac();
    noise = a.createBufferSource(); noise.buffer = noiseBuffer(a, type); noise.loop = true; noise.kind = type;
    gain = a.createGain(); gain.gain.value = 0;
    noise.connect(gain).connect(a.destination);
    noise.start();
    gain.gain.linearRampToValueAtTime(volume, a.currentTime + 1.5);
  }
}
export function setNoiseVolume(volume) {
  if (!gain) return;
  const t = ac().currentTime;
  gain.gain.cancelScheduledValues(t);
  gain.gain.setTargetAtTime(volume, t, 0.05);
}

export function chime(kind = 'soft') {
  const a = ac();
  const notes = kind === 'done' ? [523.25, 659.25, 783.99, 1046.5] : kind === 'alert' ? [440, 392] : [659.25, 880];
  notes.forEach((f, i) => {
    const o = a.createOscillator(), g = a.createGain();
    o.type = 'sine'; o.frequency.value = f;
    const t0 = a.currentTime + i * 0.14;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(0.12, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.2);
    o.connect(g).connect(a.destination);
    o.start(t0); o.stop(t0 + 1.3);
  });
}

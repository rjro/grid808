import { KitId, TrackId, TrackParams } from './types';

export interface SharedAudioBuffers {
  whiteNoise: AudioBuffer;
  pinkNoise: AudioBuffer;
  metallic: AudioBuffer;
  saturationCurve: Float32Array<ArrayBuffer>;
}

/**
 * Pre-generates shared AudioBuffers once on engine initialization so voice triggers
 * perform zero buffer allocations on the audio scheduling hot path.
 */
export function createSharedBuffers(ctx: AudioContext): SharedAudioBuffers {
  const sampleRate = ctx.sampleRate;
  const noiseLen = Math.floor(sampleRate * 1.5);

  const whiteNoise = ctx.createBuffer(1, noiseLen, sampleRate);
  const whiteData = whiteNoise.getChannelData(0);
  for (let i = 0; i < noiseLen; i++) {
    whiteData[i] = Math.random() * 2 - 1;
  }

  // Paul Kellet's pink noise approximation for warm lo-fi / snare body texture
  const pinkNoise = ctx.createBuffer(1, noiseLen, sampleRate);
  const pinkData = pinkNoise.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < noiseLen; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179;
    b1 = 0.99332 * b1 + w * 0.0750759;
    b2 = 0.96900 * b2 + w * 0.1538520;
    b3 = 0.86650 * b3 + w * 0.3104856;
    b4 = 0.55000 * b4 + w * 0.5329522;
    b5 = -0.7616 * b5 - w * 0.0168980;
    pinkData[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
    b6 = w * 0.115926;
  }

  // Pre-rendered TR-808 6-oscillator inharmonic metallic square-wave cluster
  // (205.3, 304.4, 369.6, 522.7, 540.0, 800.0 Hz) + subtle high-frequency grit.
  // Pre-baking this into a buffer cuts closed/open hi-hat CPU cost by ~6x!
  const metalLen = Math.floor(sampleRate * 1.2);
  const metallic = ctx.createBuffer(1, metalLen, sampleRate);
  const metalData = metallic.getChannelData(0);
  const freqs = [205.3, 304.4, 369.6, 522.7, 540.0, 800.0];
  const twoPi = Math.PI * 2;
  for (let i = 0; i < metalLen; i++) {
    const t = i / sampleRate;
    let sum = 0;
    for (let f = 0; f < freqs.length; f++) {
      sum += Math.sin(twoPi * freqs[f] * t) >= 0 ? 1 : -1;
    }
    metalData[i] = (sum / freqs.length) * 0.78 + (Math.random() * 2 - 1) * 0.22;
  }

  // Smooth tanh-style analog soft-clipper curve
  const curveLen = 1024;
  const curveBuf = new ArrayBuffer(curveLen * 4);
  const saturationCurve = new Float32Array(curveBuf);
  const drive = 1.6;
  for (let i = 0; i < curveLen; i++) {
    const x = (i * 2) / (curveLen - 1) - 1;
    saturationCurve[i] = Math.tanh(x * drive) / Math.tanh(drive);
  }

  return { whiteNoise, pinkNoise, metallic, saturationCurve };
}

function semitoneRatio(semitones: number): number {
  return Math.pow(2, semitones / 12);
}

export interface VoiceTriggerContext {
  ctx: AudioContext;
  dest: AudioNode;
  buffers: SharedAudioBuffers;
  kit: KitId;
  time: number;
  velocity: number; // normalized ~0.38..1.12
  params: TrackParams;
  chokeOpenHat: (time: number) => void;
  registerOpenHat: (gainNode: GainNode, stopTime: number) => void;
}

export function triggerDrumVoice(trackId: TrackId, vc: VoiceTriggerContext): void {
  const level = Math.max(0, vc.velocity * vc.params.volume);
  if (level <= 0.001) return;

  switch (trackId) {
    case 'kick':
      triggerKick(vc, level);
      break;
    case 'snare':
      triggerSnare(vc, level);
      break;
    case 'clap':
      triggerClap(vc, level);
      break;
    case 'closedHat':
      vc.chokeOpenHat(vc.time);
      triggerClosedHat(vc, level);
      break;
    case 'openHat':
      vc.chokeOpenHat(vc.time);
      triggerOpenHat(vc, level);
      break;
    case 'lowTom':
      triggerLowTom(vc, level);
      break;
    case 'rim':
      triggerRim(vc, level);
      break;
    case 'cowbell':
      triggerCowbell(vc, level);
      break;
  }
}

function triggerKick(vc: VoiceTriggerContext, level: number): void {
  const { ctx, dest, buffers, kit, time, params } = vc;
  const ratio = semitoneRatio(params.tune);

  const baseFreq =
    kit === '909' ? 52 : kit === 'lofi' ? 46 : kit === 'electro' ? 56 : 45;
  const startFreq =
    kit === '909' ? 195 : kit === 'electro' ? 240 : kit === 'lofi' ? 135 : 155;
  const pitchDrop =
    kit === '909' ? 0.042 : kit === 'electro' ? 0.032 : 0.055;
  const decaySec =
    (kit === '808' ? 0.22 + params.decay * 0.72 : 0.14 + params.decay * 0.42);

  // Body oscillator
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = kit === 'electro' ? 'triangle' : 'sine';

  osc.frequency.setValueAtTime(startFreq * ratio, time);
  osc.frequency.exponentialRampToValueAtTime(
    Math.max(24, baseFreq * ratio),
    time + pitchDrop
  );
  osc.frequency.exponentialRampToValueAtTime(
    Math.max(20, baseFreq * 0.82 * ratio),
    time + decaySec
  );

  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.linearRampToValueAtTime(level * 1.15, time + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.0008, time + decaySec);

  if (kit === 'lofi' || kit === '909') {
    const shaper = ctx.createWaveShaper();
    shaper.curve = buffers.saturationCurve;
    osc.connect(gain);
    gain.connect(shaper);
    shaper.connect(dest);
  } else {
    osc.connect(gain);
    gain.connect(dest);
  }

  osc.start(time);
  osc.stop(time + decaySec + 0.03);

  // Punchy beater click transient
  const clickOsc = ctx.createOscillator();
  const clickGain = ctx.createGain();
  clickOsc.type = 'triangle';
  clickOsc.frequency.setValueAtTime((kit === '909' ? 1400 : 900) * ratio, time);
  clickOsc.frequency.exponentialRampToValueAtTime(120, time + 0.016);
  const clickAmt = kit === '909' ? 0.55 : kit === 'electro' ? 0.45 : 0.28;
  clickGain.gain.setValueAtTime(level * clickAmt, time);
  clickGain.gain.exponentialRampToValueAtTime(0.0008, time + 0.018);

  clickOsc.connect(clickGain);
  clickGain.connect(dest);
  clickOsc.start(time);
  clickOsc.stop(time + 0.025);
}

function triggerSnare(vc: VoiceTriggerContext, level: number): void {
  const { ctx, dest, buffers, kit, time, params } = vc;
  const ratio = semitoneRatio(params.tune);
  const decaySec = 0.09 + params.decay * 0.28;

  // Snare drum body tone
  const body = ctx.createOscillator();
  const bodyGain = ctx.createGain();
  body.type = kit === 'electro' ? 'sawtooth' : 'triangle';
  const startHz = (kit === '909' ? 230 : kit === 'lofi' ? 175 : 210) * ratio;
  const endHz = (kit === '909' ? 130 : kit === 'lofi' ? 96 : 118) * ratio;
  body.frequency.setValueAtTime(startHz, time);
  body.frequency.exponentialRampToValueAtTime(Math.max(40, endHz), time + 0.065);

  bodyGain.gain.setValueAtTime(level * 0.72, time);
  bodyGain.gain.exponentialRampToValueAtTime(0.001, time + 0.11 + params.decay * 0.08);

  body.connect(bodyGain);
  bodyGain.connect(dest);
  body.start(time);
  body.stop(time + 0.22);

  // Snare wire noise burst
  const noise = ctx.createBufferSource();
  noise.buffer = kit === 'lofi' ? buffers.pinkNoise : buffers.whiteNoise;
  const filter = ctx.createBiquadFilter();
  filter.type = kit === 'lofi' ? 'bandpass' : 'highpass';
  filter.frequency.setValueAtTime(
    (kit === 'lofi' ? 1500 : kit === '909' ? 1400 : 1850) * Math.sqrt(ratio),
    time
  );
  if (kit === 'lofi') {
    filter.Q.setValueAtTime(0.9, time);
  }

  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(0.0001, time);
  noiseGain.gain.linearRampToValueAtTime(level * 0.88, time + 0.002);
  noiseGain.gain.exponentialRampToValueAtTime(0.001, time + decaySec);

  noise.connect(filter);
  filter.connect(noiseGain);
  noiseGain.connect(dest);
  // Randomize offset slightly so repeated snares sound organic, never machine-gun phasing
  const maxOffset = Math.max(0, noise.buffer.duration - decaySec - 0.1);
  noise.start(time, Math.random() * maxOffset, decaySec + 0.03);
}

function triggerClap(vc: VoiceTriggerContext, level: number): void {
  const { ctx, dest, buffers, kit, time, params } = vc;
  const ratio = semitoneRatio(params.tune);
  const tailDecay = 0.12 + params.decay * 0.34;

  const noise = ctx.createBufferSource();
  noise.buffer = kit === 'lofi' ? buffers.pinkNoise : buffers.whiteNoise;

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime((kit === 'lofi' ? 980 : 1220) * Math.sqrt(ratio), time);
  bp.Q.setValueAtTime(kit === '909' ? 1.5 : 2.1, time);

  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(520, time);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, time);

  // Classic TR-808 4-tap flam envelope
  const tapOffsets = [0, 0.011, 0.022, 0.033];
  for (let i = 0; i < tapOffsets.length; i++) {
    const t = time + tapOffsets[i];
    const peak = i === tapOffsets.length - 1 ? level * 0.95 : level * 0.78;
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(peak, t + 0.0015);
    if (i < tapOffsets.length - 1) {
      env.gain.exponentialRampToValueAtTime(0.06 * level, t + 0.0095);
    }
  }
  env.gain.exponentialRampToValueAtTime(0.001, time + 0.035 + tailDecay);

  noise.connect(bp);
  bp.connect(hp);
  hp.connect(env);
  env.connect(dest);

  const dur = 0.05 + tailDecay;
  const maxOffset = Math.max(0, noise.buffer.duration - dur - 0.1);
  noise.start(time, Math.random() * maxOffset, dur);
}

function triggerClosedHat(vc: VoiceTriggerContext, level: number): void {
  const { ctx, dest, buffers, kit, time, params } = vc;
  const ratio = semitoneRatio(params.tune);
  const decaySec = 0.025 + params.decay * 0.095;

  const src = ctx.createBufferSource();
  src.buffer = buffers.metallic;
  src.playbackRate.setValueAtTime(
    (kit === 'lofi' ? 0.82 : kit === 'electro' ? 1.18 : 1.0) * ratio,
    time
  );

  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(kit === 'lofi' ? 4600 : 7200, time);

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(kit === 'lofi' ? 6800 : 10200, time);
  bp.Q.setValueAtTime(0.8, time);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.linearRampToValueAtTime(level * 0.72, time + 0.0015);
  gain.gain.exponentialRampToValueAtTime(0.001, time + decaySec);

  src.connect(hp);
  hp.connect(bp);
  bp.connect(gain);
  gain.connect(dest);

  const maxOffset = Math.max(0, src.buffer.duration - decaySec - 0.15);
  src.start(time, Math.random() * maxOffset, decaySec + 0.02);
}

function triggerOpenHat(vc: VoiceTriggerContext, level: number): void {
  const { ctx, dest, buffers, kit, time, params } = vc;
  const ratio = semitoneRatio(params.tune);
  const decaySec = 0.16 + params.decay * 0.56;

  const src = ctx.createBufferSource();
  src.buffer = buffers.metallic;
  src.playbackRate.setValueAtTime(
    (kit === 'lofi' ? 0.84 : kit === 'electro' ? 1.14 : 1.0) * ratio,
    time
  );

  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.setValueAtTime(kit === 'lofi' ? 4200 : 6600, time);

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(kit === 'lofi' ? 6400 : 9400, time);
  bp.Q.setValueAtTime(0.65, time);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, time);
  env.gain.linearRampToValueAtTime(level * 0.68, time + 0.003);
  env.gain.exponentialRampToValueAtTime(0.001, time + decaySec);

  // Separate choke gain node so closed hi-hat can cleanly mute this ringing open hat
  const choke = ctx.createGain();
  choke.gain.setValueAtTime(1.0, time);

  src.connect(hp);
  hp.connect(bp);
  bp.connect(env);
  env.connect(choke);
  choke.connect(dest);

  const stopTime = time + decaySec + 0.04;
  vc.registerOpenHat(choke, stopTime);
  src.start(time, 0, decaySec + 0.03);
}

function triggerLowTom(vc: VoiceTriggerContext, level: number): void {
  const { ctx, dest, kit, time, params } = vc;
  const ratio = semitoneRatio(params.tune);
  const decaySec = 0.14 + params.decay * 0.42;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = kit === 'electro' ? 'triangle' : 'sine';

  const startHz = (kit === '909' ? 168 : 148) * ratio;
  const endHz = (kit === '909' ? 86 : 72) * ratio;

  osc.frequency.setValueAtTime(startHz, time);
  osc.frequency.exponentialRampToValueAtTime(Math.max(35, endHz), time + 0.085);

  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.linearRampToValueAtTime(level * 0.92, time + 0.003);
  gain.gain.exponentialRampToValueAtTime(0.001, time + decaySec);

  osc.connect(gain);
  gain.connect(dest);
  osc.start(time);
  osc.stop(time + decaySec + 0.03);
}

function triggerRim(vc: VoiceTriggerContext, level: number): void {
  const { ctx, dest, kit, time, params } = vc;
  const ratio = semitoneRatio(params.tune);
  const decaySec = 0.025 + params.decay * 0.06;

  // Dual woody resonant ping (TR-808 Rimshot character)
  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  osc1.type = 'triangle';
  osc2.type = 'square';

  osc1.frequency.setValueAtTime((kit === 'lofi' ? 410 : 480) * ratio, time);
  osc2.frequency.setValueAtTime((kit === 'lofi' ? 1320 : 1680) * ratio, time);

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(1650 * Math.sqrt(ratio), time);
  bp.Q.setValueAtTime(3.2, time);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.linearRampToValueAtTime(level * 0.85, time + 0.001);
  gain.gain.exponentialRampToValueAtTime(0.001, time + decaySec);

  osc1.connect(bp);
  osc2.connect(bp);
  bp.connect(gain);
  gain.connect(dest);

  osc1.start(time);
  osc2.start(time);
  osc1.stop(time + decaySec + 0.02);
  osc2.stop(time + decaySec + 0.02);
}

function triggerCowbell(vc: VoiceTriggerContext, level: number): void {
  const { ctx, dest, kit, time, params } = vc;
  const ratio = semitoneRatio(params.tune);
  const decaySec = 0.08 + params.decay * 0.34;

  // Iconic TR-808 dual square wave cowbell (540Hz + 800Hz)
  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  osc1.type = 'square';
  osc2.type = 'square';
  osc1.frequency.setValueAtTime((kit === 'lofi' ? 495 : 540) * ratio, time);
  osc2.frequency.setValueAtTime((kit === 'lofi' ? 735 : 800) * ratio, time);

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime((kit === 'lofi' ? 740 : 840) * ratio, time);
  bp.Q.setValueAtTime(2.6, time);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, time);
  gain.gain.linearRampToValueAtTime(level * 0.62, time + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.001, time + decaySec);

  osc1.connect(bp);
  osc2.connect(bp);
  bp.connect(gain);
  gain.connect(dest);

  osc1.start(time);
  osc2.start(time);
  osc1.stop(time + decaySec + 0.03);
  osc2.stop(time + decaySec + 0.03);
}

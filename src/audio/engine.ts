import {
  KitId,
  StepVelocity,
  TRACKS,
  TrackId,
  TrackParams,
  VELOCITY_GAIN,
} from './types';
import {
  createSharedBuffers,
  SharedAudioBuffers,
  triggerDrumVoice,
} from './voices';

export interface SchedulerSnapshot {
  bpm: number;
  swing: number; // 0..75 (%)
  stepsCount: 16 | 32;
  kit: KitId;
  grid: StepVelocity[][]; // [trackIndex][stepIndex]
  trackParams: TrackParams[];
}

export interface ScheduledVisualEvent {
  step: number;
  time: number;
}

/**
 * Pure timing helper (exported for unit testing):
 * Computes the exact scheduled audio offset (seconds) for an odd 16th-note step
 * given BPM and swing percentage (0..75).
 *
 * At 0% swing: odd 16th lands dead-center (50/50 straight).
 * At 50% swing: odd 16th lands on triplet feel (~66.7%).
 * At 75% swing: heavy Dilla / MPC pocket (~75%).
 */
export function computeStepSwingDelay(
  stepIndex: number,
  bpm: number,
  swingPercent: number
): number {
  if (stepIndex % 2 === 0 || swingPercent <= 0) return 0;
  const clamped = Math.max(0, Math.min(75, swingPercent));
  const sixteenthDuration = 60 / bpm / 4;
  // 50% swing -> 1/3 of a 16th delay (exact triplet swing: 2:1 ratio)
  // 75% swing -> 0.5 of a 16th delay (3:1 heavy groove)
  return sixteenthDuration * (clamped / 100) * (2 / 3);
}

export function getSixteenthDuration(bpm: number): number {
  return 60 / Math.max(40, Math.min(240, bpm)) / 4;
}

export class DrumAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private buffers: SharedAudioBuffers | null = null;
  private unlocked = false;

  // Lookahead scheduler state
  private isPlaying = false;
  private timerId: number | null = null;
  private nextStepTime = 0; // Unswung base grid time of nextStep
  private nextStep = 0;
  private readonly lookaheadMs = 20;
  private readonly scheduleAheadSec = 0.1;

  // Open hi-hat choke tracking
  private activeOpenHats: Array<{ gain: GainNode; stopTime: number }> = [];

  // Visual step queue consumed by requestAnimationFrame in UI
  private visualQueue: ScheduledVisualEvent[] = [];
  private getSnapshot: () => SchedulerSnapshot;
  private meterBuffer = new Uint8Array(64);

  constructor(getSnapshot: () => SchedulerSnapshot) {
    this.getSnapshot = getSnapshot;
  }

  public ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      this.ctx = new AudioCtx({ latencyHint: 'interactive' });

      this.buffers = createSharedBuffers(this.ctx);

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.88;

      const softClip = this.ctx.createWaveShaper();
      softClip.curve = this.buffers.saturationCurve;
      softClip.oversample = '2x';

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -9;
      this.compressor.knee.value = 12;
      this.compressor.ratio.value = 3.5;
      this.compressor.attack.value = 0.003;
      this.compressor.release.value = 0.11;

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 128;
      this.analyser.smoothingTimeConstant = 0.72;

      this.masterGain.connect(softClip);
      softClip.connect(this.compressor);
      this.compressor.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    if (!this.unlocked && this.ctx) {
      this.unlocked = true;
      // Silent 1-sample unlock for iOS Safari
      try {
        const silent = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
        const src = this.ctx.createBufferSource();
        src.buffer = silent;
        src.connect(this.ctx.destination);
        src.start(0);
      } catch {
        // Ignore if context is not ready yet
      }
    }

    return this.ctx;
  }

  public setMasterVolume(vol: number): void {
    const clamped = Math.max(0, Math.min(1.2, vol));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(clamped, this.ctx.currentTime, 0.015);
    }
  }

  public start(): void {
    const ctx = this.ensureContext();
    if (this.isPlaying) return;

    this.isPlaying = true;
    this.nextStep = 0;
    this.visualQueue.length = 0;
    this.nextStepTime = ctx.currentTime + 0.04;

    this.schedulerTick();
    this.timerId = window.setInterval(() => this.schedulerTick(), this.lookaheadMs);
  }

  public stop(): void {
    this.isPlaying = false;
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    this.visualQueue.length = 0;
    if (this.ctx) {
      this.chokeOpenHat(this.ctx.currentTime);
    }
  }

  public toggle(): boolean {
    if (this.isPlaying) {
      this.stop();
    } else {
      this.start();
    }
    return this.isPlaying;
  }

  public getPlaying(): boolean {
    return this.isPlaying;
  }

  public previewTrack(trackIndex: number, velocity: StepVelocity = 2): void {
    this.triggerTrackGain(trackIndex, VELOCITY_GAIN[velocity]);
  }

  /**
   * Triggers a drum voice immediately with continuous normalized gain (0.1..1.25)
   * for expressive multi-touch drum pads and note repeat.
   */
  public triggerTrackGain(trackIndex: number, velocityGain: number): void {
    const ctx = this.ensureContext();
    if (!this.masterGain || !this.buffers) return;

    const snap = this.getSnapshot();
    const meta = TRACKS[trackIndex];
    const params = snap.trackParams[trackIndex];
    if (!meta || !params) return;

    const clamped = Math.max(0.1, Math.min(1.25, velocityGain));
    triggerDrumVoice(meta.id, {
      ctx,
      dest: this.masterGain,
      buffers: this.buffers,
      kit: snap.kit,
      time: ctx.currentTime + 0.002,
      velocity: clamped,
      params,
      chokeOpenHat: (t) => this.chokeOpenHat(t),
      registerOpenHat: (g, stopT) => this.registerOpenHat(g, stopT),
    });
  }

  /**
   * Returns the nearest 16th-note step index to the current audio clock time
   * for tight live overdub recording from the multi-touch drum pads.
   */
  public getNearestStep(bpm: number, stepsCount: 16 | 32): number {
    if (!this.ctx || !this.isPlaying) return 0;
    const sixteenth = getSixteenthDuration(bpm);
    const now = this.ctx.currentTime;
    // nextStep is scheduled at nextStepTime; work backwards to find the closest step to `now`
    const stepsAhead = (this.nextStepTime - now) / sixteenth;
    const rawStep = Math.round(this.nextStep - stepsAhead);
    return ((rawStep % stepsCount) + stepsCount) % stepsCount;
  }

  /**
   * Called on requestAnimationFrame by the UI.
   * Returns the latest step index whose audio time has arrived, or null if unchanged.
   */
  public consumeVisualStep(): number | null {
    if (!this.ctx || !this.isPlaying) return null;
    const now = this.ctx.currentTime;
    let latest: number | null = null;
    while (this.visualQueue.length > 0 && this.visualQueue[0].time <= now + 0.012) {
      latest = this.visualQueue.shift()!.step;
    }
    return latest;
  }

  /** Returns normalized RMS output level (0..1) for subtle hardware LED meter. */
  public getMeterLevel(): number {
    if (!this.analyser || !this.isPlaying) return 0;
    this.analyser.getByteTimeDomainData(this.meterBuffer);
    let sumSq = 0;
    for (let i = 0; i < this.meterBuffer.length; i++) {
      const norm = (this.meterBuffer[i] - 128) / 128;
      sumSq += norm * norm;
    }
    const rms = Math.sqrt(sumSq / this.meterBuffer.length);
    return Math.min(1, rms * 2.6);
  }

  private schedulerTick(): void {
    if (!this.isPlaying || !this.ctx || !this.masterGain || !this.buffers) return;

    const now = this.ctx.currentTime;
    // Recover gracefully if tab was backgrounded on mobile
    if (this.nextStepTime < now - 0.2) {
      this.nextStepTime = now + 0.03;
    }

    const snap = this.getSnapshot();
    const hasSolo = snap.trackParams.some((p) => p.solo);

    while (this.nextStepTime < now + this.scheduleAheadSec) {
      const step = this.nextStep % snap.stepsCount;
      const swingDelay = computeStepSwingDelay(step, snap.bpm, snap.swing);
      const triggerTime = this.nextStepTime + swingDelay;

      this.scheduleStep(step, triggerTime, snap, hasSolo);
      this.visualQueue.push({ step, time: triggerTime });

      // Advance base (unswung) grid time
      this.nextStepTime += getSixteenthDuration(snap.bpm);
      this.nextStep = (step + 1) % snap.stepsCount;
    }
  }

  private scheduleStep(
    step: number,
    time: number,
    snap: SchedulerSnapshot,
    hasSolo: boolean
  ): void {
    if (!this.ctx || !this.masterGain || !this.buffers) return;

    for (let t = 0; t < TRACKS.length; t++) {
      const vel = snap.grid[t]?.[step] ?? 0;
      if (vel === 0) continue;

      const params = snap.trackParams[t];
      if (hasSolo ? !params.solo : params.muted) continue;

      const trackId: TrackId = TRACKS[t].id;
      triggerDrumVoice(trackId, {
        ctx: this.ctx,
        dest: this.masterGain,
        buffers: this.buffers,
        kit: snap.kit,
        time,
        velocity: VELOCITY_GAIN[vel],
        params,
        chokeOpenHat: (at) => this.chokeOpenHat(at),
        registerOpenHat: (g, stopT) => this.registerOpenHat(g, stopT),
      });
    }
  }

  private registerOpenHat(gain: GainNode, stopTime: number): void {
    const now = this.ctx?.currentTime ?? 0;
    this.activeOpenHats = this.activeOpenHats.filter((h) => h.stopTime > now);
    this.activeOpenHats.push({ gain, stopTime });
  }

  private chokeOpenHat(time: number): void {
    for (const h of this.activeOpenHats) {
      try {
        h.gain.gain.cancelScheduledValues(time);
        h.gain.gain.setTargetAtTime(0.0001, time, 0.008);
      } catch {
        // Already disconnected
      }
    }
    this.activeOpenHats.length = 0;
  }
}

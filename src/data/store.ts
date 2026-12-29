import {
  KitId,
  StepVelocity,
  TRACKS,
  TrackParams,
} from '../audio/types';
import { SchedulerSnapshot } from '../audio/engine';
import { PRESET_PATTERNS, presetToGrid } from './patterns';

export type BrushMode = 'normal' | 'accent' | 'ghost';

export interface SequencerState {
  presetId: string;
  bpm: number;
  swing: number; // 0..75
  stepsCount: 16 | 32;
  activeBar: 0 | 1; // 0 = steps 1-16, 1 = steps 17-32
  kit: KitId;
  brush: BrushMode;
  masterVolume: number;
  grid: StepVelocity[][]; // 8 x 32
  trackParams: TrackParams[];
}

interface UndoEntry {
  grid: StepVelocity[][];
  stepsCount: 16 | 32;
}

const STORAGE_KEY = 'grid808_state_v1';
const MAX_UNDO = 40;

function cloneGrid(grid: StepVelocity[][]): StepVelocity[][] {
  return grid.map((row) => row.slice());
}

export function defaultTrackParams(): TrackParams[] {
  return TRACKS.map((t) => ({
    volume: t.defaultVolume,
    tune: t.defaultTune,
    decay: t.defaultDecay,
    muted: false,
    solo: false,
  }));
}

export function brushToVelocity(brush: BrushMode): StepVelocity {
  if (brush === 'accent') return 3;
  if (brush === 'ghost') return 1;
  return 2;
}

export class SequencerStore {
  public state: SequencerState;
  private undoStack: UndoEntry[] = [];
  private listeners = new Set<() => void>();
  private persistTimer: number | null = null;

  constructor() {
    this.state = this.loadInitialState();
  }

  public subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(persist = true): void {
    for (const fn of this.listeners) fn();
    if (persist) this.schedulePersist();
  }

  public getSchedulerSnapshot(): SchedulerSnapshot {
    return {
      bpm: this.state.bpm,
      swing: this.state.swing,
      stepsCount: this.state.stepsCount,
      kit: this.state.kit,
      grid: this.state.grid,
      trackParams: this.state.trackParams,
    };
  }

  public pushUndo(): void {
    this.undoStack.push({
      grid: cloneGrid(this.state.grid),
      stepsCount: this.state.stepsCount,
    });
    if (this.undoStack.length > MAX_UNDO) {
      this.undoStack.shift();
    }
  }

  public canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  public undo(): boolean {
    const entry = this.undoStack.pop();
    if (!entry) return false;
    this.state.grid = entry.grid;
    this.state.stepsCount = entry.stepsCount;
    if (this.state.stepsCount === 16) this.state.activeBar = 0;
    this.emit();
    return true;
  }

  public loadPreset(presetId: string): void {
    const preset = PRESET_PATTERNS.find((p) => p.id === presetId);
    if (!preset) return;
    this.pushUndo();
    this.state.presetId = preset.id;
    this.state.bpm = preset.bpm;
    this.state.swing = preset.swing;
    this.state.kit = preset.kit;
    this.state.stepsCount = preset.stepsCount;
    this.state.activeBar = 0;
    this.state.grid = presetToGrid(preset);
    this.emit();
  }

  public stepPreset(delta: number): void {
    const idx = PRESET_PATTERNS.findIndex((p) => p.id === this.state.presetId);
    const nextIdx =
      ((idx < 0 ? 0 : idx) + delta + PRESET_PATTERNS.length) %
      PRESET_PATTERNS.length;
    this.loadPreset(PRESET_PATTERNS[nextIdx].id);
  }

  public setBpm(bpm: number): void {
    const next = Math.round(Math.max(50, Math.min(220, bpm)));
    if (next === this.state.bpm) return;
    this.state.bpm = next;
    this.emit();
  }

  public setSwing(swing: number): void {
    const next = Math.round(Math.max(0, Math.min(75, swing)));
    if (next === this.state.swing) return;
    this.state.swing = next;
    this.emit();
  }

  public setKit(kit: KitId): void {
    if (this.state.kit === kit) return;
    this.state.kit = kit;
    this.emit();
  }

  public setBrush(brush: BrushMode): void {
    if (this.state.brush === brush) return;
    this.state.brush = brush;
    this.emit(false);
  }

  public setStepsCount(count: 16 | 32): void {
    if (this.state.stepsCount === count) return;
    this.pushUndo();
    if (count === 32) {
      // Copy bar A to bar B if bar B is completely empty
      const barBEmpty = this.state.grid.every((row) =>
        row.slice(16, 32).every((v) => v === 0)
      );
      if (barBEmpty) {
        for (let t = 0; t < this.state.grid.length; t++) {
          for (let s = 0; s < 16; s++) {
            this.state.grid[t][s + 16] = this.state.grid[t][s];
          }
        }
      }
    } else {
      this.state.activeBar = 0;
    }
    this.state.stepsCount = count;
    this.emit();
  }

  public setActiveBar(bar: 0 | 1): void {
    if (this.state.stepsCount === 16 && bar === 1) return;
    if (this.state.activeBar === bar) return;
    this.state.activeBar = bar;
    this.emit(false);
  }

  public setMasterVolume(vol: number): void {
    this.state.masterVolume = Math.max(0, Math.min(1.2, vol));
    this.emit();
  }

  public setCell(trackIdx: number, stepIdx: number, vel: StepVelocity): boolean {
    const row = this.state.grid[trackIdx];
    if (!row || stepIdx < 0 || stepIdx >= 32) return false;
    if (row[stepIdx] === vel) return false;
    row[stepIdx] = vel;
    this.state.presetId = 'custom';
    this.schedulePersist();
    return true;
  }

  public clearAll(): void {
    this.pushUndo();
    for (let t = 0; t < this.state.grid.length; t++) {
      this.state.grid[t].fill(0);
    }
    this.state.presetId = 'custom';
    this.emit();
  }

  public clearTrack(trackIdx: number): void {
    const row = this.state.grid[trackIdx];
    if (!row) return;
    this.pushUndo();
    row.fill(0);
    this.state.presetId = 'custom';
    this.emit();
  }

  public updateTrackParam(
    trackIdx: number,
    patch: Partial<TrackParams>
  ): void {
    const tp = this.state.trackParams[trackIdx];
    if (!tp) return;
    Object.assign(tp, patch);
    this.emit();
  }

  /**
   * Generates a musical drum groove (structured kick/snare/hat probabilities)
   * instead of unstructured random chaos.
   */
  public randomizeGroove(): void {
    this.pushUndo();
    const len = this.state.stepsCount;
    const g = this.state.grid;
    for (let t = 0; t < g.length; t++) g[t].fill(0);

    const fourOnFloor = Math.random() < 0.35;
    for (let s = 0; s < len; s++) {
      const m = s % 16;
      // Kick
      if (m === 0) g[0][s] = 3;
      else if (fourOnFloor && m % 4 === 0) g[0][s] = 3;
      else if (!fourOnFloor && (m === 10 || m === 6) && Math.random() < 0.65)
        g[0][s] = 2;
      else if (m % 2 === 0 && Math.random() < 0.14) g[0][s] = 2;
      else if (Math.random() < 0.08) g[0][s] = 1;

      // Snare / Clap on backbeat
      if (m === 4 || m === 12) {
        g[1][s] = 3;
        if (Math.random() < 0.65) g[2][s] = 2;
      } else if ((m === 7 || m === 15) && Math.random() < 0.35) {
        g[1][s] = 1;
      }

      // Closed & Open Hi-Hat
      if (m % 2 === 0) {
        g[3][s] = Math.random() < 0.2 ? 3 : 2;
      } else if (Math.random() < 0.45) {
        g[3][s] = Math.random() < 0.5 ? 1 : 2;
      }
      if ((m === 2 || m === 10 || m === 14) && Math.random() < 0.35) {
        g[4][s] = 2;
        g[3][s] = 0;
      }

      // Tom / Rim / Cowbell accents
      if (m >= 12 && Math.random() < 0.22) g[5][s] = Math.random() < 0.4 ? 2 : 1;
      if ((m === 3 || m === 6 || m === 11) && Math.random() < 0.3) g[6][s] = 2;
      if ((m === 0 || m === 6 || m === 10) && Math.random() < 0.18) g[7][s] = 1;
    }

    this.state.presetId = 'custom';
    this.emit();
  }

  /**
   * Subtly mutates existing hits for instant live-jam variations & fills.
   */
  public mutateGroove(): void {
    this.pushUndo();
    const len = this.state.stepsCount;
    const g = this.state.grid;
    // Flip ~5 musical ghost/accent cells across hats, perc, kick
    for (let k = 0; k < 6; k++) {
      const t = Math.floor(Math.random() * TRACKS.length);
      const s = Math.floor(Math.random() * len);
      // Preserve beat-1 kick and primary backbeat snares
      if (t === 0 && s % 16 === 0) continue;
      if (t === 1 && (s % 16 === 4 || s % 16 === 12)) continue;
      if (g[t][s] > 0) {
        g[t][s] = Math.random() < 0.4 ? 1 : 0;
      } else {
        g[t][s] = Math.random() < 0.35 ? 1 : 2;
      }
    }
    this.state.presetId = 'custom';
    this.emit();
  }

  private loadInitialState(): SequencerState {
    const first = PRESET_PATTERNS[0];
    const fallback: SequencerState = {
      presetId: first.id,
      bpm: first.bpm,
      swing: first.swing,
      stepsCount: first.stepsCount,
      activeBar: 0,
      kit: first.kit,
      brush: 'normal',
      masterVolume: 0.9,
      grid: presetToGrid(first),
      trackParams: defaultTrackParams(),
    };

    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw) as Partial<SequencerState>;
      if (
        !Array.isArray(parsed.grid) ||
        parsed.grid.length !== TRACKS.length
      ) {
        return fallback;
      }
      return {
        ...fallback,
        presetId: typeof parsed.presetId === 'string' ? parsed.presetId : fallback.presetId,
        bpm: typeof parsed.bpm === 'number' ? Math.max(50, Math.min(220, parsed.bpm)) : fallback.bpm,
        swing: typeof parsed.swing === 'number' ? Math.max(0, Math.min(75, parsed.swing)) : fallback.swing,
        stepsCount: parsed.stepsCount === 32 ? 32 : 16,
        activeBar: 0,
        kit:
          parsed.kit === '808' ||
          parsed.kit === '909' ||
          parsed.kit === 'lofi' ||
          parsed.kit === 'electro'
            ? parsed.kit
            : fallback.kit,
        masterVolume:
          typeof parsed.masterVolume === 'number' ? parsed.masterVolume : 0.9,
        grid: parsed.grid.map((row) =>
          Array.from({ length: 32 }, (_, i) => {
            const v = row[i];
            return v === 1 || v === 2 || v === 3 ? v : 0;
          })
        ),
        trackParams:
          Array.isArray(parsed.trackParams) &&
          parsed.trackParams.length === TRACKS.length
            ? parsed.trackParams.map((tp, idx) => ({
                volume: typeof tp.volume === 'number' ? tp.volume : TRACKS[idx].defaultVolume,
                tune: typeof tp.tune === 'number' ? tp.tune : 0,
                decay: typeof tp.decay === 'number' ? tp.decay : TRACKS[idx].defaultDecay,
                muted: Boolean(tp.muted),
                solo: Boolean(tp.solo),
              }))
            : defaultTrackParams(),
      };
    } catch {
      return fallback;
    }
  }

  private schedulePersist(): void {
    if (this.persistTimer !== null) return;
    this.persistTimer = window.setTimeout(() => {
      this.persistTimer = null;
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      } catch {
        // Ignore storage quota errors
      }
    }, 250);
  }
}

export type TrackId =
  | 'kick'
  | 'snare'
  | 'clap'
  | 'closedHat'
  | 'openHat'
  | 'lowTom'
  | 'rim'
  | 'cowbell';

export type KitId = '808' | '909' | 'lofi' | 'electro';

/** 0 = off, 1 = ghost, 2 = normal, 3 = accent */
export type StepVelocity = 0 | 1 | 2 | 3;

export interface TrackMeta {
  id: TrackId;
  short: string;
  name: string;
  color: string;
  keyHint: string;
  defaultVolume: number;
  defaultTune: number; // -12 to +12 semitones
  defaultDecay: number; // 0.1 to 1.0
}

export interface TrackParams {
  volume: number; // 0..1.2
  tune: number; // -12..+12 semitones
  decay: number; // 0.1..1.0
  muted: boolean;
  solo: boolean;
}

export const TRACKS: readonly TrackMeta[] = [
  {
    id: 'kick',
    short: 'BD',
    name: 'Kick',
    color: '#ff4d2e',
    keyHint: '1',
    defaultVolume: 1.0,
    defaultTune: 0,
    defaultDecay: 0.65,
  },
  {
    id: 'snare',
    short: 'SD',
    name: 'Snare',
    color: '#ff9500',
    keyHint: '2',
    defaultVolume: 0.9,
    defaultTune: 0,
    defaultDecay: 0.5,
  },
  {
    id: 'clap',
    short: 'CP',
    name: 'Clap',
    color: '#ffd000',
    keyHint: '3',
    defaultVolume: 0.82,
    defaultTune: 0,
    defaultDecay: 0.55,
  },
  {
    id: 'closedHat',
    short: 'CH',
    name: 'Closed Hat',
    color: '#00d9a3',
    keyHint: '4',
    defaultVolume: 0.72,
    defaultTune: 0,
    defaultDecay: 0.35,
  },
  {
    id: 'openHat',
    short: 'OH',
    name: 'Open Hat',
    color: '#00b4ff',
    keyHint: '5',
    defaultVolume: 0.68,
    defaultTune: 0,
    defaultDecay: 0.6,
  },
  {
    id: 'lowTom',
    short: 'LT',
    name: 'Low Tom',
    color: '#8f6bff',
    keyHint: '6',
    defaultVolume: 0.85,
    defaultTune: 0,
    defaultDecay: 0.55,
  },
  {
    id: 'rim',
    short: 'RS',
    name: 'Rimshot',
    color: '#f255b8',
    keyHint: '7',
    defaultVolume: 0.78,
    defaultTune: 0,
    defaultDecay: 0.3,
  },
  {
    id: 'cowbell',
    short: 'CB',
    name: 'Cowbell',
    color: '#7ee787',
    keyHint: '8',
    defaultVolume: 0.65,
    defaultTune: 0,
    defaultDecay: 0.45,
  },
] as const;

export const TRACK_INDEX: Record<TrackId, number> = {
  kick: 0,
  snare: 1,
  clap: 2,
  closedHat: 3,
  openHat: 4,
  lowTom: 5,
  rim: 6,
  cowbell: 7,
};

export const VELOCITY_GAIN: Record<StepVelocity, number> = {
  0: 0,
  1: 0.38,
  2: 0.78,
  3: 1.12,
};

export const KITS: readonly { id: KitId; label: string }[] = [
  { id: '808', label: '808' },
  { id: '909', label: '909' },
  { id: 'lofi', label: 'Lo-Fi' },
  { id: 'electro', label: 'Electro' },
] as const;

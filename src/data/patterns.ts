import { KitId, StepVelocity, TRACKS, TrackId } from '../audio/types';

export interface PresetPattern {
  id: string;
  name: string;
  genre: string;
  bpm: number;
  swing: number; // 0..75
  kit: KitId;
  stepsCount: 16 | 32;
  /** Encoded pattern rows: '.' = off, 'g' = ghost, 'x' = normal, 'X' = accent */
  rows: Partial<Record<TrackId, string>>;
}

const CHAR_TO_VEL: Record<string, StepVelocity> = {
  '.': 0,
  '-': 0,
  '0': 0,
  g: 1,
  '1': 1,
  x: 2,
  '2': 2,
  X: 3,
  '3': 3,
};

/**
 * Decodes a compact 16- or 32-step pattern string (ignoring spaces/bars)
 * into a 32-element StepVelocity array. If a 16-step string is provided,
 * Bar B mirrors Bar A so expanding to 32 steps keeps the groove intact.
 */
export function decodePatternRow(encoded?: string): StepVelocity[] {
  const out: StepVelocity[] = new Array<StepVelocity>(32).fill(0);
  if (!encoded) return out;

  const cleaned = encoded.replace(/[\s|]/g, '');
  if (cleaned.length === 0) return out;

  for (let i = 0; i < Math.min(32, cleaned.length); i++) {
    out[i] = CHAR_TO_VEL[cleaned[i]] ?? 0;
  }
  if (cleaned.length <= 16) {
    for (let i = 0; i < 16; i++) {
      out[i + 16] = out[i];
    }
  }
  return out;
}

export function presetToGrid(preset: PresetPattern): StepVelocity[][] {
  return TRACKS.map((t) => decodePatternRow(preset.rows[t.id]));
}

export const PRESET_PATTERNS: readonly PresetPattern[] = [
  {
    id: 'boom-bap-808',
    name: '808 Boom Bap',
    genre: 'Hip-Hop',
    bpm: 92,
    swing: 36,
    kit: '808',
    stepsCount: 16,
    rows: {
      kick:      'X... .... ..x. ..g.',
      snare:     '.... X..g .... X..g',
      clap:      '.... x... .... x...',
      closedHat: 'x.gx x.gx x.gx x.g.',
      openHat:   '.... .... .... ..x.',
      lowTom:    '.... .... .... ...g',
      rim:       '..g. .... .g.. ....',
      cowbell:   '.... .... .... ....',
    },
  },
  {
    id: 'chicago-house',
    name: 'Chicago House',
    genre: 'House',
    bpm: 124,
    swing: 22,
    kit: '909',
    stepsCount: 16,
    rows: {
      kick:      'X... X... X... X...',
      snare:     '.... x... .... x..g',
      clap:      '.... X... .... X...',
      closedHat: 'g.g. g.g. g.g. g.gx',
      openHat:   '..X. ..X. ..X. ..X.',
      lowTom:    '.... ..g. .... .g..',
      rim:       '...g ..x. ...g ....',
      cowbell:   '.... ...g .... .g..',
    },
  },
  {
    id: 'uk-garage',
    name: '2-Step Garage',
    genre: 'UKG',
    bpm: 132,
    swing: 54,
    kit: '909',
    stepsCount: 16,
    rows: {
      kick:      'X... .... ..X. ....',
      snare:     '.... X..g .... X...',
      clap:      '.... x... .... X..g',
      closedHat: '..x. .gx. ..x. .gx.',
      openHat:   '..g. .... ..x. ....',
      lowTom:    '.... ...g .... ..g.',
      rim:       '.g.. ..x. .g.. ...x',
      cowbell:   '.... .... .... ....',
    },
  },
  {
    id: 'detroit-techno',
    name: 'Detroit Warehouse',
    genre: 'Techno',
    bpm: 134,
    swing: 6,
    kit: '909',
    stepsCount: 16,
    rows: {
      kick:      'X... X... X... X..g',
      snare:     '.... x... .... x...',
      clap:      '.... X... .... X...',
      closedHat: 'gxxg gxxg gxxg gxxg',
      openHat:   '..x. ..x. ..x. ..X.',
      lowTom:    '...x ..x. ...x .x..',
      rim:       '.... ..g. .g.. ....',
      cowbell:   'x..g ..x. .... .x..',
    },
  },
  {
    id: 'electro-funk',
    name: 'Planet Electro',
    genre: 'Electro',
    bpm: 116,
    swing: 14,
    kit: 'electro',
    stepsCount: 16,
    rows: {
      kick:      'X... ..X. ..x. ....',
      snare:     '.... X... .... X...',
      clap:      '.... x... .... X..g',
      closedHat: 'x.xx x.xx x.xx x.g.',
      openHat:   '.... .... .... ..x.',
      lowTom:    '.... .... .... ..xx',
      rim:       '..x. .... ...g ....',
      cowbell:   'X..x ..X. x..x ..x.',
    },
  },
  {
    id: 'trap-bounce',
    name: 'Midnight Trap',
    genre: 'Trap',
    bpm: 140,
    swing: 8,
    kit: '808',
    stepsCount: 32,
    rows: {
      kick:      'X... .... ..X. .... | X..x .... ..X. ....',
      snare:     '.... .... X... .... | .... .... X... ...g',
      clap:      '.... .... X... .... | .... .... X... ....',
      closedHat: 'x.x. x.xx x.x. xxxx | x.x. xxx. x.x. xggx',
      openHat:   '.... x... .... .... | .... x... .... ..x.',
      lowTom:    '.... .... .... ..g. | .... .... .... .x..',
      rim:       '.... ..g. .... .... | ...g .... .... ..x.',
      cowbell:   '.... .... .... .... | .... .... .... ....',
    },
  },
  {
    id: 'dilla-pocket',
    name: 'Dilla Pocket',
    genre: 'Neo-Soul',
    bpm: 86,
    swing: 64,
    kit: 'lofi',
    stepsCount: 16,
    rows: {
      kick:      'X..g ...x ..X. ....',
      snare:     '.... X... .g.. X..g',
      clap:      '.... .... .... g...',
      closedHat: 'x.gx x.gx x.gx x.gx',
      openHat:   '.... .... .... ..g.',
      lowTom:    '.... ..g. .... ....',
      rim:       '..x. .... ...g ....',
      cowbell:   '.... .... .... ....',
    },
  },
  {
    id: 'jungle-break',
    name: 'Amen Breakbeat',
    genre: 'Jungle',
    bpm: 160,
    swing: 10,
    kit: '909',
    stepsCount: 32,
    rows: {
      kick:      'X.x. .... ..X. .... | X.x. .... .x.. ....',
      snare:     '.... X..g .g.. X..g | .... X..g .g.X ..x.',
      clap:      '.... .... .... .... | .... .... .... X...',
      closedHat: 'x.x. x.x. x.x. x.x. | x.x. x.x. x.x. x.x.',
      openHat:   '.... .... .... ..x. | .... .... ..x. ....',
      lowTom:    '.... .... .... .... | .... .... .... ..xx',
      rim:       '..g. .... ..g. .... | ..g. .... .... ....',
      cowbell:   '.... .... .... .... | .... .... .... ....',
    },
  },
  {
    id: 'dembow-reggaeton',
    name: 'Perreo Dembow',
    genre: 'Reggaeton',
    bpm: 96,
    swing: 6,
    kit: '808',
    stepsCount: 16,
    rows: {
      kick:      'X... X... X... X...',
      snare:     '...X ..x. ...X ..x.',
      clap:      '.... .... ...g ..x.',
      closedHat: 'x.gx x.gx x.gx x.gx',
      openHat:   '.... .... .... ..g.',
      lowTom:    '...x ..x. ...x ..x.',
      rim:       '..g. .... ..g. ....',
      cowbell:   'x... ..g. x... ..g.',
    },
  },
  {
    id: 'afrobeat-groove',
    name: 'Lagos Afrobeat',
    genre: 'Afrobeat',
    bpm: 112,
    swing: 28,
    kit: '808',
    stepsCount: 16,
    rows: {
      kick:      'X... ..x. .x.. ..x.',
      snare:     '.... g..X .... g..x',
      clap:      '.... .... ...x ....',
      closedHat: 'x.gx x.gx x.gx x.gx',
      openHat:   '.... ..g. .... ..x.',
      lowTom:    '.... x... ..x. .x..',
      rim:       'X..x ..X. ..x. x...',
      cowbell:   'x..g .x.. x..g .x..',
    },
  },
  {
    id: 'synthwave-drive',
    name: 'Outrun Drive',
    genre: 'Synthwave',
    bpm: 118,
    swing: 0,
    kit: 'electro',
    stepsCount: 16,
    rows: {
      kick:      'X... .... X.x. ....',
      snare:     '.... X... .... X...',
      clap:      '.... X... .... X...',
      closedHat: 'x.x. x.x. x.x. x.xx',
      openHat:   '..x. .... ..x. ....',
      lowTom:    '.... .... .... ..xx',
      rim:       '.... .... .... ....',
      cowbell:   '.... ..g. .... ..g.',
    },
  },
  {
    id: 'bossa-latin',
    name: 'Rio Bossa',
    genre: 'Latin',
    bpm: 122,
    swing: 16,
    kit: 'lofi',
    stepsCount: 16,
    rows: {
      kick:      'X..x X..x X..x X..x',
      snare:     '.... ..g. .... .g..',
      clap:      '.... .... .... ....',
      closedHat: 'x.gx x.gx x.gx x.gx',
      openHat:   '.... .... ...g ....',
      lowTom:    '.... ..x. .... ..x.',
      rim:       'X..x ..X. ..x. .x..',
      cowbell:   'x... ..x. .x.. ..x.',
    },
  },
];

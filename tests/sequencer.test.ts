import test from 'node:test';
import assert from 'node:assert/strict';
import { computeStepSwingDelay, getSixteenthDuration } from '../src/audio/engine';
import { PRESET_PATTERNS, decodePatternRow, presetToGrid } from '../src/data/patterns';
import { TRACKS } from '../src/audio/types';
import { computePadVelocity, rollIntervalMs } from '../src/ui/pads';

test('swing delay math matches straight, triplet (50%), and heavy (75%) timing', () => {
  const bpm = 120;
  const sixteenth = getSixteenthDuration(bpm);
  assert.equal(sixteenth, 0.125);

  // Even steps never receive swing delay
  assert.equal(computeStepSwingDelay(0, bpm, 50), 0);
  assert.equal(computeStepSwingDelay(2, bpm, 75), 0);

  // 0% swing = straight timing
  assert.equal(computeStepSwingDelay(1, bpm, 0), 0);

  // 50% swing = exact 2:1 triplet ratio (1/3 of a 16th delay)
  const tripletDelay = computeStepSwingDelay(1, bpm, 50);
  assert.ok(Math.abs(tripletDelay - sixteenth / 3) < 1e-9);

  // 75% swing = 3:1 heavy groove (0.5 of a 16th delay)
  const heavyDelay = computeStepSwingDelay(3, bpm, 75);
  assert.ok(Math.abs(heavyDelay - sixteenth * 0.5) < 1e-9);
});

test('decodePatternRow handles 16-step mirroring and 32-step patterns with velocities', () => {
  const row16 = decodePatternRow('X..g x... .... ....');
  assert.equal(row16.length, 32);
  assert.equal(row16[0], 3);
  assert.equal(row16[3], 1);
  assert.equal(row16[4], 2);
  // Bar B mirrors Bar A for 16-step patterns
  assert.equal(row16[16], 3);
  assert.equal(row16[19], 1);
  assert.equal(row16[20], 2);

  const row32 = decodePatternRow('X... .... .... .... | .... .... .... ...x');
  assert.equal(row32[0], 3);
  assert.equal(row32[16], 0);
  assert.equal(row32[31], 2);
});

test('all 12 preprogrammed presets compile cleanly to 8x32 grids with valid BPM and swing', () => {
  assert.ok(PRESET_PATTERNS.length >= 12);
  const seenIds = new Set<string>();

  for (const preset of PRESET_PATTERNS) {
    assert.ok(!seenIds.has(preset.id), `Duplicate preset id: ${preset.id}`);
    seenIds.add(preset.id);
    assert.ok(preset.bpm >= 50 && preset.bpm <= 220);
    assert.ok(preset.swing >= 0 && preset.swing <= 75);

    const grid = presetToGrid(preset);
    assert.equal(grid.length, TRACKS.length);
    let totalHits = 0;
    for (const row of grid) {
      assert.equal(row.length, 32);
      for (const v of row) {
        assert.ok(v === 0 || v === 1 || v === 2 || v === 3);
        if (v > 0) totalHits++;
      }
    }
    assert.ok(totalHits >= 8, `Preset ${preset.id} should have musical hits`);
  }
});

test('multi-touch drum pad velocity mapping and BPM-synced note repeat intervals', () => {
  // Top of pad = accent, middle = normal hit, bottom = soft/ghost
  const top = computePadVelocity(0.05);
  assert.equal(top.stepVel, 3);
  assert.ok(top.gain > 1.1);

  const mid = computePadVelocity(0.5);
  assert.equal(mid.stepVel, 2);
  assert.ok(mid.gain >= 0.85 && mid.gain <= 0.95);

  const bottom = computePadVelocity(0.95);
  assert.equal(bottom.stepVel, 1);
  assert.ok(bottom.gain < 0.7);

  // At 120 BPM: 1/4 = 500ms -> 1/8 = 250ms, 1/16 = 125ms, 1/32 = 62.5ms
  assert.equal(rollIntervalMs(120, 'off'), 0);
  assert.equal(rollIntervalMs(120, '8'), 250);
  assert.equal(rollIntervalMs(120, '16'), 125);
  assert.equal(rollIntervalMs(120, '32'), 62.5);
});

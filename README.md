# GRID-808 — Web Audio Drum Machine

A high-performance, mobile-first Web Audio drum machine & step sequencer built with zero runtime framework overhead and pure synthesized analog-style drum voices.

## Highlights

- **Sample-Accurate Web Audio Lookahead Scheduler** — Decouples audio scheduling (`20ms` timer, `100ms` lookahead) from 60/120fps `requestAnimationFrame` UI rendering for jitter-free grooves on mobile and desktop.
- **Zero-Allocation Drum Synthesis** — 8 synthesized drum voices (`Kick`, `Snare`, `Clap`, `Closed Hat`, `Open Hat`, `Low Tom`, `Rimshot`, `Cowbell`) using pre-baked noise & TR-808 6-oscillator inharmonic metallic buffers, real hi-hat choke groups, soft-clip saturation, and master glue compression.
- **4 Sound Kits** — `808`, `909`, `Lo-Fi`, and `Electro`, plus per-track `Volume`, `Tune` (±12st), `Decay`, `Mute`, and `Solo`.
- **12 Preprogrammed Patterns** — Boom Bap, Chicago House, 2-Step Garage, Detroit Techno, Electro Funk, Midnight Trap (32-step), Dilla Pocket, Amen Breakbeat (32-step), Reggaeton Dembow, Lagos Afrobeat, Outrun Synthwave, and Rio Bossa.
- **Real-Time Musical Swing (0%–75%)** — Smoothly slides off-beat 16th steps from straight timing through MPC triplet swing to heavy Dilla pockets while playing.
- **Mobile-First Touch-Drag Sequencing**:
  - Smart paint/erase drag gestures with `touch-action: none`
  - Gapless horizontal interpolation for fast thumb swipes
  - Smart horizontal row-lock assist (prevents bleeding into neighboring rows during fast horizontal sweeps, releases smoothly on vertical sweeps)
  - 3 velocity brushes (`Ghost`, `Hit`, `Accent`)
  - 1-tap `Big 8` mobile zoom mode with automatic page-follow
  - Tap Tempo, `16`/`32` step bars, `Mutate`, `Groove` generator, and `Undo`

## Development

```bash
npm install
npm run dev
```

## Build & Test

```bash
npm run build
npm test
```

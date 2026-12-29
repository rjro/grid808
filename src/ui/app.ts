import { DrumAudioEngine } from '../audio/engine';
import { KITS, KitId, StepVelocity, TRACKS } from '../audio/types';
import { PRESET_PATTERNS } from '../data/patterns';
import { BrushMode, brushToVelocity, SequencerStore } from '../data/store';
import { DrumPadSection } from './pads';

function swingFeelLabel(swing: number): string {
  if (swing <= 2) return 'Straight';
  if (swing <= 18) return 'Light';
  if (swing <= 38) return 'Groove';
  if (swing <= 56) return 'MPC';
  return 'Dilla';
}

export class DrumMachineApp {
  private root: HTMLElement;
  private store: SequencerStore;
  private engine: DrumAudioEngine;

  // Cached DOM references for zero-re-render 60/120fps playhead & touch paint
  private playBtn!: HTMLButtonElement;
  private playLabel!: HTMLSpanElement;
  private meterFill!: HTMLDivElement;
  private presetSelect!: HTMLSelectElement;
  private bpmValEl!: HTMLSpanElement;
  private bpmSlider!: HTMLInputElement;
  private swingValEl!: HTMLSpanElement;
  private swingTagEl!: HTMLSpanElement;
  private swingSlider!: HTMLInputElement;
  private undoBtn!: HTMLButtonElement;
  private mixToggleBtn!: HTMLButtonElement;
  private mixerPanel!: HTMLElement;
  private gridCard!: HTMLElement;
  private toolbarEl!: HTMLElement;
  private padSectionEl!: HTMLElement;
  private padSection!: DrumPadSection;
  private stepGridEl!: HTMLElement;
  private lastRecUndoAt = 0;
  private barSwitchGroup!: HTMLElement;
  private zoomBtn!: HTMLButtonElement;

  private stepNumEls: HTMLDivElement[] = [];
  private cellMatrix: HTMLButtonElement[][] = []; // [trackIdx][0..15 visible col]
  private trackRowEls: HTMLDivElement[] = [];
  private trackPadEls: HTMLButtonElement[] = [];
  private trackMuteEls: HTMLButtonElement[] = [];

  // UI-only view state
  private mixerOpen = false;
  private zoom8 = false;
  private zoomPage: 0 | 1 = 0; // 0 = cols 0..7, 1 = cols 8..15
  private currentPlayheadCol = -1;
  private rafId: number | null = null;
  private tapTimestamps: number[] = [];

  // Touch/Pointer drag-paint state
  private isDragging = false;
  private dragPointerId: number | null = null;
  private dragPaintVel: StepVelocity = 2;
  private dragStartTrack = 0;
  private dragStartY = 0;
  private dragRowLocked = true;
  private dragLastTrack = -1;
  private dragLastCol = -1;

  constructor(root: HTMLElement) {
    this.root = root;
    this.store = new SequencerStore();
    this.engine = new DrumAudioEngine(() => this.store.getSchedulerSnapshot());

    this.renderShell();
    this.bindEvents();
    this.syncAllUI();

    this.store.subscribe(() => this.syncAllUI());
    this.startVisualLoop();
  }

  private renderShell(): void {
    const presetOptions = PRESET_PATTERNS.map(
      (p) => `<option value="${p.id}">${p.genre} — ${p.name} (${p.bpm} BPM)</option>`
    ).join('');

    const kitButtons = KITS.map(
      (k) => `<button type="button" class="seg-btn" data-kit="${k.id}">${k.label}</button>`
    ).join('');

    this.root.innerHTML = `
      <div class="app-shell">
        <header class="topbar">
          <div class="brand">
            <div class="brand-mark" aria-hidden="true">
              <span></span><span></span><span></span><span></span>
            </div>
            <div>
              <div class="brand-title">GRID-808</div>
              <div class="brand-sub">Web Audio Groovebox</div>
            </div>
          </div>
          <div class="topbar-right">
            <div class="meter-wrap" title="Output Level">
              <div class="meter-fill" id="meterFill"></div>
            </div>
            <div class="seg-group" id="kitGroup" role="radiogroup" aria-label="Drum Kit">
              ${kitButtons}
            </div>
          </div>
        </header>

        <section class="deck" aria-label="Transport and Tempo Controls">
          <div class="deck-row-primary">
            <button type="button" class="play-btn" id="playBtn" aria-label="Play or Stop">
              <span class="led"></span>
              <span id="playLabel">PLAY</span>
            </button>

            <div class="preset-box">
              <button type="button" class="icon-btn" id="prevPresetBtn" aria-label="Previous pattern">‹</button>
              <select class="preset-select" id="presetSelect" aria-label="Pattern preset">
                <option value="custom">Custom Pattern</option>
                ${presetOptions}
              </select>
              <button type="button" class="icon-btn" id="nextPresetBtn" aria-label="Next pattern">›</button>
            </div>
          </div>

          <div class="deck-row-sliders">
            <div class="control-card">
              <div class="control-head">
                <span class="control-label">Tempo</span>
                <div class="control-value-group">
                  <button type="button" class="mini-btn" id="bpmDecBtn" aria-label="Decrease BPM">−</button>
                  <span class="control-val" id="bpmVal">92 BPM</span>
                  <button type="button" class="mini-btn" id="bpmIncBtn" aria-label="Increase BPM">+</button>
                  <button type="button" class="mini-btn tap-btn" id="tapBtn">TAP</button>
                </div>
              </div>
              <input type="range" class="fader" id="bpmSlider" min="50" max="220" step="1" value="92" aria-label="BPM" />
            </div>

            <div class="control-card">
              <div class="control-head">
                <span class="control-label">Swing</span>
                <div class="control-value-group">
                  <span class="swing-tag" id="swingTag">Groove</span>
                  <span class="control-val" id="swingVal">36%</span>
                </div>
              </div>
              <input type="range" class="fader fader-swing" id="swingSlider" min="0" max="75" step="1" value="36" aria-label="Swing percentage" />
            </div>
          </div>
        </section>

        <section class="pad-section" id="padSection" aria-label="Multi-Touch Drum Pads"></section>

        <section class="toolbar" id="toolbar" aria-label="Pattern Editing Tools">
          <div class="toolbar-left">
            <div class="seg-group" id="brushGroup" role="radiogroup" aria-label="Paint Velocity">
              <button type="button" class="brush-btn" data-brush="ghost">
                <span class="brush-dot ghost"></span>Ghost
              </button>
              <button type="button" class="brush-btn" data-brush="normal">
                <span class="brush-dot normal"></span>Hit
              </button>
              <button type="button" class="brush-btn" data-brush="accent">
                <span class="brush-dot accent"></span>Accent
              </button>
            </div>

            <div class="seg-group" id="lenGroup" aria-label="Pattern Length">
              <button type="button" class="seg-btn" data-len="16">16</button>
              <button type="button" class="seg-btn" data-len="32">32</button>
            </div>

            <div class="seg-group" id="barGroup" aria-label="Bar Selector">
              <button type="button" class="seg-btn" data-bar="0">Bar A</button>
              <button type="button" class="seg-btn" data-bar="1">Bar B</button>
            </div>

            <button type="button" class="action-btn mobile-zoom-btn" id="zoomBtn">Big 8</button>
          </div>

          <div class="toolbar-right">
            <button type="button" class="action-btn" id="mixToggleBtn">Mix</button>
            <button type="button" class="action-btn" id="mutateBtn" title="Subtle musical variation">Mutate</button>
            <button type="button" class="action-btn" id="randBtn" title="Generate new drum groove">Groove</button>
            <button type="button" class="action-btn" id="undoBtn" title="Undo (Cmd/Ctrl+Z)">Undo</button>
            <button type="button" class="action-btn" id="clearBtn" title="Clear all steps">Clear</button>
          </div>
        </section>

        <section class="grid-card" id="gridCard" aria-label="Step Sequencer">
          <div class="grid-hint-bar">
            <span>Drag across pads to paint or erase · Tap instrument to audition</span>
            <div class="page-tabs seg-group" id="pageTabs">
              <button type="button" class="seg-btn is-active" data-page="0">1–8</button>
              <button type="button" class="seg-btn" data-page="1">9–16</button>
            </div>
          </div>

          <div class="step-header-row">
            <div class="step-header-spacer">INST</div>
            <div class="step-numbers" id="stepNumbers"></div>
          </div>

          <div class="step-grid" id="stepGrid"></div>
        </section>

        <section class="mixer-panel" id="mixerPanel" aria-label="Track Mixer">
          <div class="mixer-header">
            <span class="mixer-title">Voice Mixer &amp; Sound Shaping</span>
            <button type="button" class="mini-btn" id="resetMixBtn">Reset Voices</button>
          </div>
          <div class="mixer-grid" id="mixerGrid"></div>
        </section>

        <footer class="footer-bar">
          <span>Zero-latency Web Audio synth · Multi-touch MPC pads · Lookahead clock</span>
          <span class="desktop-only">
            <span class="kbd">Space</span> Play &nbsp;
            <span class="kbd">Q–R / A–F</span> or <span class="kbd">1–8</span> Pads &nbsp;
            <span class="kbd">⌘Z</span> Undo
          </span>
        </footer>
      </div>
    `;

    // Cache DOM refs
    this.playBtn = this.root.querySelector('#playBtn')!;
    this.playLabel = this.root.querySelector('#playLabel')!;
    this.meterFill = this.root.querySelector('#meterFill')!;
    this.presetSelect = this.root.querySelector('#presetSelect')!;
    this.bpmValEl = this.root.querySelector('#bpmVal')!;
    this.bpmSlider = this.root.querySelector('#bpmSlider')!;
    this.swingValEl = this.root.querySelector('#swingVal')!;
    this.swingTagEl = this.root.querySelector('#swingTag')!;
    this.swingSlider = this.root.querySelector('#swingSlider')!;
    this.undoBtn = this.root.querySelector('#undoBtn')!;
    this.mixToggleBtn = this.root.querySelector('#mixToggleBtn')!;
    this.mixerPanel = this.root.querySelector('#mixerPanel')!;
    this.toolbarEl = this.root.querySelector('#toolbar')!;
    this.padSectionEl = this.root.querySelector('#padSection')!;
    this.gridCard = this.root.querySelector('#gridCard')!;
    this.stepGridEl = this.root.querySelector('#stepGrid')!;
    this.barSwitchGroup = this.root.querySelector('#barGroup')!;
    this.zoomBtn = this.root.querySelector('#zoomBtn')!;

    this.padSection = new DrumPadSection(this.padSectionEl, {
      getBpm: () => this.store.state.bpm,
      onTrigger: (trackIdx, velocityGain, stepVel) => {
        this.engine.triggerTrackGain(trackIdx, velocityGain);
        this.flashTrackPad(trackIdx);
        this.maybeOverdubHit(trackIdx, stepVel);
      },
      onRecToggle: (armed) => {
        if (armed && !this.engine.getPlaying()) {
          this.engine.start();
          this.updatePlayButton(true);
        }
      },
      onExpandToggle: (expanded) => {
        this.toolbarEl.classList.toggle('is-hidden-for-pads', expanded);
        this.gridCard.classList.toggle('is-hidden-for-pads', expanded);
      },
    });

    this.buildStepGridDOM();
    this.buildMixerDOM();
  }

  private buildStepGridDOM(): void {
    const stepNumbersEl = this.root.querySelector('#stepNumbers')!;
    this.stepNumEls = [];
    for (let col = 0; col < 16; col++) {
      const div = document.createElement('div');
      div.className = 'step-num';
      if (col % 4 === 0) div.classList.add('is-beat');
      if (col > 0 && col % 4 === 0) div.classList.add('is-group-start');
      div.textContent = String(col + 1);
      stepNumbersEl.appendChild(div);
      this.stepNumEls.push(div);
    }

    this.cellMatrix = [];
    this.trackRowEls = [];
    this.trackPadEls = [];
    this.trackMuteEls = [];

    TRACKS.forEach((track, tIdx) => {
      const row = document.createElement('div');
      row.className = 'track-row';
      row.style.setProperty('--track-color', track.color);

      const head = document.createElement('div');
      head.className = 'track-head';

      const padBtn = document.createElement('button');
      padBtn.type = 'button';
      padBtn.className = 'track-pad-btn';
      padBtn.dataset.auditionTrack = String(tIdx);
      padBtn.innerHTML = `
        <span class="track-short">${track.short}</span>
        <span class="track-name">${track.name}</span>
      `;

      const muteBtn = document.createElement('button');
      muteBtn.type = 'button';
      muteBtn.className = 'track-mute-btn';
      muteBtn.dataset.muteTrack = String(tIdx);
      muteBtn.title = `Mute ${track.name}`;
      muteBtn.textContent = 'M';

      head.appendChild(padBtn);
      head.appendChild(muteBtn);

      const stepsWrap = document.createElement('div');
      stepsWrap.className = 'track-steps';
      stepsWrap.dataset.trackRow = String(tIdx);

      const rowCells: HTMLButtonElement[] = [];
      for (let col = 0; col < 16; col++) {
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'step-cell';
        if (Math.floor(col / 4) % 2 === 1) cell.classList.add('is-alt-beat');
        if (col > 0 && col % 4 === 0) cell.classList.add('is-group-start');
        cell.dataset.track = String(tIdx);
        cell.dataset.col = String(col);
        cell.dataset.vel = '0';
        cell.setAttribute('aria-label', `${track.name} step ${col + 1}`);
        stepsWrap.appendChild(cell);
        rowCells.push(cell);
      }

      row.appendChild(head);
      row.appendChild(stepsWrap);
      this.stepGridEl.appendChild(row);

      this.cellMatrix.push(rowCells);
      this.trackRowEls.push(row);
      this.trackPadEls.push(padBtn);
      this.trackMuteEls.push(muteBtn);
    });
  }

  private buildMixerDOM(): void {
    const mixerGrid = this.root.querySelector('#mixerGrid')!;
    mixerGrid.innerHTML = '';

    TRACKS.forEach((track, tIdx) => {
      const strip = document.createElement('div');
      strip.className = 'mix-strip';
      strip.style.setProperty('--track-color', track.color);
      strip.dataset.mixTrack = String(tIdx);

      strip.innerHTML = `
        <div class="mix-strip-head">
          <span class="mix-strip-name">${track.short} · ${track.name}</span>
          <div class="mix-strip-btns">
            <button type="button" class="mix-pill" data-mix-mute="${tIdx}">M</button>
            <button type="button" class="mix-pill" data-mix-solo="${tIdx}">S</button>
            <button type="button" class="mix-pill" data-mix-clear="${tIdx}">Clr</button>
          </div>
        </div>
        <label class="mix-slider-row">
          <span>Vol</span>
          <input type="range" class="fader" data-mix-vol="${tIdx}" min="0" max="120" step="1" />
          <span data-mix-vol-val="${tIdx}">100%</span>
        </label>
        <label class="mix-slider-row">
          <span>Tune</span>
          <input type="range" class="fader" data-mix-tune="${tIdx}" min="-12" max="12" step="1" />
          <span data-mix-tune-val="${tIdx}">0st</span>
        </label>
        <label class="mix-slider-row">
          <span>Decay</span>
          <input type="range" class="fader" data-mix-decay="${tIdx}" min="10" max="100" step="1" />
          <span data-mix-decay-val="${tIdx}">50%</span>
        </label>
      `;

      mixerGrid.appendChild(strip);
    });
  }

  private bindEvents(): void {
    // Unlock audio context on any first touch/click anywhere
    const unlockOnce = () => {
      this.engine.ensureContext();
      window.removeEventListener('pointerdown', unlockOnce);
    };
    window.addEventListener('pointerdown', unlockOnce, { passive: true });

    // Play / Stop
    this.playBtn.addEventListener('click', () => {
      const playing = this.engine.toggle();
      this.updatePlayButton(playing);
      if (!playing) this.clearPlayhead();
    });

    // Presets
    this.presetSelect.addEventListener('change', () => {
      if (this.presetSelect.value !== 'custom') {
        this.store.loadPreset(this.presetSelect.value);
      }
    });
    this.root.querySelector('#prevPresetBtn')!.addEventListener('click', () => {
      this.store.stepPreset(-1);
    });
    this.root.querySelector('#nextPresetBtn')!.addEventListener('click', () => {
      this.store.stepPreset(1);
    });

    // BPM
    this.bpmSlider.addEventListener('input', () => {
      this.store.setBpm(Number(this.bpmSlider.value));
    });
    this.root.querySelector('#bpmDecBtn')!.addEventListener('click', () => {
      this.store.setBpm(this.store.state.bpm - 1);
    });
    this.root.querySelector('#bpmIncBtn')!.addEventListener('click', () => {
      this.store.setBpm(this.store.state.bpm + 1);
    });
    this.root.querySelector('#tapBtn')!.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.handleTapTempo();
    });

    // Swing
    this.swingSlider.addEventListener('input', () => {
      this.store.setSwing(Number(this.swingSlider.value));
    });

    // Kit selector
    this.root.querySelector('#kitGroup')!.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-kit]');
      if (!btn) return;
      this.store.setKit(btn.dataset.kit as KitId);
      this.engine.previewTrack(0, 3);
    });

    // Brush selector
    this.root.querySelector('#brushGroup')!.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-brush]');
      if (!btn) return;
      this.store.setBrush(btn.dataset.brush as BrushMode);
    });

    // Length 16 / 32
    this.root.querySelector('#lenGroup')!.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-len]');
      if (!btn) return;
      this.store.setStepsCount(Number(btn.dataset.len) as 16 | 32);
    });

    // Bar A / B
    this.barSwitchGroup.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-bar]');
      if (!btn) return;
      this.store.setActiveBar(Number(btn.dataset.bar) as 0 | 1);
    });

    // Mobile Zoom 8 toggle + page tabs
    this.zoomBtn.addEventListener('click', () => {
      this.zoom8 = !this.zoom8;
      this.applyZoomVisibility();
    });
    this.root.querySelector('#pageTabs')!.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-page]');
      if (!btn) return;
      this.zoomPage = Number(btn.dataset.page) as 0 | 1;
      this.applyZoomVisibility();
    });

    // Quick actions
    this.mixToggleBtn.addEventListener('click', () => {
      this.mixerOpen = !this.mixerOpen;
      this.mixerPanel.classList.toggle('is-open', this.mixerOpen);
      this.mixToggleBtn.classList.toggle('is-active', this.mixerOpen);
    });
    this.root.querySelector('#mutateBtn')!.addEventListener('click', () => {
      this.store.mutateGroove();
    });
    this.root.querySelector('#randBtn')!.addEventListener('click', () => {
      this.store.randomizeGroove();
    });
    this.undoBtn.addEventListener('click', () => {
      this.store.undo();
    });
    this.root.querySelector('#clearBtn')!.addEventListener('click', () => {
      this.store.clearAll();
    });

    // Track audition & quick mute buttons
    this.stepGridEl.addEventListener('pointerdown', (e) => {
      const target = e.target as HTMLElement;

      const audBtn = target.closest<HTMLButtonElement>('[data-audition-track]');
      if (audBtn) {
        e.preventDefault();
        const tIdx = Number(audBtn.dataset.auditionTrack);
        this.triggerPadPreview(tIdx);
        return;
      }

      const muteBtn = target.closest<HTMLButtonElement>('[data-mute-track]');
      if (muteBtn) {
        e.preventDefault();
        const tIdx = Number(muteBtn.dataset.muteTrack);
        const cur = this.store.state.trackParams[tIdx].muted;
        this.store.updateTrackParam(tIdx, { muted: !cur });
        return;
      }

      // Step cell drag-paint start
      const cell = target.closest<HTMLButtonElement>('.step-cell');
      if (cell) {
        e.preventDefault();
        this.beginGridDrag(e, cell);
      }
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.isDragging || e.pointerId !== this.dragPointerId) return;
      e.preventDefault();
      this.continueGridDrag(e);
    }, { passive: false });

    const endDrag = (e: PointerEvent) => {
      if (!this.isDragging || e.pointerId !== this.dragPointerId) return;
      this.isDragging = false;
      this.dragPointerId = null;
      this.dragLastTrack = -1;
      this.dragLastCol = -1;
      this.syncPresetAndUndo();
    };
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
    // Belt-and-suspenders guard against iOS Safari rubber-band scrolling during grid drag
    this.stepGridEl.addEventListener(
      'touchmove',
      (e) => {
        if (this.isDragging) e.preventDefault();
      },
      { passive: false }
    );

    // Mixer controls
    this.mixerPanel.addEventListener('input', (e) => {
      const el = e.target as HTMLInputElement;
      if (el.dataset.mixVol !== undefined) {
        const tIdx = Number(el.dataset.mixVol);
        this.store.updateTrackParam(tIdx, { volume: Number(el.value) / 100 });
      } else if (el.dataset.mixTune !== undefined) {
        const tIdx = Number(el.dataset.mixTune);
        this.store.updateTrackParam(tIdx, { tune: Number(el.value) });
      } else if (el.dataset.mixDecay !== undefined) {
        const tIdx = Number(el.dataset.mixDecay);
        this.store.updateTrackParam(tIdx, { decay: Number(el.value) / 100 });
      }
    });

    this.mixerPanel.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const muteBtn = target.closest<HTMLButtonElement>('[data-mix-mute]');
      if (muteBtn) {
        const tIdx = Number(muteBtn.dataset.mixMute);
        const cur = this.store.state.trackParams[tIdx].muted;
        this.store.updateTrackParam(tIdx, { muted: !cur });
        return;
      }
      const soloBtn = target.closest<HTMLButtonElement>('[data-mix-solo]');
      if (soloBtn) {
        const tIdx = Number(soloBtn.dataset.mixSolo);
        const cur = this.store.state.trackParams[tIdx].solo;
        this.store.updateTrackParam(tIdx, { solo: !cur });
        return;
      }
      const clearBtn = target.closest<HTMLButtonElement>('[data-mix-clear]');
      if (clearBtn) {
        this.store.clearTrack(Number(clearBtn.dataset.mixClear));
        return;
      }
      if (target.id === 'resetMixBtn') {
        TRACKS.forEach((t, idx) => {
          this.store.updateTrackParam(idx, {
            volume: t.defaultVolume,
            tune: t.defaultTune,
            decay: t.defaultDecay,
            muted: false,
            solo: false,
          });
        });
      }
    });

    // Keyboard shortcuts (desktop)
    window.addEventListener('keydown', (e) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      if (e.code === 'Space') {
        e.preventDefault();
        const playing = this.engine.toggle();
        this.updatePlayButton(playing);
        if (!playing) this.clearPlayhead();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        this.store.undo();
      } else if (e.key >= '1' && e.key <= '8') {
        if (!e.repeat) this.padSection.triggerFromKeyboard(Number(e.key) - 1);
      } else {
        const keyMap: Record<string, number> = {
          q: 0,
          w: 1,
          e: 2,
          r: 3,
          a: 4,
          s: 5,
          d: 6,
          f: 7,
        };
        const mapped = keyMap[e.key.toLowerCase()];
        if (mapped !== undefined && !e.repeat) {
          this.padSection.triggerFromKeyboard(mapped);
        }
      }
    });
  }

  private beginGridDrag(e: PointerEvent, cell: HTMLButtonElement): void {
    this.engine.ensureContext();
    const tIdx = Number(cell.dataset.track);
    const col = Number(cell.dataset.col);
    const stepIdx = this.colToStep(col);
    const currentVel = this.store.state.grid[tIdx][stepIdx];
    const brushVel = brushToVelocity(this.store.state.brush);

    // Smart toggle: if pressing a cell that is already active with the same brush
    // (or any active velocity in Normal brush), drag enters Erase mode; else Paint mode.
    const shouldErase =
      this.store.state.brush === 'normal'
        ? currentVel > 0
        : currentVel === brushVel;

    this.store.pushUndo();
    this.isDragging = true;
    this.dragPointerId = e.pointerId;
    this.dragPaintVel = shouldErase ? 0 : brushVel;
    this.dragStartTrack = tIdx;
    this.dragStartY = e.clientY;
    this.dragRowLocked = true;
    this.dragLastTrack = tIdx;
    this.dragLastCol = col;

    this.paintCell(tIdx, col, this.dragPaintVel, true);
  }

  private continueGridDrag(e: PointerEvent): void {
    // Release horizontal row-lock if user deliberately sweeps vertically across tracks
    if (this.dragRowLocked && Math.abs(e.clientY - this.dragStartY) > 36) {
      this.dragRowLocked = false;
    }

    let hitCell: HTMLButtonElement | null = null;
    if (this.dragRowLocked) {
      // Sample X at the starting row's Y so finger jitter never smears neighboring tracks
      const el = document.elementFromPoint(e.clientX, this.dragStartY);
      hitCell = el?.closest<HTMLButtonElement>('.step-cell') ?? null;
    } else {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      hitCell = el?.closest<HTMLButtonElement>('.step-cell') ?? null;
    }

    if (!hitCell) return;
    const tIdx = this.dragRowLocked
      ? this.dragStartTrack
      : Number(hitCell.dataset.track);
    const col = Number(hitCell.dataset.col);

    if (tIdx === this.dragLastTrack && col === this.dragLastCol) return;

    // Gapless horizontal interpolation when swiping quickly across a row
    if (tIdx === this.dragLastTrack && this.dragLastCol >= 0) {
      const dir = col > this.dragLastCol ? 1 : -1;
      for (let c = this.dragLastCol + dir; c !== col + dir; c += dir) {
        this.paintCell(tIdx, c, this.dragPaintVel, false);
      }
    } else {
      this.paintCell(tIdx, col, this.dragPaintVel, true);
    }

    this.dragLastTrack = tIdx;
    this.dragLastCol = col;
  }

  private paintCell(
    tIdx: number,
    col: number,
    vel: StepVelocity,
    isFirstTap: boolean
  ): void {
    const stepIdx = this.colToStep(col);
    const changed = this.store.setCell(tIdx, stepIdx, vel);
    if (!changed) return;

    const cellEl = this.cellMatrix[tIdx]?.[col];
    if (cellEl) {
      cellEl.dataset.vel = String(vel);
    }

    // Tactile feedback & audition when painting while stopped
    if (vel > 0 && !this.engine.getPlaying() && isFirstTap) {
      this.engine.previewTrack(tIdx, vel);
      this.flashTrackPad(tIdx);
    }
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(5);
      } catch {
        // Ignore on unsupported browsers
      }
    }
  }

  private colToStep(col: number): number {
    return this.store.state.activeBar * 16 + col;
  }

  private triggerPadPreview(tIdx: number): void {
    this.engine.previewTrack(tIdx, 3);
    this.flashTrackPad(tIdx);
    this.padSection.flashPad(tIdx, 0.5, 0.25);
  }

  private maybeOverdubHit(tIdx: number, vel: StepVelocity): void {
    if (!this.padSection.isRecArmed() || !this.engine.getPlaying()) return;
    const now = performance.now();
    if (now - this.lastRecUndoAt > 1200) {
      this.store.pushUndo();
      this.lastRecUndoAt = now;
    }
    const step = this.engine.getNearestStep(
      this.store.state.bpm,
      this.store.state.stepsCount
    );
    const changed = this.store.setCell(tIdx, step, vel);
    if (!changed) return;

    const barOffset = this.store.state.activeBar * 16;
    const col = step - barOffset;
    if (col >= 0 && col < 16) {
      const cellEl = this.cellMatrix[tIdx]?.[col];
      if (cellEl) cellEl.dataset.vel = String(vel);
    }
    this.syncPresetAndUndo();
  }

  private flashTrackPad(tIdx: number): void {
    const el = this.trackPadEls[tIdx];
    if (!el) return;
    el.classList.add('is-hit');
    window.setTimeout(() => el.classList.remove('is-hit'), 110);
  }

  private handleTapTempo(): void {
    const now = performance.now();
    if (
      this.tapTimestamps.length > 0 &&
      now - this.tapTimestamps[this.tapTimestamps.length - 1] > 2000
    ) {
      this.tapTimestamps.length = 0;
    }
    this.tapTimestamps.push(now);
    if (this.tapTimestamps.length > 5) this.tapTimestamps.shift();

    if (this.tapTimestamps.length >= 2) {
      let sum = 0;
      for (let i = 1; i < this.tapTimestamps.length; i++) {
        sum += this.tapTimestamps[i] - this.tapTimestamps[i - 1];
      }
      const avgMs = sum / (this.tapTimestamps.length - 1);
      this.store.setBpm(Math.round(60000 / avgMs));
    }
  }

  private updatePlayButton(playing: boolean): void {
    this.playBtn.classList.toggle('is-playing', playing);
    this.playLabel.textContent = playing ? 'STOP' : 'PLAY';
  }

  private syncPresetAndUndo(): void {
    this.presetSelect.value = this.store.state.presetId;
    this.undoBtn.disabled = !this.store.canUndo();
  }

  private applyZoomVisibility(): void {
    this.gridCard.classList.toggle('is-zoom8', this.zoom8);
    this.zoomBtn.classList.toggle('is-active', this.zoom8);

    const startCol = this.zoomPage * 8;
    const endCol = startCol + 8;
    for (let col = 0; col < 16; col++) {
      const hidden = this.zoom8 && (col < startCol || col >= endCol);
      this.stepNumEls[col].classList.toggle('is-hidden-page', hidden);
      for (let t = 0; t < TRACKS.length; t++) {
        this.cellMatrix[t][col].classList.toggle('is-hidden-page', hidden);
      }
    }

    this.root
      .querySelectorAll<HTMLButtonElement>('#pageTabs [data-page]')
      .forEach((btn) => {
        btn.classList.toggle(
          'is-active',
          Number(btn.dataset.page) === this.zoomPage
        );
      });
  }

  private syncAllUI(): void {
    const st = this.store.state;

    // Transport & Sliders
    this.presetSelect.value = st.presetId;
    this.bpmValEl.textContent = `${st.bpm} BPM`;
    this.bpmSlider.value = String(st.bpm);
    this.swingValEl.textContent = `${st.swing}%`;
    this.swingTagEl.textContent = swingFeelLabel(st.swing);
    this.swingSlider.value = String(st.swing);
    this.undoBtn.disabled = !this.store.canUndo();

    // Kit segmented buttons
    this.root
      .querySelectorAll<HTMLButtonElement>('#kitGroup [data-kit]')
      .forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.kit === st.kit);
      });

    // Brush segmented buttons
    this.root
      .querySelectorAll<HTMLButtonElement>('#brushGroup [data-brush]')
      .forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.brush === st.brush);
      });

    // Length & Bar buttons
    this.root
      .querySelectorAll<HTMLButtonElement>('#lenGroup [data-len]')
      .forEach((btn) => {
        btn.classList.toggle('is-active', Number(btn.dataset.len) === st.stepsCount);
      });
    this.barSwitchGroup.style.display = st.stepsCount === 32 ? 'inline-flex' : 'none';
    this.root
      .querySelectorAll<HTMLButtonElement>('#barGroup [data-bar]')
      .forEach((btn) => {
        btn.classList.toggle('is-active', Number(btn.dataset.bar) === st.activeBar);
      });

    // Step numbers reflect Bar A (1..16) or Bar B (17..32)
    const offset = st.activeBar * 16;
    for (let col = 0; col < 16; col++) {
      this.stepNumEls[col].textContent = String(offset + col + 1);
    }

    // Sync grid cells and mute/solo visual states
    const hasSolo = st.trackParams.some((p) => p.solo);
    for (let t = 0; t < TRACKS.length; t++) {
      const tp = st.trackParams[t];
      const silenced = hasSolo ? !tp.solo : tp.muted;
      this.trackRowEls[t].classList.toggle('is-muted', silenced);
      this.trackMuteEls[t].classList.toggle('is-muted', tp.muted);

      for (let col = 0; col < 16; col++) {
        const vel = st.grid[t][offset + col];
        const cell = this.cellMatrix[t][col];
        if (cell.dataset.vel !== String(vel)) {
          cell.dataset.vel = String(vel);
        }
      }

      // Mixer controls
      const volInput = this.mixerPanel.querySelector<HTMLInputElement>(`[data-mix-vol="${t}"]`);
      const volVal = this.mixerPanel.querySelector<HTMLElement>(`[data-mix-vol-val="${t}"]`);
      const tuneInput = this.mixerPanel.querySelector<HTMLInputElement>(`[data-mix-tune="${t}"]`);
      const tuneVal = this.mixerPanel.querySelector<HTMLElement>(`[data-mix-tune-val="${t}"]`);
      const decayInput = this.mixerPanel.querySelector<HTMLInputElement>(`[data-mix-decay="${t}"]`);
      const decayVal = this.mixerPanel.querySelector<HTMLElement>(`[data-mix-decay-val="${t}"]`);
      const mBtn = this.mixerPanel.querySelector<HTMLButtonElement>(`[data-mix-mute="${t}"]`);
      const sBtn = this.mixerPanel.querySelector<HTMLButtonElement>(`[data-mix-solo="${t}"]`);

      if (volInput) volInput.value = String(Math.round(tp.volume * 100));
      if (volVal) volVal.textContent = `${Math.round(tp.volume * 100)}%`;
      if (tuneInput) tuneInput.value = String(tp.tune);
      if (tuneVal) tuneVal.textContent = `${tp.tune > 0 ? '+' : ''}${tp.tune}st`;
      if (decayInput) decayInput.value = String(Math.round(tp.decay * 100));
      if (decayVal) decayVal.textContent = `${Math.round(tp.decay * 100)}%`;
      if (mBtn) mBtn.classList.toggle('is-muted', tp.muted);
      if (sBtn) sBtn.classList.toggle('is-solo', tp.solo);
    }

    this.applyZoomVisibility();
  }

  private setPlayheadCol(col: number): void {
    if (col === this.currentPlayheadCol) return;
    if (this.currentPlayheadCol >= 0) {
      this.stepNumEls[this.currentPlayheadCol].classList.remove('is-playhead');
      for (let t = 0; t < TRACKS.length; t++) {
        this.cellMatrix[t][this.currentPlayheadCol].classList.remove('is-playhead');
      }
    }
    this.currentPlayheadCol = col;
    if (col >= 0) {
      this.stepNumEls[col].classList.add('is-playhead');
      for (let t = 0; t < TRACKS.length; t++) {
        this.cellMatrix[t][col].classList.add('is-playhead');
      }
    }
  }

  private clearPlayhead(): void {
    this.setPlayheadCol(-1);
    this.meterFill.style.transform = 'scaleX(0)';
  }

  private startVisualLoop(): void {
    const tick = () => {
      if (this.engine.getPlaying()) {
        const step = this.engine.consumeVisualStep();
        if (step !== null) {
          const stepBar = (step >= 16 ? 1 : 0) as 0 | 1;
          const col = step % 16;

          // Auto-follow Bar A / B when not actively dragging
          if (
            this.store.state.stepsCount === 32 &&
            stepBar !== this.store.state.activeBar &&
            !this.isDragging
          ) {
            this.store.setActiveBar(stepBar);
          }

          // Auto-follow Zoom-8 pages on mobile when not actively dragging
          if (this.zoom8 && !this.isDragging) {
            const targetPage = (col >= 8 ? 1 : 0) as 0 | 1;
            if (targetPage !== this.zoomPage) {
              this.zoomPage = targetPage;
              this.applyZoomVisibility();
            }
          }

          if (stepBar === this.store.state.activeBar) {
            this.setPlayheadCol(col);
          } else {
            this.setPlayheadCol(-1);
          }
        }

        const level = this.engine.getMeterLevel();
        this.meterFill.style.transform = `scaleX(${level.toFixed(3)})`;
      }
      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  public destroy(): void {
    if (this.rafId !== null) window.cancelAnimationFrame(this.rafId);
    this.engine.stop();
  }
}

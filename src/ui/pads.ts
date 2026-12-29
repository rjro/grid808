import { StepVelocity, TRACKS } from '../audio/types';

export type RollRate = 'off' | '8' | '16' | '32';

export interface PadSectionCallbacks {
  getBpm: () => number;
  onTrigger: (trackIdx: number, velocityGain: number, quantizedVelocity: StepVelocity) => void;
  onRecToggle: (armed: boolean) => void;
  onExpandToggle: (expanded: boolean) => void;
}

interface ActivePointer {
  trackIdx: number;
  velocityGain: number;
  repeatTimer: number | null;
}

/**
 * Pure helper (exported for unit tests): maps vertical hit position inside a pad
 * (relY in 0..1, 0 = top, 1 = bottom) to continuous Web Audio gain and discrete
 * sequencer StepVelocity.
 */
export function computePadVelocity(relY: number): {
  gain: number;
  stepVel: StepVelocity;
} {
  const clamped = Math.max(0, Math.min(1, relY));
  // Bottom edge = 0.62 (ghost/soft), center = 0.90 (punchy hit), top = 1.18 (accent)
  const gain = Number((0.62 + (1 - clamped) * 0.56).toFixed(3));
  const stepVel: StepVelocity = gain >= 1.0 ? 3 : gain <= 0.74 ? 1 : 2;
  return { gain, stepVel };
}

export function rollIntervalMs(bpm: number, rate: RollRate): number {
  const quarterMs = 60000 / Math.max(50, Math.min(220, bpm));
  if (rate === '8') return quarterMs / 2;
  if (rate === '16') return quarterMs / 4;
  if (rate === '32') return quarterMs / 8;
  return 0;
}

const PAD_KEY_HINTS = ['Q', 'W', 'E', 'R', 'A', 'S', 'D', 'F'] as const;

export class DrumPadSection {
  private container: HTMLElement;
  private callbacks: PadSectionCallbacks;

  private padGridEl!: HTMLElement;
  private touchBadgeEl!: HTMLElement;
  private recBtnEl!: HTMLButtonElement;
  private expandBtnEl!: HTMLButtonElement;
  private padEls: HTMLButtonElement[] = [];

  private activePointers = new Map<number, ActivePointer>();
  private padPressCounts: number[] = new Array(TRACKS.length).fill(0);
  private flashTimers: Array<number | null> = new Array(TRACKS.length).fill(null);
  private rollRate: RollRate = 'off';
  private recArmed = false;
  private expanded = false;
  private collapsed = false;

  constructor(container: HTMLElement, callbacks: PadSectionCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.render();
    this.bindEvents();
  }

  public isRecArmed(): boolean {
    return this.recArmed;
  }

  public setRecArmed(armed: boolean): void {
    this.recArmed = armed;
    this.recBtnEl.classList.toggle('is-rec', armed);
    this.recBtnEl.setAttribute('aria-pressed', String(armed));
  }

  /**
   * Triggers visual pad illumination from external sources (e.g. keyboard shortcuts).
   */
  public triggerFromKeyboard(trackIdx: number): void {
    if (trackIdx < 0 || trackIdx >= TRACKS.length) return;
    this.callbacks.onTrigger(trackIdx, 1.0, 3);
    this.flashPad(trackIdx, 0.5, 0.5);
  }

  public flashPad(trackIdx: number, relX = 0.5, relY = 0.5): void {
    const pad = this.padEls[trackIdx];
    if (!pad) return;
    if (this.flashTimers[trackIdx] !== null) {
      window.clearTimeout(this.flashTimers[trackIdx]!);
    }
    pad.style.setProperty('--hit-x', `${Math.round(relX * 100)}%`);
    pad.style.setProperty('--hit-y', `${Math.round(relY * 100)}%`);
    pad.classList.remove('is-flashing');
    // Force quick restart of ripple animation
    void pad.offsetWidth;
    pad.classList.add('is-flashing');
    this.flashTimers[trackIdx] = window.setTimeout(() => {
      pad.classList.remove('is-flashing');
      this.flashTimers[trackIdx] = null;
    }, 260);
  }

  private render(): void {
    const padsMarkup = TRACKS.map(
      (track, idx) => `
        <button
          type="button"
          class="drum-pad"
          data-pad-track="${idx}"
          style="--track-color: ${track.color}"
          aria-label="${track.name} drum pad"
        >
          <span class="pad-ripple" aria-hidden="true"></span>
          <span class="pad-top-row">
            <span class="pad-short">${track.short}</span>
            <span class="pad-key">${PAD_KEY_HINTS[idx]}</span>
          </span>
          <span class="pad-name">${track.name}</span>
          <span class="pad-vel-bar" aria-hidden="true"></span>
        </button>
      `
    ).join('');

    this.container.innerHTML = `
      <div class="pad-header">
        <div class="pad-title-group">
          <span class="pad-title">LIVE PADS</span>
          <span class="touch-badge" id="touchBadge">MULTI-TOUCH</span>
        </div>

        <div class="pad-controls">
          <button type="button" class="pad-ctrl-btn rec-btn" id="padRecBtn" aria-pressed="false" title="Overdub pad hits live into the pattern">
            <span class="rec-dot"></span>REC
          </button>

          <div class="seg-group pad-roll-group" id="padRollGroup" role="radiogroup" aria-label="Note Repeat Roll">
            <button type="button" class="seg-btn is-active" data-roll="off">Roll Off</button>
            <button type="button" class="seg-btn" data-roll="8">1/8</button>
            <button type="button" class="seg-btn" data-roll="16">1/16</button>
            <button type="button" class="seg-btn" data-roll="32">1/32</button>
          </div>

          <button type="button" class="pad-ctrl-btn" id="padExpandBtn" title="Focus big pads">Full</button>
          <button type="button" class="pad-ctrl-btn" id="padHideBtn" title="Collapse or show pads">▾</button>
        </div>
      </div>

      <div class="pad-grid" id="padGrid" role="group" aria-label="Multi-touch drum pads">
        ${padsMarkup}
      </div>
    `;

    this.padGridEl = this.container.querySelector('#padGrid')!;
    this.touchBadgeEl = this.container.querySelector('#touchBadge')!;
    this.recBtnEl = this.container.querySelector('#padRecBtn')!;
    this.expandBtnEl = this.container.querySelector('#padExpandBtn')!;
    this.padEls = Array.from(
      this.padGridEl.querySelectorAll<HTMLButtonElement>('.drum-pad')
    );
  }

  private bindEvents(): void {
    // REC overdub toggle
    this.recBtnEl.addEventListener('click', () => {
      this.setRecArmed(!this.recArmed);
      this.callbacks.onRecToggle(this.recArmed);
    });

    // Note repeat selector
    this.container.querySelector('#padRollGroup')!.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-roll]');
      if (!btn) return;
      this.rollRate = btn.dataset.roll as RollRate;
      this.container
        .querySelectorAll<HTMLButtonElement>('#padRollGroup [data-roll]')
        .forEach((b) => b.classList.toggle('is-active', b.dataset.roll === this.rollRate));
    });

    // Expand / Full pad focus toggle
    this.expandBtnEl.addEventListener('click', () => {
      if (this.collapsed) {
        this.collapsed = false;
        this.container.classList.remove('is-collapsed');
      }
      this.expanded = !this.expanded;
      this.container.classList.toggle('is-expanded', this.expanded);
      this.expandBtnEl.classList.toggle('is-active', this.expanded);
      this.expandBtnEl.textContent = this.expanded ? 'Split' : 'Full';
      this.callbacks.onExpandToggle(this.expanded);
    });

    // Collapse toggle
    const hideBtn = this.container.querySelector<HTMLButtonElement>('#padHideBtn')!;
    hideBtn.addEventListener('click', () => {
      this.collapsed = !this.collapsed;
      if (this.collapsed && this.expanded) {
        this.expanded = false;
        this.container.classList.remove('is-expanded');
        this.expandBtnEl.classList.remove('is-active');
        this.expandBtnEl.textContent = 'Full';
        this.callbacks.onExpandToggle(false);
      }
      this.container.classList.toggle('is-collapsed', this.collapsed);
      hideBtn.textContent = this.collapsed ? '▸' : '▾';
    });

    // Multi-touch Pointer Events on the pad deck
    this.padGridEl.addEventListener('pointerdown', (e) => {
      const pad = (e.target as HTMLElement).closest<HTMLButtonElement>('.drum-pad');
      if (!pad) return;
      e.preventDefault();

      const trackIdx = Number(pad.dataset.padTrack);
      this.engagePointer(e.pointerId, trackIdx, pad, e.clientX, e.clientY);
    });

    // Guard iOS Safari from zooming/scrolling during multi-finger hits/slides
    this.padGridEl.addEventListener(
      'touchmove',
      (e) => {
        if (this.activePointers.size > 0) e.preventDefault();
      },
      { passive: false }
    );

    window.addEventListener(
      'pointermove',
      (e) => {
        const active = this.activePointers.get(e.pointerId);
        if (!active) return;
        e.preventDefault();

        const el = document.elementFromPoint(e.clientX, e.clientY);
        const pad = el?.closest<HTMLButtonElement>('.drum-pad') ?? null;
        if (!pad || !this.padGridEl.contains(pad)) return;

        const nextTrack = Number(pad.dataset.padTrack);
        if (nextTrack !== active.trackIdx) {
          this.releasePointer(e.pointerId);
          this.engagePointer(e.pointerId, nextTrack, pad, e.clientX, e.clientY);
        } else {
          // Live velocity modulation while holding a Note Repeat roll
          const rect = pad.getBoundingClientRect();
          const relY = rect.height > 0 ? (e.clientY - rect.top) / rect.height : 0.5;
          active.velocityGain = computePadVelocity(relY).gain;
        }
      },
      { passive: false }
    );

    const handleEnd = (e: PointerEvent) => {
      if (this.activePointers.has(e.pointerId)) {
        this.releasePointer(e.pointerId);
      }
    };
    window.addEventListener('pointerup', handleEnd);
    window.addEventListener('pointercancel', handleEnd);
    window.addEventListener('blur', () => this.releaseAllPointers());
  }

  private engagePointer(
    pointerId: number,
    trackIdx: number,
    pad: HTMLButtonElement,
    clientX: number,
    clientY: number
  ): void {
    const rect = pad.getBoundingClientRect();
    const relX = rect.width > 0 ? (clientX - rect.left) / rect.width : 0.5;
    const relY = rect.height > 0 ? (clientY - rect.top) / rect.height : 0.5;
    const { gain, stepVel } = computePadVelocity(relY);

    // Fire immediately with zero latency
    this.callbacks.onTrigger(trackIdx, gain, stepVel);
    this.flashPad(trackIdx, relX, relY);

    pad.style.setProperty('--vel-pct', `${Math.round((gain / 1.18) * 100)}%`);
    this.padPressCounts[trackIdx]++;
    pad.classList.add('is-pressed');

    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(6);
      } catch {
        // Ignore on unsupported browsers
      }
    }

    let repeatTimer: number | null = null;
    if (this.rollRate !== 'off') {
      const interval = rollIntervalMs(this.callbacks.getBpm(), this.rollRate);
      if (interval > 0) {
        repeatTimer = window.setInterval(() => {
          const ptr = this.activePointers.get(pointerId);
          if (!ptr) return;
          const stepV: StepVelocity =
            ptr.velocityGain >= 1.0 ? 3 : ptr.velocityGain <= 0.74 ? 1 : 2;
          this.callbacks.onTrigger(ptr.trackIdx, ptr.velocityGain, stepV);
          this.flashPad(ptr.trackIdx, 0.5, 0.5);
        }, interval);
      }
    }

    this.activePointers.set(pointerId, {
      trackIdx,
      velocityGain: gain,
      repeatTimer,
    });
    this.updateTouchBadge();
  }

  private releasePointer(pointerId: number): void {
    const active = this.activePointers.get(pointerId);
    if (!active) return;

    if (active.repeatTimer !== null) {
      window.clearInterval(active.repeatTimer);
    }
    this.activePointers.delete(pointerId);

    this.padPressCounts[active.trackIdx] = Math.max(
      0,
      this.padPressCounts[active.trackIdx] - 1
    );
    if (this.padPressCounts[active.trackIdx] === 0) {
      this.padEls[active.trackIdx]?.classList.remove('is-pressed');
    }
    this.updateTouchBadge();
  }

  private releaseAllPointers(): void {
    for (const id of Array.from(this.activePointers.keys())) {
      this.releasePointer(id);
    }
  }

  private updateTouchBadge(): void {
    const count = this.activePointers.size;
    if (count === 0) {
      this.touchBadgeEl.textContent = 'MULTI-TOUCH';
      this.touchBadgeEl.classList.remove('is-active');
    } else {
      this.touchBadgeEl.textContent = `${count} ${count === 1 ? 'TOUCH' : 'TOUCHES'}`;
      this.touchBadgeEl.classList.add('is-active');
    }
  }
}

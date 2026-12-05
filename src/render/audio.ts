export type SfxKind = 'place' | 'bulldoze' | 'cash' | 'treat' | 'fanfare';

let audioCtx: AudioContext | null = null;
let muted = false;

export function isAudioMuted(): boolean {
  return muted;
}

export function setAudioMuted(next: boolean): void {
  muted = next;
}

function getContext(): AudioContext | null {
  if (muted || typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  type: OscillatorType,
  gainPeak: number,
  endFreq?: number
): void {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq) {
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
  }
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(gainPeak, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

/**
 * Play crisp procedural RCT-inspired Web Audio sound effects (zero asset downloads).
 */
export function playSfx(kind: SfxKind): void {
  const ctx = getContext();
  if (!ctx) return;

  switch (kind) {
    case 'place':
      playTone(ctx, 290, 0, 0.075, 'triangle', 0.08, 175);
      break;
    case 'bulldoze':
      playTone(ctx, 160, 0, 0.11, 'sawtooth', 0.06, 75);
      break;
    case 'cash':
      playTone(ctx, 880, 0, 0.09, 'sine', 0.07);
      playTone(ctx, 1320, 0.065, 0.14, 'sine', 0.07);
      break;
    case 'treat':
      playTone(ctx, 523.25, 0, 0.09, 'sine', 0.06);
      playTone(ctx, 659.25, 0.06, 0.09, 'sine', 0.06);
      playTone(ctx, 783.99, 0.12, 0.15, 'sine', 0.07);
      break;
    case 'fanfare':
      playTone(ctx, 523.25, 0, 0.14, 'triangle', 0.08);
      playTone(ctx, 659.25, 0.11, 0.14, 'triangle', 0.08);
      playTone(ctx, 783.99, 0.22, 0.14, 'triangle', 0.08);
      playTone(ctx, 1046.5, 0.33, 0.32, 'triangle', 0.1);
      break;
  }
}

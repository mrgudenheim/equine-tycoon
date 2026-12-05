/**
 * Original procedural Web Audio soundtrack + synchronized gameplay SFX for the Equine Tycoon trailer.
 * Routes audio to BOTH speakers (for live viewing) and a MediaStreamDestination (for video recording).
 */

export interface TrailerAudioRig {
  ctx: AudioContext;
  dest: MediaStreamAudioDestinationNode;
  startSoundtrack: (durationSec: number) => void;
  playBuildTick: (pitchMult?: number) => void;
  playTreatChime: () => void;
  playFanfare: () => void;
  playWhoosh: () => void;
  stop: () => void;
}

// D major pentatonic & warm pastoral chord progression (D - A - Bm - G)
const CHORDS: number[][] = [
  [293.66, 369.99, 440.0, 587.33], // D major
  [220.0, 277.18, 329.63, 440.0],  // A major
  [246.94, 293.66, 369.99, 493.88],// Bm
  [196.0, 246.94, 293.66, 392.0],  // G major
];

const MELODY_NOTES = [
  587.33, 659.25, 739.99, 880.0, 739.99, 659.25, 587.33, 493.88,
  554.37, 659.25, 739.99, 880.0, 987.77, 880.0, 739.99, 659.25,
];

export function createTrailerAudioRig(): TrailerAudioRig {
  const ctx = new AudioContext();
  const dest = ctx.createMediaStreamDestination();
  const master = ctx.createGain();
  master.gain.value = 0.52;
  master.connect(ctx.destination);
  master.connect(dest);

  const playPluck = (freq: number, startTime: number, dur: number, gainPeak: number, type: OscillatorType = 'triangle') => {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(gainPeak, startTime + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(startTime);
    osc.stop(startTime + dur + 0.02);
  };

  const playShaker = (startTime: number, vol: number) => {
    const len = Math.floor(ctx.sampleRate * 0.045);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 4200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, startTime);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.045);
    src.connect(filter);
    filter.connect(g);
    g.connect(master);
    src.start(startTime);
  };

  const startSoundtrack = (durationSec: number) => {
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const now = ctx.currentTime + 0.05;
    const step = 0.25; // 120 BPM eighth-notes -> upbeat lively gallop feel
    const totalSteps = Math.floor(durationSec / step);

    // Master fade-out on final 2 seconds
    master.gain.setValueAtTime(0.52, now);
    master.gain.setValueAtTime(0.52, now + Math.max(0, durationSec - 2.2));
    master.gain.linearRampToValueAtTime(0.001, now + durationSec);

    for (let i = 0; i < totalSteps; i++) {
      const t = now + i * step;
      const bar = Math.floor(i / 8);
      const beatInBar = i % 8;
      const chord = CHORDS[bar % CHORDS.length];
      const energy = i * step > 19 && i * step < 33 ? 1.25 : 1.0;

      // Warm upright bass on beats 0 and 4
      if (beatInBar === 0 || beatInBar === 4) {
        playPluck(chord[0] * 0.5, t, 0.48, 0.24 * energy, 'sine');
      }

      // Bright acoustic harp/guitar arpeggio every eighth note
      const arpNote = chord[beatInBar % chord.length];
      playPluck(arpNote, t, 0.32, 0.11 * energy, 'triangle');

      // Galloping light shaker rhythm
      if (beatInBar % 2 === 1 || (energy > 1 && beatInBar % 4 === 2)) {
        playShaker(t, 0.045 * energy);
      }

      // Playful pastoral melody starting at bar 2
      if (bar >= 1 && beatInBar % 2 === 0 && i * step < durationSec - 2.5) {
        const mIdx = (bar * 4 + beatInBar / 2) % MELODY_NOTES.length;
        const note = MELODY_NOTES[mIdx];
        // Octave lift during the Derby Race Day finale!
        const lift = i * step >= 25.5 && i * step <= 32 ? 1.0 : 1.0;
        playPluck(note * lift, t, 0.42, 0.095 * energy, 'sine');
      }
    }

    // Final triumphant D-major resolution chord
    const endChordT = now + Math.max(0, durationSec - 2.6);
    for (const f of [146.83, 293.66, 369.99, 440.0, 587.33]) {
      playPluck(f, endChordT, 2.2, 0.14, 'triangle');
    }
  };

  const playBuildTick = (pitchMult = 1.0) => {
    const t = ctx.currentTime;
    playPluck(320 * pitchMult, t, 0.065, 0.14, 'triangle');
    playPluck(520 * pitchMult, t + 0.015, 0.055, 0.08, 'sine');
  };

  const playTreatChime = () => {
    const t = ctx.currentTime;
    playPluck(587.33, t, 0.22, 0.18, 'sine');
    playPluck(739.99, t + 0.08, 0.24, 0.18, 'sine');
    playPluck(880.0, t + 0.16, 0.35, 0.2, 'sine');
  };

  const playFanfare = () => {
    const t = ctx.currentTime;
    playPluck(587.33, t, 0.18, 0.2, 'triangle');
    playPluck(739.99, t + 0.12, 0.18, 0.2, 'triangle');
    playPluck(880.0, t + 0.24, 0.18, 0.2, 'triangle');
    playPluck(1174.66, t + 0.36, 0.65, 0.24, 'triangle');
  };

  const playWhoosh = () => {
    const t = ctx.currentTime;
    playShaker(t, 0.07);
  };

  const stop = () => {
    if (ctx.state !== 'closed') {
      void ctx.close();
    }
  };

  return {
    ctx,
    dest,
    startSoundtrack,
    playBuildTick,
    playTreatChime,
    playFanfare,
    playWhoosh,
    stop,
  };
}

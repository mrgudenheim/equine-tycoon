import {
  runTrailerPlayback,
  TRAILER_DURATION_SEC,
  TRAILER_HEIGHT,
  TRAILER_WIDTH,
} from './trailerDirector';
import { createTrailerAudioRig } from './trailerMusic';

const canvas = document.getElementById('trailer-canvas') as HTMLCanvasElement;
const statusEl = document.getElementById('status-text') as HTMLDivElement;
const progressEl = document.getElementById('progress-bar') as HTMLDivElement;
const playBtn = document.getElementById('btn-play') as HTMLButtonElement;
const recordBtn = document.getElementById('btn-record') as HTMLButtonElement;
const downloadLink = document.getElementById('download-link') as HTMLAnchorElement;

canvas.width = TRAILER_WIDTH;
canvas.height = TRAILER_HEIGHT;

let currentStop: (() => void) | null = null;

function pickBestMimeType(): { mimeType: string; ext: 'mp4' | 'webm' } {
  const candidates: Array<{ mimeType: string; ext: 'mp4' | 'webm' }> = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', ext: 'mp4' },
    { mimeType: 'video/mp4', ext: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' },
  ];
  for (const c of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }
  return { mimeType: 'video/webm', ext: 'webm' };
}

async function startTrailer(recordToDisk: boolean): Promise<void> {
  if (currentStop) {
    currentStop();
    currentStop = null;
  }
  playBtn.disabled = true;
  recordBtn.disabled = true;
  downloadLink.style.display = 'none';

  const audio = createTrailerAudioRig();
  let recorder: MediaRecorder | null = null;
  const chunks: Blob[] = [];
  const chosen = pickBestMimeType();

  if (recordToDisk) {
    const videoStream = canvas.captureStream(30);
    const combined = new MediaStream([
      ...videoStream.getVideoTracks(),
      ...audio.dest.stream.getAudioTracks(),
    ]);
    recorder = new MediaRecorder(combined, {
      mimeType: chosen.mimeType,
      videoBitsPerSecond: 5_500_000,
      audioBitsPerSecond: 128_000,
    });
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunks.push(ev.data);
    };
    recorder.start(250);
    statusEl.textContent = `Recording 1280×720 trailer (${chosen.ext.toUpperCase()})...`;
  } else {
    statusEl.textContent = 'Playing live Equine Tycoon trailer...';
  }

  const playback = runTrailerPlayback(canvas, audio, {
    onProgress: (elapsed, total, label) => {
      const pct = Math.min(100, (elapsed / total) * 100);
      progressEl.style.width = `${pct.toFixed(1)}%`;
      statusEl.textContent = `${recordToDisk ? 'REC ● ' : ''}${elapsed.toFixed(1)}s / ${total.toFixed(1)}s — ${label}`;
    },
    onFinished: async () => {
      if (recorder && recorder.state !== 'inactive') {
        await new Promise<void>((resolve) => {
          recorder!.onstop = () => resolve();
          recorder!.stop();
        });
        const blob = new Blob(chunks, { type: chosen.mimeType });
        const blobUrl = URL.createObjectURL(blob);
        downloadLink.href = blobUrl;
        downloadLink.download = `equine-tycoon-trailer.${chosen.ext}`;
        downloadLink.style.display = 'inline-block';
        downloadLink.textContent = `Download equine-tycoon-trailer.${chosen.ext} (${(blob.size / (1024 * 1024)).toFixed(2)} MB)`;

        try {
          statusEl.textContent = `Saving equine-tycoon-trailer.${chosen.ext} to workspace...`;
          const resp = await fetch(`/__save_trailer?ext=${chosen.ext}`, {
            method: 'POST',
            body: blob,
          });
          const data = (await resp.json()) as { ok: boolean; path?: string; bytes?: number };
          if (data.ok) {
            statusEl.textContent = `SAVED_OK: ${data.path} (${((data.bytes ?? 0) / (1024 * 1024)).toFixed(2)} MB)`;
            document.body.dataset.trailerSaved = data.path ?? 'ok';
          } else {
            statusEl.textContent = 'Recording finished (use Download link).';
          }
        } catch {
          statusEl.textContent = 'Recording finished (use Download link).';
        }
      } else {
        statusEl.textContent = `Trailer finished (${TRAILER_DURATION_SEC.toFixed(1)}s).`;
      }
      audio.stop();
      playBtn.disabled = false;
      recordBtn.disabled = false;
    },
  });

  currentStop = () => {
    playback.stop();
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    audio.stop();
  };
}

playBtn.addEventListener('click', () => {
  void startTrailer(false);
});
recordBtn.addEventListener('click', () => {
  void startTrailer(true);
});

// Auto-record when opened with ?autorecord=1
const params = new URLSearchParams(window.location.search);
if (params.get('autorecord') === '1') {
  void startTrailer(true);
} else {
  // Show a crisp preview frame immediately
  void startTrailer(false);
}

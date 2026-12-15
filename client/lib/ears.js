// Buddy's ears: they run on this computer, not in a speech service.
//
//   microphone -> noise suppression -> voice detector -> loudness gate
//              -> English-only speech model -> text filter -> words
//
// - The voice detector (Silero VAD) only passes human speech: fans, keyboard
//   clicks, music and traffic never reach the speech model.
// - The loudness gate drops speech that is quiet or far away, such as people
//   talking across the room or a TV, so only the person at the microphone counts.
// - The model is Whisper tiny.en: English only. Its text is then cleaned of the
//   phrases it invents on noise ("Thank you.", "[music]") and of anything that
//   is not English letters.
//
// The libraries and the model (about 40 MB, once; the browser keeps it) come from
// public CDNs at run time, so nothing is bundled and nothing is sent anywhere:
// the audio is processed here.

const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
const VAD = 'https://cdn.jsdelivr.net/npm/@ricky0123/vad-web@0.0.29/dist/';
const TRANSFORMERS = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2';
const MODEL = 'Xenova/whisper-tiny.en';

// Speech quieter than this (average level, 0 to 1) is treated as background.
const MIN_LEVEL = 0.012;
// Nothing shorter than this, or longer than this, is worth transcribing.
const MIN_SECONDS = 0.45;
const MAX_SECONDS = 20;

const WORKER_SOURCE = `
import { pipeline, env } from '${TRANSFORMERS}';
env.allowLocalModels = false;
let asr = null;
const files = new Map();
self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'load') {
      asr = await pipeline('automatic-speech-recognition', '${MODEL}', {
        dtype: 'q8',
        device: 'wasm',
        progress_callback: (p) => {
          if (p.status !== 'progress' || !p.total) return;
          files.set(p.file, [p.loaded, p.total]);
          let loaded = 0, total = 0;
          for (const [l, t] of files.values()) { loaded += l; total += t; }
          self.postMessage({ type: 'progress', percent: Math.round((loaded / total) * 100) });
        },
      });
      self.postMessage({ type: 'ready' });
    } else if (data.type === 'run') {
      const out = await asr(data.audio, { chunk_length_s: 30, return_timestamps: false });
      self.postMessage({ type: 'text', id: data.id, text: out.text ?? '' });
    }
  } catch (err) {
    self.postMessage({ type: 'error', id: data.id, message: String(err?.message ?? err) });
  }
};
`;

const scripts = new Map();
function loadScript(src) {
  if (!scripts.has(src)) {
    scripts.set(
      src,
      new Promise((resolve, reject) => {
        const tag = document.createElement('script');
        tag.src = src;
        tag.onload = resolve;
        tag.onerror = () => reject(new Error(`Could not load ${src}`));
        document.head.append(tag);
      }),
    );
  }
  return scripts.get(src);
}

// One speech model for the whole tab, loaded the first time it is needed.
let worker = null;
let ready = null;
let nextId = 1;
const waiting = new Map();

function startWorker(onProgress) {
  if (ready) return ready;
  const url = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' }));
  worker = new Worker(url, { type: 'module' });
  ready = new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') onProgress?.(data.percent);
      else if (data.type === 'ready') resolve();
      else if (data.type === 'text') waiting.get(data.id)?.resolve(data.text);
      else if (data.type === 'error') {
        if (waiting.has(data.id)) waiting.get(data.id).reject(new Error(data.message));
        else reject(new Error(data.message));
      }
      if (data.type === 'text' || (data.type === 'error' && waiting.has(data.id))) {
        waiting.delete(data.id);
      }
    };
    worker.onerror = (e) =>
      reject(new Error(e.message || 'The speech model did not start'));
    worker.postMessage({ type: 'load' });
  });
  ready.catch(() => {
    worker?.terminate();
    worker = null;
    ready = null;
  });
  return ready;
}

function transcribe(audio) {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    worker.postMessage({ type: 'run', id, audio }, [audio.buffer]);
  });
}

const level = (audio) => {
  let sum = 0;
  for (let i = 0; i < audio.length; i += 1) sum += audio[i] * audio[i];
  return Math.sqrt(sum / audio.length);
};

// What Whisper says when it hears nothing, or only noise.
const INVENTED =
  /^(?:thank you|thanks|thanks for watching|thank you for watching|you|bye|okay|so|oh|uh|um|hmm|the|and|i|yeah)\W*$/i;

/** The words said, or '' when this is not clean English speech. */
export function cleanText(raw) {
  const text = raw
    .replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*/g, ' ') // [music] (laughs) *noise*
    .replace(/[♪♫#]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!/[a-z]{2}/i.test(text)) return '';
  // Letters outside plain English mean it was not English.
  if (/[^\u0020-\u007e‘’“”–—…]/.test(text)) return '';
  if (INVENTED.test(text)) return '';
  return text;
}

/**
 * Starts listening. `onSpeechStart` fires when a person starts talking, `onText`
 * with each clean English sentence. `canHear()` says whether to listen right now
 * (false while Buddy itself is talking). Rejects if the model or the microphone
 * cannot be set up, so the caller can fall back. Returns `{ stop }`.
 */
export async function startEars({
  onProgress,
  onSpeechStart,
  onText,
  onEarly,
  wantEarly = () => false,
  canHear = () => true,
}) {
  await Promise.all([
    loadScript(`${ORT}ort.wasm.min.js`),
    loadScript(`${VAD}bundle.min.js`),
  ]);
  await startWorker(onProgress);
  // The first run of a model is slow; do it now on silence so the first real
  // "Hey Buddy" is as quick as the rest.
  await transcribe(new Float32Array(16000)).catch(() => {});

  // Sentences are read one at a time; one waiting is kept, anything more is dropped.
  let queued = 0;
  let chain = Promise.resolve();
  // The last few seconds of sound, so a "Hey Buddy" can be recognised about a
  // second into a sentence instead of after the speaker has finished it.
  const ring = [];
  let utterance = 0;
  let speaking = false;
  let framesSince = 0;
  let earlyTimer = null;

  const read = (audio, id, deliver) => {
    if (level(audio) < MIN_LEVEL || queued >= 2) return; // background, or too busy
    queued += 1;
    chain = chain.then(async () => {
      try {
        const words = cleanText(await transcribe(audio));
        if (words) deliver(words, id);
      } catch {
        // One bad clip is not worth stopping for.
      } finally {
        queued -= 1;
      }
    });
  };
  const early = () => {
    if (!speaking || !canHear()) return;
    const frames = ring.slice(-(framesSince + 4));
    const audio = new Float32Array(frames.reduce((n, f) => n + f.length, 0));
    let at = 0;
    for (const frame of frames) {
      audio.set(frame, at);
      at += frame.length;
    }
    read(audio, utterance, (words, id) => onEarly?.(words, id));
  };
  const vad = await window.vad.MicVAD.new({
    model: 'legacy',
    baseAssetPath: VAD,
    onnxWASMBasePath: ORT,
    // Stricter than the defaults: a sound has to be clearly a voice, and has to
    // last long enough not to be a click or a cough.
    positiveSpeechThreshold: 0.75,
    negativeSpeechThreshold: 0.55,
    minSpeechMs: 350,
    redemptionMs: 350,
    preSpeechPadMs: 300,
    getStream: () =>
      navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          // Left off on purpose: it would lift far-away voices to the same level.
          autoGainControl: false,
        },
      }),
    onFrameProcessed: (_probs, frame) => {
      ring.push(frame.slice());
      if (ring.length > 48) ring.shift();
      if (speaking) framesSince += 1;
    },
    onSpeechStart: () => {
      utterance += 1;
      speaking = true;
      framesSince = 0;
      clearTimeout(earlyTimer);
      if (!canHear()) return;
      onSpeechStart?.();
      if (wantEarly()) earlyTimer = setTimeout(early, 1000);
    },
    onVADMisfire: () => {
      speaking = false;
      clearTimeout(earlyTimer);
    },
    onSpeechEnd: (audio) => {
      speaking = false;
      clearTimeout(earlyTimer);
      const seconds = audio.length / 16000;
      if (!canHear() || seconds < MIN_SECONDS || seconds > MAX_SECONDS) return;
      read(audio, utterance, onText);
    },
  });
  await vad.start();
  return {
    stop: () => {
      clearTimeout(earlyTimer);
      vad.destroy();
    },
  };
}

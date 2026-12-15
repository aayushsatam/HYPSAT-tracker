// Buddy's voice and the chime, shared by the assistant and the meeting reminders.

// Natural-sounding women's voices first (Edge's online ones are the best),
// then the usual ones on Windows, Mac, Android and Chrome.
const VOICES = [
  /aria/i,
  /jenny/i,
  /sonia/i,
  /libby/i,
  /michelle/i,
  /natasha/i,
  /google uk english female/i,
  /google us english/i,
  /samantha/i,
  /zira/i,
  /serena/i,
  /karen/i,
  /female/i,
];

export function pickVoice() {
  const all = window.speechSynthesis?.getVoices?.() ?? [];
  const english = all.filter((v) => v.lang?.toLowerCase().startsWith('en'));
  for (const pattern of VOICES) {
    const hit = english.find((v) => pattern.test(v.name));
    if (hit) return hit;
  }
  return english[0] ?? null;
}

/**
 * A spoken line in her voice; `onEnd` runs when it finishes or cannot play. A new
 * line waits for the one being spoken, unless `interrupt` cuts it off.
 */
export function speak(text, { interrupt = false, onStart, onEnd } = {}) {
  const synth = window.speechSynthesis;
  if (!synth) {
    onEnd?.();
    return;
  }
  if (interrupt) synth.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'en-US';
  const girl = pickVoice();
  if (girl) utterance.voice = girl;
  utterance.rate = 1;
  utterance.pitch = 1.08;
  utterance.onstart = () => onStart?.();
  utterance.onend = () => onEnd?.();
  utterance.onerror = () => onEnd?.();
  synth.speak(utterance);
}

let audio = null;
const context = () => {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!audio && Audio) audio = new Audio();
  return audio;
};

/** A soft two-note chime. Resolves when it has finished. */
export function chime() {
  const ctx = context();
  if (!ctx) return Promise.resolve();
  ctx.resume?.().catch(() => {});
  const now = ctx.currentTime;
  for (const [index, hertz] of [880, 1318.5].entries()) {
    const start = now + index * 0.22;
    const tone = ctx.createOscillator();
    const gain = ctx.createGain();
    tone.type = 'sine';
    tone.frequency.value = hertz;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.22, start + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.7);
    tone.connect(gain).connect(ctx.destination);
    tone.start(start);
    tone.stop(start + 0.75);
  }
  return new Promise((done) => setTimeout(done, 900));
}

/** One short, quiet note: "I'm listening". Not speech, so it never muffles the microphone. */
export function blip() {
  const ctx = context();
  if (!ctx) return;
  ctx.resume?.().catch(() => {});
  const start = ctx.currentTime;
  const tone = ctx.createOscillator();
  const gain = ctx.createGain();
  tone.type = 'sine';
  tone.frequency.value = 1174.7;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(0.12, start + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
  tone.connect(gain).connect(ctx.destination);
  tone.start(start);
  tone.stop(start + 0.25);
}

/**
 * Browsers only allow sound after the person has touched the page. The first
 * click or key press anywhere readies the chime and the voice, so a reminder
 * that comes later can play.
 */
export function unlockAudio() {
  const unlock = () => {
    context()
      ?.resume?.()
      .catch(() => {});
    window.speechSynthesis?.getVoices();
    try {
      const warm = new SpeechSynthesisUtterance(' ');
      warm.volume = 0;
      window.speechSynthesis?.speak(warm);
    } catch {
      /* the first line is just a little slower */
    }
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
  return () => {
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
}

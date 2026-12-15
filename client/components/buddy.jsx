'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { ArrowUp, CalendarCheck, Mic, MicOff, Volume2, VolumeX } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { api } from '@/lib/api';
import { startEars } from '@/lib/ears';
import { blip, speak } from '@/lib/voice';
import { formatDateTime } from '@/lib/labels';
import { stripPortal } from '@/lib/portal';
import { cn } from '@/lib/utils';

const BuddyContext = createContext(null);
/** `{ open }` for bosses who can schedule; null for everyone else. */
export const useBuddy = () => useContext(BuddyContext);

// Shown, never spoken: while she talks the microphone is muted, so a spoken
// greeting would swallow the request that follows "Hey Buddy".
const HEARING = '\u0000mic';
const GREETING = "I'm listening. Who is the meeting with, and when?";
// Wakes on "Hey Buddy" and on how a recogniser mishears it. It is deliberately
// easy to wake: any buddy-like word in the first few words counts, and words
// that are only sometimes "buddy" (body, bud, bunny) count after a greeting.
const STRONG = '(?:buddy|buddie|buddi|buddha|buddhi|budy|bhuddy|baddy|buddies)';
const WEAK = '(?:body|bodie|bodhi|bud|bunny|bobby|badi|bardi)';
const GREET = '(?:hey|hi|hello|hay|hai|hei|okay|ok|yo|oh)';
const WAKE = new RegExp(
  `^\\s*(?:\\S+\\s+){0,3}?${STRONG}\\b|\\b${GREET}[,\\s]*${WEAK}\\b`,
  'i',
);
const LEADING_WAKE = new RegExp(
  `^\\s*(?:${GREET}[,\\s]+)?(?:${STRONG}|${WEAK})\\b[,.!?\\s]*`,
  'i',
);

/** The wake phrase in any of the alternatives heard, or null. */
function findWake(texts) {
  for (const raw of texts) {
    const text = raw.trim();
    const match = WAKE.exec(text);
    if (match) return { text, match };
  }
  return null;
}

/** Lower-case words only, to compare what was heard with what Buddy said. */
const normal = (text) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const wallNow = () => {
  const d = new Date();
  return new Date(d - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

const readStored = (key, fallback) => {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
};
const store = (key, value) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode: the choice just is not remembered.
  }
};

export function BuddyProvider({ children }) {
  const [supported, setSupported] = useState(false);
  const [wake, setWake] = useState(false); // "Hey Buddy" always listening
  const [voice, setVoice] = useState(true); // Buddy talks back
  const [isOpen, setIsOpen] = useState(false);
  const [micOn, setMicOn] = useState(true);
  const [messages, setMessages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [heard, setHeard] = useState(''); // live words while talking
  const [live, setLive] = useState(false); // the microphone really is open
  // null, { kind: 'cancelled' } or { kind: 'scheduled', ...the saved meeting }
  const [outcome, setOutcome] = useState(null);
  const pathname = stripPortal(usePathname());
  const [text, setText] = useState('');

  const rec = useRef(null);
  const wantMic = useRef(false);
  const fatal = useRef(false);
  const draft = useRef(null);
  const openRef = useRef(false);
  const busyRef = useRef(false);
  const speakingRef = useRef(false);
  const quietUntil = useRef(0);
  const wokeAt = useRef(-1);
  const voiceRef = useRef(true);
  const closeTimer = useRef(null);
  const endingRef = useRef(false);
  const micOnRef = useRef(true);
  const failures = useRef(0);
  const startedAt = useRef(0);
  const kicked = useRef(false);
  const langFallback = useRef(false);
  const handlers = useRef(() => {});
  const hear = useRef(() => {});
  const spokenLine = useRef(0);
  const queued = useRef('');
  const sendRef = useRef(null);
  const heardTimer = useRef(null);
  const spoken = useRef([]); // what Buddy said lately, to tell its echo from you
  const shownAt = useRef(0); // when the final card appeared
  const ears = useRef(null);
  const startingEars = useRef(false);
  const earsBroken = useRef(false);
  const messagesRef = useRef(0);

  useEffect(() => {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    setSupported(Boolean(Recognition));
    setWake(Boolean(Recognition));
    if (!Recognition) {
      toast.error('Hey Buddy needs Chrome or Edge', {
        id: 'buddy-unsupported',
        description: 'This browser cannot listen for voice. You can still type to Buddy.',
      });
    }
    setVoice(readStored('buddy-voice', 'on') === 'on');
  }, []);
  useEffect(() => {
    micOnRef.current = micOn;
  }, [micOn]);
  useEffect(() => {
    messagesRef.current = messages.length;
  }, [messages]);
  useEffect(() => {
    // Chrome fills in its voice list a moment after the page loads.
    window.speechSynthesis?.getVoices();
  }, []);
  useEffect(() => {
    voiceRef.current = voice;
    if (!voice) window.speechSynthesis?.cancel();
  }, [voice]);

  const say = useCallback(
    (from, line, { silent = false, spokenText, brief = false } = {}) => {
      setMessages((all) => [...all, { id: crypto.randomUUID(), from, text: line }]);
      if (from === 'buddy') setHeard('');
      if (silent || from !== 'buddy' || !voiceRef.current || !window.speechSynthesis)
        return;
      // Cutting off the line being spoken makes the browser report it as finished.
      // That old report must not count as this new line finishing, so each line
      // has a number and only the latest one may say "done".
      const mine = ++spokenLine.current;
      const out = spokenText || line;
      spoken.current = [...spoken.current, normal(out)].slice(-4);
      // A short greeting keeps the microphone live so the request that follows
      // it is not lost.
      if (!brief) speakingRef.current = true;
      setSpeaking(true);
      speak(out, {
        interrupt: true,
        onEnd: () => {
          if (mine !== spokenLine.current) return;
          if (brief) {
            setSpeaking(false);
            return;
          }
          speakingRef.current = false;
          quietUntil.current = Date.now() + 350; // do not hear its own voice
          setSpeaking(false);
        },
      });
    },
    [],
  );

  const close = useCallback(() => {
    clearTimeout(closeTimer.current);
    openRef.current = false;
    window.speechSynthesis?.cancel();
    speakingRef.current = false;
    setSpeaking(false);
    endingRef.current = false;
    setOutcome(null);
    setIsOpen(false);
    setHeard('');
    setText('');
  }, []);

  /**
   * Saves the meeting, then asks the server for the boss's own list to check it
   * really is there: theirs, with the right people and the right time.
   */
  const create = useCallback(async (d, zoomEnabled) => {
    const startsAt = new Date(`${d.date}T${d.time}`);
    const { meeting } = await api('/meetings', {
      method: 'POST',
      body: {
        title: d.title,
        // A pasted link wins; then Zoom if it is connected; otherwise no link.
        ...(d.link
          ? { link: d.link }
          : zoomEnabled
            ? { createZoom: true }
            : { noLink: true }),
        notes: '',
        startsAt: startsAt.toISOString(),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        repeat: d.repeat,
        until: null,
        attendeeIds: d.attendeeIds,
        reminders: d.reminderOffsets,
      },
    });
    const { meetings } = await api('/meetings');
    const saved = meetings.find((m) => m._id === meeting._id);
    const invited = new Set(saved?.attendees.map((a) => a.id));
    const right =
      saved?.mine &&
      saved.status === 'active' &&
      invited.size === d.attendeeIds.length &&
      d.attendeeIds.every((id) => invited.has(id)) &&
      Math.abs(new Date(saved.nextAt) - startsAt) < 60_000;
    if (!right) throw new Error('it was not saved correctly, please check Meetings');
    return saved;
  }, []);

  const send = useCallback(
    async (input, shown = false) => {
      const line = input.trim();
      if (!line || endingRef.current) return;
      // Said while Buddy is still thinking: keep it and send it next, never lose it.
      if (busyRef.current) {
        queued.current = line;
        say('me', line);
        setHeard('');
        return;
      }
      busyRef.current = true;
      setBusy(true);
      setHeard('');
      setText('');
      if (!shown) say('me', line);
      try {
        const out = await api('/meetings/buddy', {
          method: 'POST',
          body: { text: line, now: wallNow(), draft: draft.current },
        });
        draft.current = out.draft;
        if (out.status === 'cancelled') {
          say('buddy', out.reply);
          draft.current = null;
          endingRef.current = true;
          shownAt.current = Date.now();
          setOutcome({ kind: 'cancelled' });
        } else if (out.status === 'ready') {
          try {
            const saved = await create(out.draft, out.zoomEnabled);
            draft.current = null;
            endingRef.current = true;
            say('buddy', out.reply);
            toast.success('Meeting scheduled with Buddy');
            shownAt.current = Date.now();
            setOutcome({
              kind: 'scheduled',
              id: saved._id,
              title: saved.title,
              when: formatDateTime(saved.nextAt),
              repeat: saved.repeat,
              names: saved.attendees.map((a) => a.name),
            });
          } catch (err) {
            // Keep what was understood so one fix is enough.
            draft.current = { ...out.draft, confirming: false, asking: 'change' };
            say(
              'buddy',
              `I could not schedule it: ${err.message}. What should I change?`,
            );
          }
        } else {
          say('buddy', out.reply);
        }
      } catch (err) {
        say('buddy', `Sorry, that did not work: ${err.message}`);
      } finally {
        busyRef.current = false;
        setBusy(false);
        const next = queued.current;
        queued.current = '';
        if (next && !endingRef.current) {
          // Already shown in the chat; ask Buddy about it without repeating it.
          queued.current = '';
          setTimeout(() => sendRef.current?.(next, true), 0);
        }
      }
    },
    [say, create],
  );

  sendRef.current = send;

  /** Closes, then shows the new meeting on the Meetings page. */
  const finish = useCallback(() => {
    // Stay wherever you are; on the Meetings page the new meeting glows.
    if (outcome?.kind === 'scheduled' && pathname === '/meetings') {
      try {
        sessionStorage.setItem('buddy-new', outcome.id);
      } catch {
        // Without storage the meeting is simply not highlighted.
      }
      window.dispatchEvent(new Event('buddy-scheduled'));
    }
    close();
  }, [outcome, pathname, close]);

  // Close once Buddy has finished her last sentence, but never abruptly: the card
  // stays at least a few seconds, and a moment after she stops talking. If the
  // voice never reports finishing (some browsers drop a long line), close anyway.
  useEffect(() => {
    if (!outcome) return undefined;
    const minimum = outcome.kind === 'scheduled' ? 4500 : 1500;
    const sinceShown = Date.now() - shownAt.current;
    const stuck = setTimeout(finish, 30_000);
    let timer = null;
    if (!speaking) {
      const wait = Math.max(voice ? 1500 : 2500, minimum - sinceShown);
      timer = setTimeout(finish, wait);
    }
    return () => {
      clearTimeout(timer);
      clearTimeout(stuck);
    };
  }, [outcome, speaking, voice, finish]);

  const open = useCallback(
    (firstLine = '') => {
      clearTimeout(closeTimer.current);
      if (!openRef.current) {
        openRef.current = true;
        draft.current = null;
        endingRef.current = false;
        setOutcome(null);
        setMessages([]);
        setMicOn(true);
        setIsOpen(true);
        if (firstLine) {
          blip();
          send(firstLine);
        } else if (voiceRef.current && window.speechSynthesis) {
          say('buddy', GREETING, { spokenText: "I'm listening.", brief: true });
        } else {
          blip();
          say('buddy', GREETING, { silent: true });
        }
      }
    },
    [send, say],
  );

  // What Buddy does with each thing it hears, from whichever ears are in use.
  // `texts` are the guesses at what was said; `i` tells one utterance from the next.
  useEffect(() => {
    hear.current = (texts, isFinal, i, source = 'local') => {
      let said = texts[0]?.trim();
      if (!said || speakingRef.current || Date.now() < quietUntil.current) return;
      // The browser's recogniser is only there to wake Buddy at once. Once the
      // popup is open, the on-device ears (which filter noise) take over.
      if (source === 'fast' && openRef.current && ears.current) return;
      // The microphone can pick up Buddy's own voice a moment late: not you.
      const heardNormal = normal(said);
      if (
        heardNormal.length >= 10 &&
        spoken.current.some((line) => line.includes(heardNormal))
      ) {
        return;
      }
      // Her greeting may arrive joined to your request: drop only her words.
      const echo = spoken.current.find(
        (line) => line.length >= 8 && heardNormal.startsWith(line),
      );
      if (echo) {
        const rest = said.split(/\s+/).slice(echo.split(' ').length).join(' ');
        if (rest.trim().length < 3) return;
        said = rest;
        texts = [rest, ...texts.slice(1)];
      }
      failures.current = 0;
      // With the popup open and its microphone off, only typing counts.
      if (openRef.current && !micOnRef.current) return;
      const heardWake = findWake(texts);
      if (!openRef.current) {
        if (!heardWake) return;
        // Open at once; the words that follow it are the first request.
        wokeAt.current = i;
        open();
      }
      const words =
        i === wokeAt.current && heardWake
          ? heardWake.text.slice(heardWake.match.index + heardWake.match[0].length)
          : said.replace(LEADING_WAKE, '');
      if (!isFinal) {
        setHeard(words);
        return;
      }
      if (i === wokeAt.current) wokeAt.current = -1;
      if (words.trim()) send(words);
      else {
        setHeard('');
      }
    };
    // The browser's speech recognition hands over results in this shape.
    handlers.current = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i += 1) {
        const result = e.results[i];
        hear.current(
          Array.from(result, (alt) => alt.transcript),
          result.isFinal,
          i,
          'fast',
        );
      }
    };
  });

  /** Says once per tab that Buddy is listening, so it is clear that it is on. */
  const announce = useCallback(() => {
    try {
      if (sessionStorage.getItem('buddy-told')) return;
      sessionStorage.setItem('buddy-told', '1');
    } catch {
      return;
    }
    toast('Hey Buddy is listening', {
      id: 'buddy-listening',
      description: 'Say "Hey Buddy" anywhere in the app.',
      duration: 3500,
    });
  }, []);

  const stopEars = useCallback(() => {
    ears.current?.stop();
    ears.current = null;
    startingEars.current = false;
  }, []);

  /**
   * The on-device ears: only human English speech gets through (see lib/ears.js).
   * Returns false when they cannot run here, so the browser's own recogniser is
   * used instead.
   */
  const startLocal = useCallback(async () => {
    if (earsBroken.current) return false;
    if (ears.current || startingEars.current) return true;
    startingEars.current = true;
    try {
      const handle = await startEars({
        onProgress: (percent) =>
          toast('Getting Buddy ready', {
            id: 'buddy-load',
            description: `Downloading the voice model, ${percent}%. One time only.`,
            duration: Infinity,
          }),
        onSpeechStart: () => {
          if (
            !openRef.current ||
            speakingRef.current ||
            endingRef.current ||
            !micOnRef.current
          )
            return;
          setHeard(HEARING);
          // If nothing comes of it (a cough, a noise), do not leave the icon up.
          clearTimeout(heardTimer.current);
          heardTimer.current = setTimeout(() => setHeard(''), 9000);
        },
        onText: (text, utterance) => hear.current([text], true, 1000 + utterance),
        // About a second into a sentence, so the popup opens on "Hey Buddy" at once.
        onEarly: (text, utterance) => hear.current([text], false, 1000 + utterance),
        wantEarly: () => !openRef.current,
        canHear: () => !speakingRef.current && Date.now() >= quietUntil.current,
      });
      toast.dismiss('buddy-load');
      startingEars.current = false;
      if (!wantMic.current) {
        handle.stop(); // switched off while it was loading
        return true;
      }
      ears.current = handle;
      setLive(true);
      announce();
      return true;
    } catch (err) {
      toast.dismiss('buddy-load');
      startingEars.current = false;
      if (err?.name === 'NotAllowedError' || err?.name === 'NotFoundError') {
        // The microphone itself is the problem; the browser's recogniser would hit it too.
        fatal.current = true;
        setWake(false);
        toast.error('Buddy cannot hear you', {
          id: 'buddy-denied',
          description:
            'Allow the microphone for this site in your browser, then try again.',
          action: {
            label: 'Try again',
            onClick: () => {
              fatal.current = false;
              setWake(true);
            },
          },
        });
        return true;
      }
      earsBroken.current = true;
      toast('Using your browser’s speech recognition', {
        id: 'buddy-fallback',
        description:
          'Buddy’s on-device voice model could not start, so it will be less picky.',
      });
      return false;
    }
  }, [announce]);

  const startRecogniser = useCallback(() => {
    if (rec.current || fatal.current) return;
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) return;
    const r = new Recognition();
    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = 3; // more guesses at what was said: easier to wake
    // The browser's own English (en-IN, en-GB…) hears local accents better.
    r.lang =
      !langFallback.current && navigator.language?.toLowerCase().startsWith('en')
        ? navigator.language
        : 'en-US';
    startedAt.current = Date.now();
    r.onstart = () => {
      setLive(true);
      announce();
    };
    r.onresult = (e) => handlers.current(e);
    r.onerror = (e) => {
      if (e.error === 'network') {
        toast.error('Buddy cannot reach the speech service', {
          id: 'buddy-network',
          description:
            'Voice needs an internet connection, and Chrome or Edge. Brave and Firefox do not work.',
        });
      }
      if (e.error === 'language-not-supported') langFallback.current = true;
      if (e.error === 'audio-capture') {
        toast.error('Buddy cannot find a microphone', {
          id: 'buddy-mic',
          description: 'Plug one in or choose it in your browser settings.',
        });
      }
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        fatal.current = true;
        wantMic.current = false;
        setWake(false);
        setMicOn(false);
        toast.error('Buddy cannot hear you', {
          id: 'buddy-denied',
          description:
            'Allow the microphone for this site in your browser, then try again.',
          action: {
            label: 'Try again',
            onClick: () => {
              fatal.current = false;
              setWake(true);
              setMicOn(true);
              window.dispatchEvent(new Event('focus'));
            },
          },
        });
      }
    };
    r.onend = () => {
      rec.current = null;
      setLive(false);
      // The browser stops listening now and then; carry on while it is wanted.
      // An idle session that simply timed out restarts at once. Only a session
      // that died straight away backs off, so a broken connection cannot loop.
      failures.current = Date.now() - startedAt.current > 2500 ? 0 : failures.current + 1;
      if (wantMic.current) {
        setTimeout(startRecogniser, Math.min(150 * failures.current ** 2, 4000));
      }
    };
    rec.current = r;
    try {
      r.start();
    } catch {
      rec.current = null;
    }
  }, [announce]);

  const listening = supported && (wake || (isOpen && micOn));
  /**
   * Both at once. The browser's recogniser answers in a fraction of a second, so
   * the popup opens the instant "Hey Buddy" is said, even while the on-device
   * model is still loading. The on-device ears then take over for what you say.
   */
  const startListening = useCallback(() => {
    startRecogniser();
    startLocal();
  }, [startLocal, startRecogniser]);
  useEffect(() => {
    wantMic.current = listening;
    if (listening) startListening();
    else {
      stopEars();
      setLive(false);
      rec.current?.abort();
    }
    return () => {
      wantMic.current = false;
      stopEars();
      rec.current?.abort();
    };
  }, [listening, startListening, stopEars]);

  // Keeps "Hey Buddy" alive on every page: a browser can stop listening when a
  // tab sleeps, so look again whenever the tab wakes and every few seconds.
  useEffect(() => {
    if (!supported) return undefined;
    const check = () => {
      const idle =
        !rec.current || (!ears.current && !startingEars.current && !earsBroken.current);
      if (wantMic.current && idle && !fatal.current && !document.hidden) startListening();
    };
    // Some browsers only let listening begin after a click or key press: the
    // first one anywhere gives it that, even if the automatic start was refused.
    const kick = () => {
      if (kicked.current) return;
      kicked.current = true;
      fatal.current = false;
      setWake(true);
      check();
    };
    window.addEventListener('pointerdown', kick, { once: true });
    window.addEventListener('keydown', kick, { once: true });
    const every = setInterval(check, 2000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => {
      clearInterval(every);
      window.removeEventListener('pointerdown', kick);
      window.removeEventListener('keydown', kick);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, [supported, startListening]);

  const value = { open, supported, listening: live };
  const state = busy
    ? 'thinking'
    : speaking
      ? 'speaking'
      : listening && micOn
        ? 'listening'
        : 'idle';

  return (
    <BuddyContext.Provider value={value}>
      {children}
      <BuddyDialog
        isOpen={isOpen}
        onClose={finish}
        outcome={outcome}
        messages={messages}
        state={state}
        busy={busy}
        heard={heard}
        text={text}
        setText={setText}
        send={send}
        supported={supported}
        micOn={micOn}
        toggleMic={() => {
          fatal.current = false;
          setMicOn((on) => !on);
        }}
        voice={voice}
        toggleVoice={() => {
          setVoice((on) => !on);
          store('buddy-voice', voice ? 'off' : 'on');
        }}
      />
    </BuddyContext.Provider>
  );
}

const STATE_LABEL = {
  listening: 'Listening…',
  thinking: 'Thinking…',
  speaking: 'Speaking…',
  idle: 'Type your request',
};

function BuddyDialog({
  isOpen,
  onClose,
  outcome,
  messages,
  state,
  busy,
  heard,
  text,
  setText,
  send,
  supported,
  micOn,
  toggleMic,
  voice,
  toggleVoice,
}) {
  const end = useRef(null);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, heard, outcome]);

  return (
    <Dialog open={isOpen} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        className="gap-0 overflow-hidden rounded-3xl p-0 sm:max-w-md"
        // A lighter backdrop (no blur) so the popup appears instantly.
        overlayClassName="!backdrop-blur-none bg-black/50"
        onOpenAutoFocus={(e) => e.preventDefault()}
        // A stray click or a notification must never close it; use the X or Esc.
        onInteractOutside={(e) => e.preventDefault()}
      >
        <div className="buddy-glow relative px-6 pt-7 pb-4 text-center">
          <Button
            variant="ghost"
            size="icon-sm"
            className="absolute top-2 left-2 text-muted-foreground"
            aria-label={voice ? 'Mute Buddy' : 'Let Buddy talk'}
            onClick={toggleVoice}
          >
            {voice ? <Volume2 /> : <VolumeX />}
          </Button>
          <div className={cn('buddy-wave', `buddy-wave-${state}`)} aria-hidden>
            {Array.from({ length: 7 }, (_, i) => (
              <i key={i} />
            ))}
          </div>
          <DialogTitle className="font-heading mt-3 text-2xl leading-none font-extrabold tracking-tight">
            Buddy
          </DialogTitle>
          <DialogDescription className="mt-1.5 text-sm text-muted-foreground">
            {STATE_LABEL[state]}
          </DialogDescription>
        </div>

        <div className="flex h-64 flex-col gap-2 overflow-y-auto px-5 py-3">
          {messages.map((m) => (
            <p
              key={m.id}
              className={cn(
                'buddy-msg max-w-[88%] rounded-2xl px-4 py-2.5 text-[0.9375rem] leading-snug',
                m.from === 'me'
                  ? 'self-end rounded-br-md bg-primary text-primary-foreground'
                  : 'self-start rounded-bl-md bg-surface-2 ring-1 ring-edge',
              )}
            >
              {m.text}
            </p>
          ))}
          {heard && (
            <p className="buddy-msg flex max-w-[88%] items-center gap-2 self-end rounded-2xl rounded-br-md bg-primary/40 px-4 py-2.5 text-[0.9375rem] text-foreground">
              {heard === HEARING ? (
                <Mic
                  className="size-5 animate-pulse text-primary"
                  aria-label="Listening"
                />
              ) : (
                heard
              )}
            </p>
          )}
          {busy && (
            <span className="buddy-dots self-start" aria-label="Buddy is thinking">
              <i />
              <i />
              <i />
            </span>
          )}
          {outcome?.kind === 'scheduled' && (
            <div className="buddy-msg mt-1 rounded-2xl border border-primary/40 bg-primary/10 p-4">
              <p className="flex items-center gap-2 text-sm font-semibold text-primary">
                <CalendarCheck className="size-4.5" /> Scheduled
              </p>
              <p className="mt-1.5 text-lg leading-tight font-bold">{outcome.title}</p>
              <p className="mt-1 text-sm">
                {outcome.when}
                {outcome.repeat === 'daily' && ' · every day'}
                {outcome.repeat === 'weekly' && ' · every week'}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                With {outcome.names.join(', ')}
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                You and everyone invited will be reminded a day and an hour before.
              </p>
            </div>
          )}
          <div ref={end} />
        </div>

        {outcome?.kind === 'scheduled' ? null : (
          <form
            className="p-4 pt-1"
            onSubmit={(e) => {
              e.preventDefault();
              send(text);
            }}
          >
            <div className="flex items-center gap-1.5 rounded-full border border-line bg-surface-2 p-1.5 pl-2 transition focus-within:border-primary/70 focus-within:ring-2 focus-within:ring-primary/25">
              {supported && (
                <button
                  type="button"
                  aria-label={
                    micOn ? 'Turn the microphone off' : 'Turn the microphone on'
                  }
                  aria-pressed={micOn}
                  onClick={toggleMic}
                  className={cn(
                    'grid size-9 shrink-0 place-items-center rounded-full transition',
                    micOn
                      ? 'bg-primary/15 text-primary'
                      : 'text-muted-foreground hover:bg-surface hover:text-foreground',
                  )}
                >
                  {micOn ? <Mic className="size-4.5" /> : <MicOff className="size-4.5" />}
                </button>
              )}
              <input
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Type a message"
                maxLength={500}
                className="h-9 min-w-0 flex-1 bg-transparent px-1 text-sm outline-none placeholder:text-muted-foreground"
              />
              <button
                type="submit"
                disabled={busy || !text.trim()}
                aria-label="Send"
                className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground transition hover:brightness-110 disabled:opacity-40"
              >
                <ArrowUp className="size-4.5" />
              </button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

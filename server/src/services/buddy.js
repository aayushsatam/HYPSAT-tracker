// Buddy: understands a spoken or typed request to schedule a meeting and asks
// for whatever is still missing, one question at a time. It is plain rules, so
// it needs no API key and nothing leaves the server. Each call gets the draft
// so far and one new sentence, and returns the updated draft and what to say.
//
// Times are the user's wall-clock time. The caller passes `now` as a wall-clock
// string ("YYYY-MM-DDTHH:mm") and gets the start back the same way.

const { DEFAULT_REMINDERS, reminderLabel } = require('./dates');

const WEEKDAYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
];
const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];
const DAY_MS = 86_400_000;

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) =>
  `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const wall = (s) => new Date(`${s}:00Z`);
const addDays = (d, n) => new Date(d.getTime() + n * DAY_MS);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

const monthIndex = (word) =>
  MONTHS.findIndex((m) => m === word || (word.length >= 3 && m.startsWith(word)));
const MONTH_RE = `(${MONTHS.map((m) => m.slice(0, 3)).join('|')})[a-z]*\\.?`;
const WORD_NUMBERS = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
};

const emptyDraft = () => ({
  title: '',
  attendeeIds: [],
  date: '',
  time: '',
  repeat: 'none',
  link: '',
  asking: '',
  pendingHour: null,
  ambiguous: [],
  reminders: [], // extra reminder times asked for, in minutes before
  onlyReminders: false, // "only remind…": no day-and-hour defaults
});

const NUMBER_WORDS = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  'forty five': 45,
};

/**
 * "remind everyone 15 minutes before", "remind them 2 hours and 30 minutes
 * before", "remind half an hour before": the extra reminder times, in minutes
 * before the meeting, and the sentence without them.
 */
function readReminders(lower) {
  const at = lower.search(/\bremind/);
  if (at < 0 || !/\b(before|prior|ahead|earlier)\b/.test(lower.slice(at))) {
    return { text: lower, offsets: [], only: false };
  }
  const found = [];
  const unit = '(minutes?|mins?|hours?|hrs?|days?)';
  const number = `(\\d+(?:\\.\\d+)?|${Object.keys(NUMBER_WORDS).join('|')})`;
  const duration = new RegExp(`\\b${number}\\s*${unit}\\b`, 'g');
  const minutes = (n, u) =>
    Math.round(n * (u.startsWith('d') ? 1440 : u.startsWith('h') ? 60 : 1));
  let rest =
    lower.slice(0, at) +
    lower.slice(at).replace(/\bhalf an? hour\b/g, () => {
      found.push(30);
      return ' ';
    });
  rest = rest.replace(/\bquarter of an hour\b/g, () => {
    found.push(15);
    return ' ';
  });
  rest = rest.replace(duration, (whole, n, u, index) => {
    if (index < at) return whole; // before the word "remind": part of the meeting time
    found.push(minutes(Number.isNaN(Number(n)) ? NUMBER_WORDS[n] : Number(n), u));
    return ' ';
  });
  // Take "remind everyone" out so "everyone" is not read as the guest list.
  rest = rest
    .replace(
      /\bremind(?:er|ers|ing|s)?\b(?:\s+(?:everyone|everybody|them|all of them|all|me|us|the team|the attendees|attendees|people))?/g,
      ' ',
    )
    .replace(/\b(?:before|prior to|ahead of time|earlier)\b/g, ' ');
  const offsets = [...new Set(found)].filter((m) => m >= 1 && m <= 10080);
  return {
    text: rest,
    offsets,
    only: /\b(only|just)\b/.test(lower.slice(Math.max(0, at - 12))),
  };
}

/** Removes the matched part so later readers do not trip over it. */
function take(text, regex) {
  const match = regex.exec(text);
  if (!match) return { text, match: null };
  return {
    text: text.slice(0, match.index) + ' ' + text.slice(match.index + match[0].length),
    match,
  };
}

function readLink(text) {
  const m =
    /\b((?:https?:\/\/|www\.)[^\s]+|(?:[a-z0-9-]+\.)+(?:com|us|org|net|io|co|in)\/[^\s]*)/i.exec(
      text,
    );
  if (!m) return { text, link: '' };
  return { text: text.replace(m[0], ' '), link: m[0].replace(/[.,;!?]+$/, '') };
}

function readRepeat(text) {
  if (/\b(every ?day|daily|each day)\b/.test(text)) return 'daily';
  if (
    /\b(every ?week|weekly|each week|every (mon|tues|wednes|thurs|fri|satur|sun)day)\b/.test(
      text,
    )
  ) {
    return 'weekly';
  }
  if (/\b(only once|just once|one ?time|no repeat|doesn'?t repeat)\b/.test(text))
    return 'none';
  return null;
}

/** A calendar day from the sentence, as YYYY-MM-DD, or null. */
function readDate(input, today) {
  let text = input;
  let m;
  const base = wall(`${today}T00:00`);

  ({ text, match: m } = take(text, /\b(\d{4})-(\d{2})-(\d{2})\b/));
  if (m) return { text, date: m[0] };

  ({ text, match: m } = take(
    text,
    new RegExp(
      `\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_RE}(?:\\s+(\\d{4}))?`,
    ),
  ));
  if (m) return { text, date: fromParts(base, monthIndex(m[2]), Number(m[1]), m[3]) };

  ({ text, match: m } = take(
    text,
    new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`),
  ));
  if (m) return { text, date: fromParts(base, monthIndex(m[1]), Number(m[2]), m[3]) };

  ({ text, match: m } = take(text, /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/));
  if (m) {
    const year = m[3] && (m[3].length === 2 ? `20${m[3]}` : m[3]);
    return { text, date: fromParts(base, Number(m[2]) - 1, Number(m[1]), year) };
  }

  ({ text, match: m } = take(text, /\bday after tomorrow\b/));
  if (m) return { text, date: ymd(addDays(base, 2)) };
  ({ text, match: m } = take(text, /\b(tomorrow|tmrw|tomorow)\b/));
  if (m) return { text, date: ymd(addDays(base, 1)) };
  ({ text, match: m } = take(
    text,
    /\b(today|tonight|this evening|this afternoon|this morning)\b/,
  ));
  if (m) return { text, date: today, hint: m[1] };

  ({ text, match: m } = take(
    text,
    /\bin (\d+|a|one|two|three|four|five|six|seven) (day|days|week|weeks)\b/,
  ));
  if (m) {
    const n = /^\d+$/.test(m[1]) ? Number(m[1]) : (WORD_NUMBERS[m[1]] ?? 1);
    return { text, date: ymd(addDays(base, n * (m[2].startsWith('week') ? 7 : 1))) };
  }

  ({ text, match: m } = take(
    text,
    new RegExp(`\\b(next |this |on )?(${WEEKDAYS.join('|')})\\b`),
  ));
  if (m) {
    const target = WEEKDAYS.indexOf(m[2]);
    let diff = (target - base.getUTCDay() + 7) % 7 || 7;
    // "next friday" said midweek means the one in the following week.
    if (m[1] === 'next ' && base.getUTCDay() + diff < 7) diff += 7;
    return { text, date: ymd(addDays(base, diff)) };
  }
  return { text, date: null };
}

function fromParts(base, month, day, year) {
  if (month < 0 || day < 1 || day > 31) return null;
  let y = year ? Number(year) : base.getUTCFullYear();
  let d = new Date(Date.UTC(y, month, day));
  if (d.getUTCMonth() !== month) return null; // such as 31 February
  if (!year && d < base) {
    y += 1;
    d = new Date(Date.UTC(y, month, day));
  }
  return ymd(d);
}

/** A time of day: { hour, minute } (24h), { hour, minute, ambiguous } or null. */
function readTime(input, hint) {
  // Speech often gives "three PM" or "at three": turn those words into digits.
  const words = Object.keys(WORD_NUMBERS).join('|');
  let text = input
    .replace(
      new RegExp(`\\b(${words})\\b(?=\\s*(?:[ap]\\.?\\s?m\\b|o'?clock))`, 'g'),
      (w) => String(WORD_NUMBERS[w]),
    )
    .replace(
      new RegExp(`\\b(at|by|around)\\s+(${words})\\b`, 'g'),
      (_, pre, w) => `${pre} ${WORD_NUMBERS[w]}`,
    );
  let m;
  ({ text, match: m } = take(text, /\b(noon|midday)\b/));
  if (m) return { text, hour: 12, minute: 0 };
  ({ text, match: m } = take(text, /\bmidnight\b/));
  if (m) return { text, hour: 0, minute: 0 };

  ({ text, match: m } = take(text, /\b(\d{1,2})(?:[:.](\d{2}))?\s*([ap])\.?\s?m\b\.?/));
  if (m) return { text, ...to24(Number(m[1]), Number(m[2] ?? 0), m[3] === 'p') };

  ({ text, match: m } = take(text, /\b([01]?\d|2[0-3]):([0-5]\d)\b/));
  if (m) {
    const hour = Number(m[1]);
    const minute = Number(m[2]);
    return {
      text,
      ...(hour >= 1 && hour <= 12 ? withHint(hour, minute, hint) : { hour, minute }),
    };
  }

  ({ text, match: m } = take(text, /\b(?:at|by|around|@)\s*(\d{1,2})(?:\s*o'?clock)?\b/));
  if (m) {
    const hour = Number(m[1]);
    if (hour > 23) return { text: input, hour: null };
    return {
      text,
      ...(hour >= 1 && hour <= 12 ? withHint(hour, 0, hint) : { hour, minute: 0 }),
    };
  }
  return { text: input, hour: null };
}

function to24(hour, minute, pm) {
  if (hour < 1 || hour > 12 || minute > 59) return { hour: null };
  return { hour: (hour % 12) + (pm ? 12 : 0), minute };
}

/** "in the evening" and the like settle AM or PM; otherwise it stays ambiguous. */
function withHint(hour, minute, hint) {
  if (/morning/.test(hint ?? '')) return to24(hour, minute, false);
  if (/afternoon|evening|night/.test(hint ?? '')) return to24(hour, minute, true);
  return { hour, minute, ambiguous: true };
}

function readTitle(text) {
  const m =
    /\b(?:called|named|titled|title)\s+["“]?(.+?)["”]?(?=\s+(?:with|on|at|tomorrow|today|every|and)\b|[.,!?]|$)/i.exec(
      text,
    ) ??
    /\b(?:about|regarding|re:)\s+["“]?(.+?)["”]?(?=\s+(?:with|on|at|tomorrow|today|every)\b|[.,!?]|$)/i.exec(
      text,
    );
  return m ? cap(m[1].trim()) : '';
}

const normalise = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** The people named in the sentence; asks about a first name that is shared. */
function readPeople(text, people) {
  const said = ` ${normalise(text)} `;
  if (/\b(everyone|everybody|all of them|the whole team|all employees)\b/.test(said)) {
    return { ids: people.map((p) => p.id), ambiguous: [] };
  }
  const ids = [];
  const ambiguous = [];
  const firsts = new Map();
  for (const p of people) {
    const first = normalise(p.name).split(' ')[0];
    firsts.set(first, [...(firsts.get(first) ?? []), p]);
  }
  for (const p of people) {
    const full = normalise(p.name);
    const parts = full.split(' ');
    if (said.includes(` ${full} `)) {
      ids.push(p.id);
      continue;
    }
    // A last name on its own also works when it is unique.
    const rest = parts.slice(1).filter((w) => w.length > 2);
    if (rest.some((w) => said.includes(` ${w} `))) {
      ids.push(p.id);
      continue;
    }
    const first = parts[0];
    if (first.length < 2 || !said.includes(` ${first} `)) continue;
    const sharing = firsts.get(first);
    if (sharing.length === 1) ids.push(p.id);
    else sharing.forEach((s) => !ambiguous.includes(s.id) && ambiguous.push(s.id));
  }
  return { ids, ambiguous };
}

const QUIT =
  /\b(never ?mind|forget it|cancel (this|that|it|everything)|stop|abort|close buddy|go away)\b/;

const fmtDate = (date) => {
  const d = wall(`${date}T00:00`);
  return `${cap(WEEKDAYS[d.getUTCDay()]).slice(0, 3)}, ${d.getUTCDate()} ${cap(MONTHS[d.getUTCMonth()]).slice(0, 3)}${
    d.getUTCFullYear() === new Date().getUTCFullYear() ? '' : ` ${d.getUTCFullYear()}`
  }`;
};
const fmtTime = (time) => {
  const [h, m] = time.split(':').map(Number);
  return `${h % 12 || 12}:${pad(m)} ${h < 12 ? 'AM' : 'PM'}`;
};
const list = (names) =>
  names.length < 3
    ? names.join(' and ')
    : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/**
 * One turn. `people` are those who can be invited; `now` is "YYYY-MM-DDTHH:mm".
 * Returns { draft, reply, status } where status is `asking`,
 * `ready` (the caller may create the meeting) or `cancelled`.
 */
function step({ text, draft: previous, people, now, zoomEnabled }) {
  const draft = { ...emptyDraft(), ...previous };
  const untouched = { ...draft };
  // Already part-way through setting a meeting up?
  const started = Boolean(
    draft.attendeeIds.length || draft.date || draft.time || draft.title || draft.asking,
  );
  const [today, nowTime] = now.split('T');
  const raw = String(text ?? '').trim();
  const lower = raw.toLowerCase().replace(/\s+/g, ' ');
  if (!lower) return ask(draft, people, zoomEnabled, 'I did not catch that.');

  // Only a short "never mind" ends it: the same words inside a long request do not.
  if (QUIT.test(lower) && lower.split(' ').length <= 6)
    return { draft: emptyDraft(), reply: 'Okay, forget it.', status: 'cancelled' };

  let rest = lower;

  const reminded = readReminders(rest);
  if (reminded.offsets.length) {
    draft.reminders = [...new Set([...draft.reminders, ...reminded.offsets])];
    draft.onlyReminders = draft.onlyReminders || reminded.only;
    rest = reminded.text;
  }

  const linked = readLink(raw);
  if (linked.link) {
    draft.link = linked.link;
    rest = readLink(rest).text;
  }

  const repeat = readRepeat(rest);
  if (repeat) draft.repeat = repeat;

  // A first name that was ambiguous: the answer picks one of them.
  if (draft.ambiguous.length) {
    const pool = people.filter((p) => draft.ambiguous.includes(p.id));
    const said = ` ${normalise(rest)} `;
    const hit = pool.filter((p) =>
      normalise(p.name)
        .split(' ')
        .slice(1)
        .some((w) => w.length > 1 && said.includes(` ${w} `)),
    );
    const byEmail = pool.filter((p) =>
      said.includes(` ${normalise(p.email.split('@')[0])} `),
    );
    const picked = hit.length === 1 ? hit : byEmail.length === 1 ? byEmail : [];
    if (picked.length) {
      draft.attendeeIds = [...new Set([...draft.attendeeIds, picked[0].id])];
      draft.ambiguous = [];
    } else if (/\b(both|all)\b/.test(said)) {
      draft.attendeeIds = [...new Set([...draft.attendeeIds, ...pool.map((p) => p.id)])];
      draft.ambiguous = [];
    }
  }

  const named = readPeople(rest, people);
  if (named.ids.length) {
    draft.attendeeIds = [...new Set([...draft.attendeeIds, ...named.ids])];
  }
  if (named.ambiguous.length && !draft.ambiguous.length)
    draft.ambiguous = named.ambiguous;

  // An answer to "AM or PM?" such as "pm", "in the evening".
  if (draft.pendingHour && /\b([ap])\.?m\b|morning|afternoon|evening|night/.test(rest)) {
    const pm = /\bp\.?m\b|afternoon|evening|night/.test(rest);
    const fixed = to24(draft.pendingHour.hour, draft.pendingHour.minute, pm);
    draft.time = `${pad(fixed.hour)}:${pad(fixed.minute)}`;
    draft.pendingHour = null;
  }

  let hint = '';
  const dated = readDate(rest, today);
  if (dated.date) draft.date = dated.date;
  hint = `${dated.hint ?? ''} ${rest}`;
  rest = dated.text;

  const timed = readTime(rest, hint);
  if (timed.hour !== null && timed.hour !== undefined) {
    if (timed.ambiguous) {
      draft.pendingHour = { hour: timed.hour, minute: timed.minute };
      draft.time = '';
    } else {
      draft.time = `${pad(timed.hour)}:${pad(timed.minute)}`;
      draft.pendingHour = null;
    }
    rest = timed.text;
  }

  const title = readTitle(raw);
  if (title) draft.title = title;

  // With a time but no day, take the next time it happens.
  if (draft.time && !draft.date) {
    draft.date = draft.time > nowTime ? today : ymd(addDays(wall(`${today}T00:00`), 1));
  }
  if (draft.date && draft.time && `${draft.date}T${draft.time}` <= now) {
    draft.date = '';
    draft.time = '';
    return ask(draft, people, zoomEnabled, 'That time has already passed.');
  }
  if (draft.date && draft.date < today) {
    draft.date = '';
    return ask(draft, people, zoomEnabled, 'That day has already passed.');
  }

  const understood =
    named.ids.length ||
    named.ambiguous.length ||
    dated.date ||
    timed.hour != null ||
    title ||
    linked.link ||
    reminded.offsets.length ||
    repeat;
  // A date or a time on its own ("what is the weather today") is not a meeting.
  const aboutMeeting =
    started || named.ids.length || named.ambiguous.length || MEETING_WORDS.test(lower);
  const small = !started && SMALL_TALK.find(([pattern]) => pattern.test(lower));
  if (small) return { draft: untouched, reply: small[1], status: 'asking' };
  if (!aboutMeeting) {
    return { draft: untouched, reply: sideTalk(lower), status: 'asking' };
  }
  if (!understood && started) {
    // Mid-conversation: say what went wrong, then ask the question again.
    return ask(
      draft,
      people,
      zoomEnabled,
      draft.asking === 'people'
        ? 'I could not find anyone with that name.'
        : "Sorry, I didn't get that.",
    );
  }
  return ask(draft, people, zoomEnabled);
}

const MEETING_WORDS =
  /\b(meeting|meet|schedule|set up|book|arrange|catch ?up|sync|call|stand ?up)\b/;

const SMALL_TALK = [
  [
    /^(hi|hey|hello|yo|hola|namaste|good (morning|afternoon|evening))\b[\s!.,]*(buddy)?[\s!.]*$/,
    "Hi! I'm Buddy. Tell me who should join and when, and I'll set the meeting up.",
  ],
  [
    /\b(thanks|thank you|cheers|appreciate)\b/,
    "You're welcome! Say the word if there's another meeting to set up.",
  ],
  [
    /\b(help|what can you do|who are you|how do you work)\b/,
    'I schedule meetings. Tell me who should join and when. I invite them, and remind everyone a day and an hour before.',
  ],
  [
    /\b(cancel|delete|remove|reschedule|postpone|move|change|edit)\b.*\bmeeting/,
    "I can't change or cancel meetings yet. Use Change or Cancel meeting on a meeting in the list. I can set up new ones for you.",
  ],
];
const NOT_MINE = [
  "I can't help with that one, but setting up meetings is my thing. Who should join, and when?",
  "That's outside what I can do. I can schedule meetings, invite people and remind them. Who's it with?",
  "I'm not able to do that, sorry. What I do well is scheduling meetings. Who would you like to meet?",
];

/** A reply for something that is not about setting up a meeting. */
function sideTalk(lower) {
  const hit = SMALL_TALK.find(([pattern]) => pattern.test(lower));
  return hit ? hit[1] : NOT_MINE[lower.length % NOT_MINE.length];
}

/** Asks for the next missing thing, or says the meeting is ready to schedule. */
function ask(draft, people, zoomEnabled, lead = '') {
  const say = (asking, question) => ({
    draft: { ...draft, asking },
    reply: [lead, question].filter(Boolean).join(' '),
    status: 'asking',
  });
  if (draft.ambiguous.length) {
    const pool = people.filter((p) => draft.ambiguous.includes(p.id));
    return say(
      'people',
      `Which one do you mean: ${list(pool.map((p) => `${p.name} (${p.email})`))}? Say the surname, or both.`,
    );
  }
  if (!draft.attendeeIds.length) return say('people', 'Who should attend?');
  if (draft.pendingHour) {
    return say(
      'time',
      `Is ${draft.pendingHour.hour}:${pad(draft.pendingHour.minute)} in the morning or in the evening?`,
    );
  }
  if (!draft.date && !draft.time) return say('when', 'When should it be?');
  if (!draft.time) return say('time', 'What time?');

  const names = draft.attendeeIds
    .map((id) => people.find((p) => p.id === id)?.name)
    .filter(Boolean);
  const repeat = { none: '', daily: ', every day', weekly: ', every week' }[draft.repeat];
  const title = draft.title || `Meeting with ${list(names)}`;
  // A day and an hour before unless told "only"; whatever else was asked is added.
  const offsets = [
    ...new Set([...(draft.onlyReminders ? [] : DEFAULT_REMINDERS), ...draft.reminders]),
  ].sort((a, b) => b - a);
  const reply =
    `Done. "${title}" is set for ${fmtDate(draft.date)} at ${fmtTime(draft.time)}${repeat}. ` +
    `Everyone is invited and will be reminded ${list(offsets.map(reminderLabel))} before.`;
  return {
    draft: { ...draft, title, asking: '', reminderOffsets: offsets },
    reply,
    status: 'ready',
  };
}

module.exports = { step, emptyDraft };

// Pure rules: no screen, no storage. Covered by tests/index.html.

/** Taps closer together than this count as one. Also adjustable in the app. */
export const DEFAULT_TAP_GAP_MS = 300;

/** If he forgets to press Finish for this long, the clock stops at the last rep. */
export const IDLE_LIMIT_MS = 5 * 60 * 1000;

const BACKUP_APP = 'pressup-counter';
const BACKUP_FORMAT = 1;
const MODES = ['tap', 'camera'];

/** Rejects a tap that lands too soon after the last one that counted. */
export function createTapGuard(gapMs = DEFAULT_TAP_GAP_MS) {
  let last = -Infinity;
  return {
    setGap(ms) { gapMs = ms; },
    accept(time) {
      if (time - last < gapMs) return false;
      last = time;
      return true;
    },
  };
}

/* ---------- Sessions ---------- */

export function newSession(now, mode = 'tap') {
  return {
    id: `${now.toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
    mode,
    status: 'active',
    startedAt: now,
    lastActiveAt: now,
    endedAt: null,
    pausedMs: 0,
    reps: 0,
  };
}

/** End a session that is on screen. Long idle time at the end is not counted. */
export function finishSession(s, now) {
  const idle = now - s.lastActiveAt;
  const end = idle > IDLE_LIMIT_MS || idle < 0 ? s.lastActiveAt : now;
  return { ...s, status: 'done', endedAt: end };
}

/** End a session found when the app reopens: it stopped at the last rep. */
export function closeInterrupted(s) {
  return { ...s, status: 'done', endedAt: s.lastActiveAt };
}

/** Carry on with a session. Time spent away does not count towards duration. */
export function resumeSession(s, now) {
  const stopped = s.endedAt ?? s.lastActiveAt;
  return {
    ...s,
    status: 'active',
    endedAt: null,
    pausedMs: s.pausedMs + Math.max(0, now - stopped),
    lastActiveAt: now,
  };
}

export function durationMs(s) {
  return Math.max(0, (s.endedAt ?? s.lastActiveAt) - s.startedAt - (s.pausedMs || 0));
}

/* ---------- Totals ---------- */

// Built from calendar dates, not multiples of 24 hours, so clock changes are safe.
export function dayStart(time) {
  const d = new Date(time);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Weeks start on Monday. */
export function weekStart(time) {
  const d = new Date(time);
  const sinceMonday = (d.getDay() + 6) % 7;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - sinceMonday).getTime();
}

/** A session belongs to the day it started, even if it runs past midnight. */
export function totals(sessions, now) {
  const today = dayStart(now);
  const week = weekStart(now);
  const out = { today: 0, week: 0, best: 0 };
  for (const s of sessions) {
    if (s.startedAt >= today) out.today += s.reps;
    if (s.startedAt >= week) out.week += s.reps;
    out.best = Math.max(out.best, s.reps);
  }
  return out;
}

export const newestFirst = (sessions) =>
  [...sessions].sort((a, b) => b.startedAt - a.startedAt);

/* ---------- Words ---------- */

export function formatDuration(ms) {
  const total = Math.round(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h) return `${h} h ${m} min`;
  if (m) return s ? `${m} min ${s} s` : `${m} min`;
  return `${s} s`;
}

export const formatDate = (time) =>
  new Date(time).toLocaleDateString('fr-FR', {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
  });

export const formatTime = (time) =>
  new Date(time).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });

// French uses the singular for 0 and 1.
export const pressUps = (n) => `${n} pompe${n < 2 ? '' : 's'}`;

/* ---------- Backup ---------- */

export function makeBackup(sessions, now) {
  return JSON.stringify({
    app: BACKUP_APP,
    format: BACKUP_FORMAT,
    exportedAt: new Date(now).toISOString(),
    sessions: sessions.map(cleanSession).filter(Boolean),
  }, null, 2);
}

export function backupName(now) {
  const d = new Date(now);
  const two = (n) => String(n).padStart(2, '0');
  return `sauvegarde-pompes-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}.json`;
}

/** Returns { sessions, skipped }. Throws an Error with a message fit to show him. */
export function readBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch { data = null; }
  if (!data || data.app !== BACKUP_APP || !Array.isArray(data.sessions)) {
    throw new Error('Ce fichier n’est pas une sauvegarde de pompes. Rien n’a été modifié.');
  }
  if (data.format > BACKUP_FORMAT) {
    throw new Error('Cette sauvegarde vient d’une version plus récente. Fermez puis rouvrez l’application, et réessayez.');
  }
  const byId = new Map();
  for (const raw of data.sessions) {
    const s = cleanSession(raw);
    if (s) byId.set(s.id, s);
  }
  return { sessions: [...byId.values()], skipped: data.sessions.length - byId.size };
}

// Keeps only known fields with sensible values, or returns null.
function cleanSession(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const { id, mode, startedAt, endedAt, pausedMs, reps } = raw;
  const isDate = (t) => Number.isFinite(t) && t > 0 && t < 8.64e15;
  if (typeof id !== 'string' || !id || id.length > 100) return null;
  if (!isDate(startedAt) || !isDate(endedAt) || endedAt < startedAt) return null;
  if (!Number.isInteger(reps) || reps < 1 || reps > 100000) return null;
  return {
    id,
    mode: MODES.includes(mode) ? mode : 'tap',
    status: 'done',
    startedAt,
    lastActiveAt: endedAt,
    endedAt,
    pausedMs: Number.isFinite(pausedMs) && pausedMs > 0 ? pausedMs : 0,
    reps,
  };
}

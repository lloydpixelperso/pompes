import * as L from './logic.js';
import * as store from './store.js';
import { beep, unlockSound, keepAwake, canSpeak, speak, unlockSpeech, stopSpeaking } from './device.js';

const $ = (id) => document.getElementById(id);
const guard = L.createTapGuard();
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

let session = null;      // the session being counted, or null
let past = [];           // finished sessions
let soundOn = true;
let voiceOn = false;

/* ---------- Saving ---------- */

// The count on screen never waits for storage, but a failure is always shown.
async function save(work) {
  try {
    await work;
    $('problem').hidden = true;
    return true;
  } catch (err) {
    console.error(err);
    $('problem').textContent = 'L’enregistrement ne fonctionne pas pour le moment. Vous pouvez continuer à compter, mais notez votre total.';
    $('problem').hidden = false;
    return false;
  }
}

/* ---------- Counter ---------- */

function drawCounter() {
  const reps = session?.reps ?? 0;
  $('count').textContent = reps;
  $('count').dataset.digits = String(reps).length;
  $('pad-label').textContent = session ? 'Touchez' : 'Touchez pour commencer';
  $('finish').hidden = !session;
  $('open-history').hidden = !!session;
  $('undo').disabled = !session;
  $('sound').textContent = `Bip : ${soundOn ? 'oui' : 'non'}`;
  $('sound').setAttribute('aria-pressed', soundOn);
  $('voice').textContent = `Compter à voix haute : ${voiceOn ? 'oui' : 'non'}`;
  $('voice').setAttribute('aria-pressed', voiceOn);
}

function addRep(tapTime) {
  if ($('surface').disabled || !guard.accept(tapTime)) return;
  const now = Date.now();
  session ??= L.newSession(now);
  session.reps += 1;
  session.lastActiveAt = now;
  drawCounter();
  showRep();
  if (soundOn) beep();
  save(store.saveSession(session));
  keepAwake(true);
  announce(session.reps);
}

// Either the app's voice or VoiceOver says the number, never both.
function announce(reps) {
  if (voiceOn) speak(String(reps));
  $('spoken').textContent = voiceOn ? '' : L.pressUps(reps);
}

function showRep() {
  const flash = getComputedStyle(document.documentElement).getPropertyValue('--flash');
  $('pad').animate([{ backgroundColor: flash }, { backgroundColor: flash, offset: 0.25 }, {}],
    { duration: 280, easing: 'ease-out' });
  if (!reducedMotion.matches) {
    $('count').animate([{ transform: 'scale(1.12)' }, { transform: 'none' }],
      { duration: 220, easing: 'ease-out' });
  }
}

function undo() {
  if (!session) return;
  session.reps -= 1;
  if (session.reps > 0) {
    save(store.saveSession(session));
  } else {
    // Back to nothing: treat the first tap as a mistake, not a session.
    save(store.deleteSession(session.id));
    session = null;
    keepAwake(false);
  }
  drawCounter();
  announce(session?.reps ?? 0);
}

async function finish(finished) {
  session = null;
  past.push(finished);
  keepAwake(false);
  drawCounter();
  $('summary-reps').textContent = finished.reps;
  $('summary-word').textContent = finished.reps < 2 ? 'pompe' : 'pompes';
  $('summary-time').textContent = `en ${L.formatDuration(L.durationMs(finished))}`;
  $('summary-dialog').showModal();
  await save(store.saveSession(finished));
}

function resume(stopped) {
  past = past.filter((s) => s.id !== stopped.id);
  session = L.resumeSession(stopped, Date.now());
  save(store.saveSession(session));
  keepAwake(true);
  drawCounter();
}

function askToResume() {
  if (!session || $('resume-dialog').open) return;
  const sameDay = L.dayStart(session.startedAt) === L.dayStart(Date.now());
  const day = sameDay ? 'aujourd’hui' : `le ${L.formatDate(session.startedAt)}`;
  $('resume-text').textContent =
    `Vous avez une séance en cours : ${L.pressUps(session.reps)}, commencée ${day} à ${L.formatTime(session.startedAt)}.`;
  $('resume-dialog').showModal();
}

// Count the moment a finger, nose or chin lands, not when it lifts.
const surface = $('surface');
surface.addEventListener('pointerdown', (e) => { if (e.button === 0) addRep(e.timeStamp); });
// Keyboards and VoiceOver send a click with no pointer behind it.
surface.addEventListener('click', (e) => { if (e.detail === 0) addRep(e.timeStamp); });
surface.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });

const counter = $('counter');
counter.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
for (const type of ['contextmenu', 'selectstart', 'gesturestart', 'dblclick']) {
  counter.addEventListener(type, (e) => e.preventDefault());
}
for (const type of ['touchend', 'click']) {
  document.addEventListener(type, () => {
    if (soundOn) unlockSound();
    unlockSpeech();
  }, { passive: true });
}

$('undo').addEventListener('click', undo);
$('finish').addEventListener('click', () => { if (session) finish(L.finishSession(session, Date.now())); });
$('sound').addEventListener('click', () => {
  soundOn = !soundOn;
  drawCounter();
  if (soundOn) beep();
  save(store.setSetting('sound', soundOn));
});

$('voice').hidden = !canSpeak;
$('voice').addEventListener('click', () => {
  voiceOn = !voiceOn;
  drawCounter();
  if (voiceOn) speak('Je compte à voix haute');
  else stopSpeaking();
  save(store.setSetting('voice', voiceOn));
});

$('resume').addEventListener('click', () => { $('resume-dialog').close(); resume(session); });
$('resume-finish').addEventListener('click', () => {
  $('resume-dialog').close();
  finish(L.closeInterrupted(session));
});
$('resume-dialog').addEventListener('cancel', (e) => e.preventDefault());

$('done').addEventListener('click', () => $('summary-dialog').close());
$('keep-going').addEventListener('click', () => {
  $('summary-dialog').close();
  resume(past[past.length - 1]);
});
$('summary-dialog').addEventListener('close', () => setTimeout(applyUpdate));

/* ---------- History ---------- */

function drawHistory() {
  const sums = L.totals(past, Date.now());
  $('total-today').textContent = sums.today;
  $('total-week').textContent = sums.week;
  $('total-best').textContent = sums.best;
  $('empty').hidden = past.length > 0;
  $('sessions').replaceChildren(...L.newestFirst(past).map(historyRow));
}

function historyRow(s) {
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };
  const row = el('li');
  const words = el('div');
  words.append(
    el('div', 'reps', L.pressUps(s.reps)),
    el('div', 'when', L.formatDate(s.startedAt)),
    el('div', 'how', `${L.formatTime(s.startedAt)}, ${L.formatDuration(L.durationMs(s))}, ${s.mode === 'camera' ? 'caméra' : 'tactile'}`),
  );
  const remove = el('button', '', 'Supprimer');
  remove.type = 'button';
  remove.setAttribute('aria-label', `Supprimer ${L.pressUps(s.reps)}, ${L.formatDate(s.startedAt)}`);
  remove.addEventListener('click', () => askToDelete(s));
  row.append(words, remove);
  return row;
}

let deleting = null;
function askToDelete(s) {
  deleting = s;
  $('delete-text').textContent =
    `${L.pressUps(s.reps)}, le ${L.formatDate(s.startedAt)} à ${L.formatTime(s.startedAt)}. Cette action est définitive.`;
  $('delete-dialog').showModal();
}
$('delete-no').addEventListener('click', () => $('delete-dialog').close());
$('delete-yes').addEventListener('click', async () => {
  $('delete-dialog').close();
  if (await save(store.deleteSession(deleting.id))) {
    past = past.filter((s) => s.id !== deleting.id);
    drawHistory();
  }
});

$('open-history').addEventListener('click', () => {
  $('backup-result').textContent = '';
  drawHistory();
  $('counter').hidden = true;
  $('history').hidden = false;
  $('history').querySelector('.scroll').scrollTop = 0;
  $('history-title').focus();
});
$('close-history').addEventListener('click', () => {
  $('history').hidden = true;
  $('counter').hidden = false;
  applyUpdate();
});

for (const radio of document.getElementsByName('gap')) {
  radio.addEventListener('change', () => {
    guard.setGap(Number(radio.value));
    save(store.setSetting('tapGap', Number(radio.value)));
  });
}

/* ---------- Backup ---------- */

$('export').addEventListener('click', async () => {
  const now = Date.now();
  if (!past.length) { $('backup-result').textContent = 'Aucune séance à sauvegarder pour l’instant.'; return; }
  const file = new File([L.makeBackup(past, now)], L.backupName(now), { type: 'application/json' });
  // The share sheet is the reliable way to save a file from a Home Screen app.
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return;
    }
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
});

$('import').addEventListener('click', () => $('import-file').click());
$('import-file').addEventListener('change', async () => {
  const input = $('import-file');
  const file = input.files[0];
  if (!file) return;
  let message;
  try {
    const { sessions, skipped } = L.readBackup(await file.text());
    const have = new Set(past.map((s) => s.id));
    const fresh = sessions.filter((s) => !have.has(s.id));
    if (!fresh.length || await save(store.saveSessions(fresh))) {
      past.push(...fresh);
      drawHistory();
      message = fresh.length ? `Séances ajoutées : ${fresh.length}.` : 'Rien à ajouter.';
      if (sessions.length > fresh.length) message += ` Déjà présentes : ${sessions.length - fresh.length}.`;
      if (skipped) message += ` Illisibles : ${skipped}.`;
    } else {
      message = 'La sauvegarde n’a pas pu être enregistrée sur ce téléphone. Rien n’a été modifié.';
    }
  } catch (err) {
    message = err.message;
  }
  input.value = '';
  $('backup-result').textContent = message;
});

/* ---------- App updates ---------- */

// A new version downloads in the background, then waits here until he is on
// the counter with nothing in progress. His history is never touched.
let registration = null;
let reloadWhenIdle = false;

const isIdle = () => !session && !$('counter').hidden && !document.querySelector('dialog[open]');

function applyUpdate() {
  if (!isIdle()) return;
  if (reloadWhenIdle) location.reload();
  else registration?.waiting?.postMessage('activate');
}

async function startUpdates() {
  if (!('serviceWorker' in navigator)) return;
  const hadWorker = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadWorker) return;
    reloadWhenIdle = true;
    applyUpdate();
  });
  try {
    registration = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
  } catch (err) { console.error(err); return; }
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed' && navigator.serviceWorker.controller) applyUpdate();
    });
  });
  applyUpdate();
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (session) {
    if (Date.now() - session.lastActiveAt > L.IDLE_LIMIT_MS) askToResume();
    else keepAwake(true);
  }
  if (!$('history').hidden) drawHistory();
  registration?.update().catch(() => {});
  applyUpdate();
});

/* ---------- Start ---------- */

async function start() {
  $('version').textContent = `Version ${self.APP_VERSION}`;
  let gap = L.DEFAULT_TAP_GAP_MS;
  try {
    const [saved, sound, voice, savedGap] = await Promise.all([
      store.allSessions(), store.getSetting('sound'), store.getSetting('voice'),
      store.getSetting('tapGap'),
    ]);
    soundOn = sound ?? true;
    voiceOn = canSpeak && (voice ?? false);
    gap = savedGap ?? gap;
    past = saved.filter((s) => s.status === 'done');
    const [latest, ...older] = L.newestFirst(saved.filter((s) => s.status === 'active'));
    session = latest ?? null;
    for (const s of older.map(L.closeInterrupted)) { past.push(s); save(store.saveSession(s)); }
  } catch (err) {
    await save(Promise.reject(err));
  }
  guard.setGap(gap);
  for (const radio of document.getElementsByName('gap')) radio.checked = Number(radio.value) === gap;
  $('surface').disabled = false;
  drawCounter();
  askToResume();
  navigator.storage?.persist?.().catch(() => {});
  startUpdates();
}

start();

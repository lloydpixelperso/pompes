// Sound and keep-awake. Both are extras: counting works without them.

/* ---------- Sound ---------- */

let ctx = null;
let waitingSince = -Infinity;

function play() {
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.value = 880;
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.6, t + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 0.14);
}

/** iPhones only allow sound after a touch, so call this from touch events. */
export function unlockSound() {
  try {
    if (!ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      // "ambient" plays alongside his music instead of stopping it.
      if (navigator.audioSession) navigator.audioSession.type = 'ambient';
      ctx = new Ctx();
      ctx.onstatechange = () => {
        if (ctx.state === 'running' && performance.now() - waitingSince < 500) play();
        waitingSince = -Infinity;
      };
    }
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
  } catch { ctx = null; }
}

export function beep() {
  unlockSound();
  if (!ctx) return;
  if (ctx.state === 'running') play();
  else waitingSince = performance.now();
}

/* ---------- Counting out loud ---------- */

export const canSpeak = 'speechSynthesis' in window;
let speechReady = false;
let unsaid = null;
let speaking = null;     // held so the browser doesn't discard it mid-word

function say(text) {
  // Drop an unfinished number, so the voice never falls behind the count.
  if (speechSynthesis.speaking || speechSynthesis.pending) speechSynthesis.cancel();
  speaking = new SpeechSynthesisUtterance(text);
  speaking.lang = 'fr-FR';
  speaking.rate = 1.1;
  speechSynthesis.speak(speaking);
}

export function speak(text) {
  if (!canSpeak) return;
  if (speechReady) say(text);
  else unsaid = text;
}

/** iPhones only allow the first words as a touch ends, so call this from there. */
export function unlockSpeech() {
  if (unsaid === null) return;
  speechReady = true;
  say(unsaid);
  unsaid = null;
}

export function stopSpeaking() {
  unsaid = null;
  if (canSpeak) speechSynthesis.cancel();
}

/* ---------- Keep the screen awake ---------- */

let lock = null;
let wanted = false;
let asking = false;

export async function keepAwake(on) {
  wanted = on;
  if (!on) {
    lock?.release().catch(() => {});
    lock = null;
    return;
  }
  if (lock || asking || !navigator.wakeLock || document.visibilityState !== 'visible') return;
  asking = true;
  try {
    const got = await navigator.wakeLock.request('screen');
    if (!wanted) { got.release().catch(() => {}); return; }
    lock = got;
    got.addEventListener('release', () => { if (lock === got) lock = null; });
  } catch { /* low power mode, or not supported: carry on without it */ }
  finally { asking = false; }
}

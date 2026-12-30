// Rest timer. Timestamp-based: stores the end time, never counts ticks.
// Pure maths at the top (Node-tested); audio/vibration helpers below touch browser APIs only when called.

export const QUICK_CHIPS = [30, 45, 60, 90, 120, 180];

export function startTimer(durationSec, exId = null, now = Date.now()) {
  return { startedAt: now, endAt: now + durationSec * 1000, durationSec, exId, alerted: false };
}

/** Seconds remaining (can be negative once elapsed). */
export function remaining(timer, now = Date.now()) {
  if (!timer) return 0;
  return (timer.endAt - now) / 1000;
}

export const isOver = (timer, now = Date.now()) => !!timer && remaining(timer, now) <= 0;

/** Add or remove seconds; never ends before now. */
export function adjust(timer, deltaSec, now = Date.now()) {
  const endAt = Math.max(now, timer.endAt + deltaSec * 1000);
  return { ...timer, endAt, durationSec: Math.max(0, timer.durationSec + deltaSec), alerted: endAt > now ? false : timer.alerted };
}

/** Change the full length of a running rest. Time already rested still counts. */
export function retime(timer, sec, now = Date.now()) {
  const endAt = Math.max(now, timer.startedAt + sec * 1000);
  return { ...timer, endAt, durationSec: sec, alerted: endAt > now ? false : timer.alerted };
}

// A hold (planks): {i, j, exId, sec, startAt}. A few seconds to get into position, then it counts down. From timestamps too.
export const READY_SEC = 5;
export const startHold = (i, j, exId, sec, now = Date.now()) => ({ i, j, exId, sec, startAt: now + READY_SEC * 1000 });
/** The longest a hold with no time to aim for runs: the first time, it counts up until it's stopped. */
const MOST_HOLD = 600;
/** {phase: 'ready'|'hold'|'done', left, held}: left counts down in whole seconds (up, when there's nothing to aim for: sec is null), held is what's been done so far. */
export function holdState(hold, now = Date.now()) {
  const t = (now - hold.startAt) / 1000;
  if (t < 0) return { phase: 'ready', left: Math.ceil(-t), held: 0 };
  if (!hold.sec) return t < MOST_HOLD ? { phase: 'hold', left: Math.floor(t), held: Math.floor(t) } : { phase: 'done', left: MOST_HOLD, held: MOST_HOLD };
  return t < hold.sec ? { phase: 'hold', left: Math.ceil(hold.sec - t), held: Math.floor(t) } : { phase: 'done', left: 0, held: hold.sec };
}

/** Time to turn over between the two sides of a side plank. */
export const SWITCH_SEC = 8;
/** The second side: as long as the first was held. Counted from when the first ended, or from now if it was stopped early. */
export function otherSide(hold, held, now = Date.now()) {
  const ended = !hold.sec || held < hold.sec ? now : hold.startAt + hold.sec * 1000;
  return { ...hold, side: 2, sec: held, aim: hold.sec, startAt: ended + SWITCH_SEC * 1000 };
}

export function display(sec) {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// ---------- Browser side ----------

let audioCtx = null;

/**
 * Switch sound on, or back on. Call it on every tap: iPhones only allow it as a finger lifts, and take it away again
 * when the app is left ('suspended', or 'interrupted'). Does nothing while sound is already on.
 */
export function unlockAudio() {
  try {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return;
    if (!audioCtx || audioCtx.state === 'closed') audioCtx = new AC();
    else if (audioCtx.state === 'running') return;
    audioCtx.resume()?.catch?.(() => {});
    const buf = audioCtx.createBuffer(1, 1, 22050);
    const src = audioCtx.createBufferSource();
    src.buffer = buf;
    src.connect(audioCtx.destination);
    src.start(0);
  } catch { /* ignore */ }
}

/** Three beeps, or one short one to say go. */
export function beep(short = false) {
  try {
    if (!audioCtx) return;
    if (audioCtx.state !== 'running') audioCtx.resume()?.catch?.(() => {});
    const t0 = audioCtx.currentTime + 0.02;
    for (let i = short ? 2 : 0; i < 3; i++) {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = i === 2 ? 1320 : 880;
      const t = t0 + (short ? 0 : i * 0.28);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.6, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(t);
      osc.stop(t + 0.25);
    }
  } catch { /* ignore */ }
}

export function vibrate() {
  try { navigator.vibrate?.([200, 100, 200]); } catch { /* not supported on iOS */ }
}

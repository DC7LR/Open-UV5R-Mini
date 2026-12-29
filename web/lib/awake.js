// The phone's own screen stays on while something needs it: a transfer (lib/working.js, lib/buttonbar.js), the remote
// control if asked for, an app's web page. Each holds it for itself; the browser may say no (battery saver).
//   const free = stayOn(); ... free();
const holds = new Set();
let lock = null, asking = false;

async function look() {
  if (asking) return;                                    // it looks again itself when that answer is there
  asking = true;
  try {
    if (!holds.size) { const l = lock; lock = null; await l?.release(); }
    else if (!document.hidden && (!lock || lock.released)) lock = await navigator.wakeLock?.request('screen') || null;
  } catch { lock = null; }                               // not now: the next hold, or coming back to the page, asks again
  asking = false;
  if (!holds.size && lock) look();
}
// the browser takes it back when the page is left
document.addEventListener('visibilitychange', () => { if (holds.size) look(); });

export const canStayOn = () => 'wakeLock' in navigator;
export function stayOn() {
  const me = {};
  holds.add(me);
  look();
  return () => { if (holds.delete(me)) look(); };
}

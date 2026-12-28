// The count of installs (web/lib/installs.js).   node tests/installs_host.mjs
import { countInstall } from '../web/lib/installs.js';
let bad = 0;
const is = (got, want, what) => { const ok = JSON.stringify(got) === JSON.stringify(want); bad += !ok; console.log(ok ? 'ok   ' : 'FAIL ', what, ok ? '' : JSON.stringify(got)); };
const m = new Map(), asked = [], o = { store: { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }, nav: {}, get: async (u, x) => { asked.push([u, x]); } };
is(await countInstall('flash', 'nrf', o), 'new-nrf.txt', 'the first flash here');
is(await countInstall('flash', 'nrf', o), 'again.txt', 'the same kind again');
is(await countInstall('flash', 'nrfb', o), 'new-nrfb.txt', 'a radio of the other kind');
is(await countInstall('update', 'nrf', o), 'update.txt', 'an update from the Apps page');
is(asked.every(([u, x]) => /\/installs\/[a-z-]+\.txt$/.test(u) && x.credentials === 'omit' && x.referrerPolicy === 'no-referrer'), true, 'nothing but the file\'s name is asked for');
const n = asked.length;
is([await countInstall('flash', 'nrf', { ...o, nav: { globalPrivacyControl: true } }), await countInstall('flash', 'nrf', { ...o, nav: { doNotTrack: '1' } }), asked.length], ['', '', n], 'a browser that asks not to be tracked: not counted');
is(await countInstall('flash', 'x/../y', o), '', 'no other names');
is(await countInstall('flash', 'nrf', { ...o, get: async () => { throw new Error('offline'); } }), '', 'offline: no error');
is(await countInstall('flash', 'nrf', { ...o, store: { getItem() { throw new Error('blocked'); } } }), '', 'storage blocked: no error');
console.log(bad ? bad + ' FAILED' : 'installs_host: all passed');
process.exit(bad ? 1 : 0);

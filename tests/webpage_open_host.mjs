// web/webapps.js run with a stand-in page and radio: an app's page opens, asks for the microphone and closes.
// (2026-12-31: a removed function stopped every page from opening, and nothing here noticed.)
import assert from 'node:assert/strict';

const els = {}, heard = {};
const el = id => els[id] ||= { id, hidden: id !== 'web-full', textContent: '', srcdoc: '', setAttribute() {},
  contentWindow: { postMessage: m => (heard.last = m) }, handlers: {}, addEventListener(t, f) { this.handlers[t] = f; } };
const store = {};
globalThis.document = { getElementById: el, fullscreenEnabled: false, fullscreenElement: null, documentElement: {}, addEventListener() {}, querySelectorAll: () => [] };
globalThis.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => (store[k] = String(v)) };
globalThis.addEventListener = (t, f) => (heard[t] = f);
store['uv5r-repos'] = JSON.stringify([{ repo: { owner: 'o', name: 'n', ref: '', path: '' }, sha: 'abc',
  apps: [{ name: 'P25 TALK', page: { dir: 'p25talk/', files: ['main.js'] } }] }]);
globalThis.fetch = async u => String(u).endsWith('index.json')
  ? { ok: true, json: async () => ({ apps: {} }) }
  : { ok: true, text: async () => 'radio.post("hello")' };

const w = await import('../web/webapps.js');
let screen = 'state screen MAIN freq 1';
await w.connected({ ble: false, onEvent() {}, cmd: async c => (c === 'state' ? [screen] : []), send: async () => {} }, () => false);
const up = () => !el('web-app').hidden;
const tick = () => new Promise(r => setTimeout(r, 1300));

// the Open button shows the page even when the radio's state does not name the app
assert.equal(await w.openOnRadio('P25 TALK'), true);
await tick();
assert.ok(up(), 'the page is up after Open');
assert.match(el('web-frame').srcdoc, /radio\.post/);
console.log('ok    Open shows the page, and it stays');

el('web-close').handlers.click();
await tick();
assert.ok(!up(), 'Close closes it');
await w.openOnRadio('P25 TALK');
assert.ok(up(), 'Open brings it back');
console.log('ok    Close, and Open again');

// once the radio has been seen with the app, leaving it there closes the page
screen = 'state screen APP app P25_TALK freq 1';
await tick();
screen = 'state screen MAIN freq 1';
await tick();
assert.ok(!up(), 'left on the radio');
screen = 'state screen APP app P25_TALK freq 1';
await tick();
assert.ok(up(), 'found by itself');
console.log('ok    the page follows the radio');

// the microphone question is asked on the page
heard.message({ source: el('web-frame').contentWindow, data: { radio: 'mic', on: true, id: 1 } });
await new Promise(r => setTimeout(r, 50));
assert.equal(el('web-ask').hidden, false);
el('web-no').handlers.click();
await new Promise(r => setTimeout(r, 50));
assert.equal(el('web-ask').hidden, true);
assert.equal(heard.last.error, 'no microphone');
console.log('ok    the microphone is asked for on the page');
// radio.listen(on): the site's Listen button, pressed for the page
const b = el('b-listen'); b.textContent = 'Listen'; b.disabled = false; let presses = 0;
b.click = () => { presses++; b.textContent = b.textContent === 'Listen' ? 'Stop' : 'Listen'; };
const listen = async on => { heard.message({ source: el('web-frame').contentWindow, data: { radio: 'listen', on, id: 2 } }); await new Promise(r => setTimeout(r, 30)); return heard.last.lines?.[0]; };
assert.equal(await listen(undefined), '0');
assert.equal(await listen(true), '1');
assert.equal(await listen(true), '1');
assert.equal(await listen(false), '0');
assert.equal(presses, 2);
console.log('ok    a page can turn Listen on and off');
w.disconnected();
process.exit(0);

// Web pages of apps: shown under the link bar while their app is open on the radio (docs/WEB-APPS.md).
import { stayOn } from './lib/awake.js';
import { keepKey, keepable, openApp, radioName, sendable } from './lib/webapp.js';
import { t } from './lib/i18n.js';
import { appPage } from './lib/apppage.js';
import { repoPage as pageIn } from './lib/repos.js';
import { APPS } from './lib/appinfo.js';

const $ = id => document.getElementById(id);
let link = null, list = {}, shown = '', closed = '', timer = null, busy = () => false, asking = false, seen = 0, free = null;
const ready = fetch('webapps/index.json', { cache: 'no-cache' }).then(r => (r.ok ? r.json() : {})).then(j => { list = j.apps || {}; }).catch(() => {});

const stored = (key, none) => { try { return JSON.parse(localStorage.getItem(key)) || none; } catch { return none; } };
const repoPage = radio => pageIn(stored('uv5r-repos', []), radio, name => stored('uv5r-source', {})[name] || '', APPS.filter(a => !a.moved).map(a => a.name));
// the apps repository's pages (built with the site), else the page an added repository's app brings
let theirs = null;                                   // repoPage() of the one shown or looked at last
const named = open => {
  const ours = Object.keys(list).find(n => radioName(n) === open);
  if (ours) { theirs = null; return ours; }
  theirs = open ? repoPage(open) : null;
  return theirs?.name || '';
};
export const hasPage = name => !!list[name] || !!repoPage(radioName(name))?.files;

const rawUrl = (p, file) => `https://raw.githubusercontent.com/${p.owner}/${p.repo}/${p.sha}/${(p.dir + 'web/' + file).split('/').map(encodeURIComponent).join('/')}`;
async function fetched(url) {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(r.status);
  return r;
}
// Someone else's page is code from their repository: it is asked about once for each repository and app
// The questions are drawn on the page: the offline apps do not all show the browser's own pop-ups
let answer = null;
function ask(text, yes) {
  answer?.(false);
  $('web-ask-text').textContent = text;
  $('web-yes').textContent = yes;
  $('web-ask').hidden = false;
  return new Promise(res => {
    answer = ok => { answer = null; $('web-ask').hidden = true; res(ok); };
  });
}
$('web-yes').addEventListener('click', () => answer?.(true));
$('web-no').addEventListener('click', () => answer?.(false));

async function allowed(p) {
  const key = `webapp-ok:${p.from}:${p.name}`;
  try { if (localStorage.getItem(key)) return true; } catch { /* a private window */ }
  if (!await ask(t`${p.name} from ${p.from} has its own page, not checked by us. It can send lines to its app, and can ask for the microphone. Show it?`, t('Show'))) return false;
  try { localStorage.setItem(key, '1'); } catch { /* */ }
  return true;
}


const sleep = () => { free?.(); free = null; };   // the phone's screen may go off again

let page = null;                                     // the added repository's page that is up
let mic = null, streaming = 0, posted = Promise.resolve();

function micOff() {
  if (!mic) return;
  mic.then(m => { m.stream.getTracks().forEach(x => x.stop()); m.ctx.close(); }).catch(() => {});
  mic = null;
}
// The microphone is the site's, never the frame's: the person is asked here, and it stops with the page
async function micOn(name) {
  if (mic) return mic;
  if (!await ask(t`Let the page of ${name} hear your microphone?`, t('Allow')) || shown !== name) throw new Error('no');
  if (mic) return mic;
  mic = (async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
    const ctx = new AudioContext();             // the browser's own rate; the worklet brings it to 8000
    await ctx.audioWorklet.addModule('lib/mic-worklet.js');
    const node = new AudioWorkletNode(ctx, 'mic');
    ctx.createMediaStreamSource(stream).connect(node);
    node.connect(ctx.destination);                   // silent; it keeps the node running
    node.port.onmessage = e => {
      if (shown !== name) return;
      const samples = Int16Array.from(e.data, v => Math.max(-32768, Math.min(32767, Math.round(v * 32767))));
      $('web-frame').contentWindow?.postMessage({ radio: 'sound', samples }, '*');
    };
    await ctx.resume();
    return { stream, ctx };
  })();
  mic.catch(() => { mic = null; });
  return mic;
}

function hide() {
  shown = '';
  page = null;
  micOff();
  answer?.(false);
  sleep();
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  $('web-app').hidden = true;
  $('web-frame').srcdoc = '';
}

async function show(name) {
  shown = name;
  page = list[name] ? null : theirs;
  micOff();
  answer?.(false);
  sleep();                               // the page before it asked, not this one
  try {
    let html;
    if (page) {
      const p = page;
      $('web-title').textContent = name;
      $('web-title').setAttribute('translate', 'no');
      $('web-frame').srcdoc = '';
      $('web-frame').hidden = true;                  // an empty frame is white
      $('web-app').hidden = false;                   // for the question
      const ok = await allowed(p);
      if (shown !== name) return;
      if (!ok) { closed = name; return hide(); }
      const text = async f => (p.files.includes(f) ? (await fetched(rawUrl(p, f))).text() : '');
      html = appPage({ html: await text('index.html'), css: await text('style.css'), js: await text('main.js') });
    } else html = await (await fetched('webapps/' + list[name].file)).text();
    if (shown !== name) return;
    $('web-title').textContent = list[name]?.title || name;
    $('web-title').setAttribute('translate', 'no');
    $('web-frame').hidden = false;
    $('web-frame').srcdoc = html;
    $('web-app').hidden = false;
  } catch { if (shown === name) hide(); }
}

// what is open on the radio now: its page comes and goes with it
async function look() {
  if (!link || asking || busy() || performance.now() - streaming < 1500) return;   // not into a stream of lines
  const l = link;
  asking = true;
  try {
    const open = openApp(await l.cmd('state'));
    if (l !== link) return;
    const name = named(open);
    seen = name ? performance.now() : 0;
    if (name !== closed) closed = '';
    if (name && name !== shown && name !== closed) show(name);
    else if (!name && shown) hide();
  } catch { /* no reply: the next look */ }
  finally { asking = false; }
}

// the apps page's Open button. -> false: the radio did not open it
export async function openOnRadio(name) {
  if (!link) return false;
  closed = '';
  try { await link.cmd('open ' + name, 8000); } catch { return false; }
  await look();
  return true;
}

addEventListener('message', async e => {
  const f = $('web-frame'), m = e.data;
  if (e.source !== f.contentWindow || !shown) return;
  if (m?.radio === 'save') {
    if (keepable(m.text)) try { localStorage.setItem(keepKey(shown), m.text); } catch { /* full, or a private window */ }
    return;
  }
  if (m?.radio === 'load') {
    let text = '';
    try { text = localStorage.getItem(keepKey(shown)) || ''; } catch { /* a private window */ }
    return f.contentWindow.postMessage({ radio: 'reply', id: m.id, lines: [text] }, '*');
  }
  if (m?.radio === 'awake') {              // only while this page is up: hide()
    if (m.on === true) free ||= stayOn();
    else sleep();
    return;
  }
  const reply = o => f.contentWindow?.postMessage({ radio: 'reply', id: m.id, ...o }, '*');
  if (m?.radio === 'mic') {
    if (!m.on) { micOff(); return reply({ lines: [] }); }
    try { await micOn(shown); reply({ lines: [] }); } catch { reply({ error: t('no microphone') }); }
    return;
  }
  if (m?.radio === 'asset') {                        // a file of the app's own web folder, nothing else
    const file = String(m.name), mine = page ? page.files : list[shown]?.assets || [];
    if (!mine.includes(file)) return reply({ error: t('no such file') });
    try { reply({ data: await (await fetched(page ? rawUrl(page, file) : `webapps/${list[shown].file.replace(/\.html$/, '')}/${file}`)).arrayBuffer() }); }
    catch (err) { reply({ error: err.message }); }
    return;
  }
  if (!link || (m?.radio !== 'send' && m?.radio !== 'post')) return;
  if (busy()) return reply({ error: t('the radio is busy') });
  if (!sendable(m.text)) return reply({ error: t('one line of up to 180 plain characters') });
  const l = link, name = shown;
  if (m.radio === 'post') {                          // in order, without waiting for the radio's answer
    streaming = performance.now();
    posted = posted.then(() => l.send('app ' + m.text)).then(() => reply({ lines: [] }), err => reply({ error: err.message }));
    return;
  }
  try {
    if (performance.now() - seen > 600) {      // is it still this app? asked at most twice a second
      if (named(openApp(await l.cmd('state'))) !== name) return reply({ error: t('the app is not open on the radio') });
      seen = performance.now();
    }
    reply({ lines: await l.cmd('app ' + m.text) });
  } catch (err) { reply({ error: err.message }); }
});

export async function connected(l, isBusy) {
  link = l; busy = isBusy; closed = '';
  const before = l.onEvent;
  l.onEvent = line => {                    // "#msg text" from the app (MON_Event)
    before(line);
    if (shown && line.startsWith('msg ')) $('web-frame').contentWindow?.postMessage({ radio: 'msg', text: line.slice(4) }, '*');
  };
  await ready;
  clearInterval(timer);
  timer = setInterval(look, l.ble ? 2000 : 1000);
}

export function disconnected() {
  clearInterval(timer);
  link = null;
  hide();
}

// the whole screen, without the browser's bars (not on every phone)
$('web-full').hidden = !document.fullscreenEnabled;
$('web-full').addEventListener('click', () => (document.fullscreenElement ? document.exitFullscreen() : $('web-app').requestFullscreen()).catch(() => {}));

$('web-close').addEventListener('click', () => { closed = shown; hide(); });

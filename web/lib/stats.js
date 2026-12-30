// The statistics page: the totals GitHub counts (lib/installs.js, and the remote app's release files), and the daily
// history the apps repository keeps on its branch "stats" (.github/scripts/app-issues.mjs).
import './visit.js';
import { counts } from './counts.js';
import { appSlug } from './installs.js';
import { COUNTS, countOf, issuesUrl } from './issues.js';

const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const HISTORY = 'https://raw.githubusercontent.com/MegaTheLEGEND/UV-5R-Mini-Apps/stats/history.json';

// rows [[label, number]] as bars, the longest full
function bars(id, rows) {
  rows = rows.filter(r => r[1] > 0);
  if (!rows.length) return;
  const max = Math.max(...rows.map(r => r[1]));
  $('s-' + id).replaceChildren(...rows.map(([name, n]) => {
    const row = el('div', 'stat'), bar = el('i');
    bar.style.width = `${Math.max(1, n / max * 100)}%`;
    const track = el('span', 'track');
    track.append(bar);
    row.append(el('span', null, name), track, el('b', null, n.toLocaleString()));
    return row;
  }));
  $('b-' + id).hidden = false;
}

function totals(list) {
  $('s-totals').replaceChildren(...list.filter(t => t[1] > 0).map(([name, n]) => {
    const d = el('div');
    d.append(el('dt', null, name), el('dd', null, n.toLocaleString()));
    return d;
  }));
}

// each app: installs, people it works for, open issues (the thumbs of the apps page). Only apps with something to show
function apps({ byApp, up, down }, j) {
  const names = new Map(Object.keys({ ...byApp, ...up, ...down }).map(s => [s, s.replace(/-/g, ' ').toUpperCase()]));
  for (const n of [...Object.values(j?.names || {}), ...Object.keys(j?.apps || {})]) names.set(appSlug(n), n);
  const rows = [...names].map(([slug, name]) => {
    const n = countOf(j?.apps || {}, name);
    return { name, installs: byApp[slug] || 0, up: n.works + (up[slug] || 0), down: down[slug] || 0, open: n.open };
  }).filter(r => r.installs || r.up || r.down || r.open)
    .sort((a, b) => b.installs - a.installs || b.up - a.up || a.down - b.down || a.name.localeCompare(b.name));
  if (!rows.length) return;
  $('s-apps').replaceChildren(...rows.map(r => {
    const tr = el('tr'), link = el('a', null, r.name), name = el('td');
    link.href = issuesUrl(r.name); link.target = '_blank'; link.rel = 'noopener';
    name.append(link);
    tr.append(name, ...[r.installs, r.up, r.down, r.open].map(n => el('td', n ? null : 'none', n.toLocaleString())));
    return tr;
  }));
  $('b-apps').hidden = false;
}

const issues = fetch(COUNTS).then(r => r.ok ? r.json() : null).catch(() => null);
counts().then(c => {
  issues.then(j => apps(c, j));
  totals([['total radios flashed', c.flashed], ['total radio updates', c.updated], ['total apps installed', c.apps], ['total app downloads', c.downloads]]);
  bars('radios', Object.entries(c.radios).sort((a, b) => b[1] - a[1]));
  bars('from', Object.entries(c.from).sort((a, b) => b[1] - a[1]));
  bars('use', Object.entries(c.use).sort((a, b) => b[1] - a[1]));
  bars('remote', Object.entries(c.platforms).sort((a, b) => b[1] - a[1]));
  $('s-msg').hidden = !c.failed;
  if (c.failed) $('s-msg').textContent = 'GitHub did not give all the numbers. Try again in an hour.';
});

fetch(HISTORY).then(r => r.ok ? r.json() : null).then(h => {
  if (!h) return;
  // the totals at the end of each day -> how many that day
  const days = Object.keys(h).sort(), rows = days.map((d, i) => [d, h[d].flashed + h[d].updated + h[d].apps - (i ? h[days[i - 1]].flashed + h[days[i - 1]].updated + h[days[i - 1]].apps : 0)]);
  if (rows.length > 1) bars('history', rows.slice(1).slice(-30));
}).catch(() => {});

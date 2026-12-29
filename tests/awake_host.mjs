// The phone's screen stays on for a transfer and for an app's web page that asks (web/lib/awake.js), with a made-up browser.
//   node tests/awake_host.mjs
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let bad = 0, on = 0, asked = 0, refuse = false, last = null, back = null;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };
const rest = () => new Promise(r => setTimeout(r, 5));
globalThis.document = { hidden: false, addEventListener: (n, f) => { if (n === 'visibilitychange') back = f; } };
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { wakeLock: { request: async () => {
  asked++;
  await null;
  if (refuse) throw new Error('battery saver');
  on++;
  return last = { released: false, async release() { if (!this.released) { this.released = true; on--; } } };
} } } });
const { stayOn, canStayOn } = await import('../web/lib/awake.js');

check(canStayOn(), 'this browser can');
const a = stayOn(), b = stayOn();
await rest();
check(on === 1 && asked === 1, 'two that need it, one lock');
a(); a();
await rest();
check(on === 1, 'one is done: still on');
await last.release();                       // the person looked at another app: the browser takes it back
document.hidden = true; back(); await rest();
check(on === 0 && asked === 1, 'not asked for while the page is out of sight');
document.hidden = false; back(); await rest();
check(on === 1, 'back on the page: on again');
b(); await rest();
check(on === 0, 'all done: the screen may go off');
stayOn()(); await rest();
check(on === 0, 'over before the browser answered: not left on');
refuse = true;
const c = stayOn(); await rest();
check(on === 0, 'the browser says no: nothing breaks');
refuse = false; back(); await rest();
check(on === 1, 'and it is asked again when the page comes back');
c(); await rest();
check(on === 0, 'off');

// what an app's page can call
const apps = mkdtempSync(join(tmpdir(), 'awake-')), site = mkdtempSync(join(tmpdir(), 'site-'));
mkdirSync(join(apps, 'x', 'web'), { recursive: true });
writeFileSync(join(apps, 'x', 'manifest.json'), '{"name":"X"}');
writeFileSync(join(apps, 'x', 'web', 'main.ts'), 'radio.awake(true); radio.awake(false);');
execFileSync(process.execPath, ['web/tools/mkwebapps.mjs', apps, site], { stdio: ['ignore', 'pipe', 'pipe'] });
const js = [...readFileSync(join(site, 'webapps', 'x.html'), 'utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).join('\n'), said = [];
new Function('parent', 'addEventListener', js)({ postMessage: m => said.push(m) }, () => {});
check(JSON.stringify(said) === '[{"radio":"awake","on":true},{"radio":"awake","on":false}]', 'radio.awake in an app\'s page');
console.log(bad ? bad + ' FAILED' : 'awake_host: all passed');
process.exit(bad ? 1 : 0);

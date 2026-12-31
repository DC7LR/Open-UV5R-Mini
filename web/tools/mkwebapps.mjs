// The web pages of apps (docs/WEB-APPS.md): for each app of the apps repository with a web/ folder, one self-contained
// page, SITE/webapps/<folder>.html, and SITE/webapps/index.json {apps: {"NAME": {file, title}}}. Run by mksite.py.
//   node web/tools/mkwebapps.mjs APPS SITE
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { appPage } from '../lib/apppage.js';

const [apps, site] = process.argv.slice(2);
const read = p => (existsSync(p) ? readFileSync(p, 'utf8') : '');
const out = {};
mkdirSync(`${site}/webapps`, { recursive: true });
for (const d of readdirSync(apps, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name).sort()) {
  const ts = `${apps}/${d}/web/main.ts`;
  if (!existsSync(ts) || !existsSync(`${apps}/${d}/manifest.json`)) continue;
  try {                                    // one app's mistake leaves only its page out
    const man = JSON.parse(readFileSync(`${apps}/${d}/manifest.json`, 'utf8'));
    const js = stripTypeScriptTypes(readFileSync(ts, 'utf8'));
    new Function(js);                      // a syntax error shows here, not on a phone
    writeFileSync(`${site}/webapps/${d}.html`, appPage({ html: read(`${apps}/${d}/web/index.html`), css: read(`${apps}/${d}/web/style.css`), js }));
    // the other files of web/ (a .wasm, data): the page asks for one with radio.asset(name)
    const assets = readdirSync(`${apps}/${d}/web`).filter(f => !['main.ts', 'index.html', 'style.css'].includes(f) && /^[\w.-]+$/.test(f));
    if (assets.length) mkdirSync(`${site}/webapps/${d}`, { recursive: true });
    for (const f of assets) copyFileSync(`${apps}/${d}/web/${f}`, `${site}/webapps/${d}/${f}`);
    out[man.name] = { file: `${d}.html`, title: man.title || man.name, assets };
  } catch (e) {
    console.log(`webapps: ${d} left out: ${e.message.split('\n')[0]}`);
  }
}
writeFileSync(`${site}/webapps/index.json`, JSON.stringify({ apps: out }));
console.log(`webapps: ${Object.keys(out).length}`);

// How many radios get this firmware. GitHub counts the downloads of every file of a release, so a finished flash downloads one of
// four tiny files of the release "installs" of the apps repository, and its download count is the number. No service of ours.
// The file's name says the kind of radio, nothing else; GitHub sees a download, as it does for the page itself. This browser remembers that it
// has counted a kind of radio, so flashing the same one again counts as "again". Its .github/scripts/app-issues.mjs puts the
// numbers in the file the Apps page reads (issues.json, "installs").
const FILES = 'https://github.com/MegaTheLEGEND/UV-5R-Mini-Apps/releases/download/installs/';
const KEY = 'uv5r-counted';

// what: 'flash' (cable, our firmware) or 'update' (the system, from the Apps page); kind: 'nrf' or 'nrfb'. -> the file, or ''
export async function countInstall(what, kind, { get = (u, o) => fetch(u, o), store = globalThis.localStorage, nav = globalThis.navigator } = {}) {
  try {
    if (nav?.doNotTrack === '1' || nav?.globalPrivacyControl || !/^nrfb?$/.test(kind)) return '';
    const seen = (store.getItem(KEY) || '').split(' ').filter(Boolean);
    const file = what === 'update' ? 'update.txt' : seen.includes(kind) ? 'again.txt' : `new-${kind}.txt`;
    if (what !== 'update' && !seen.includes(kind)) store.setItem(KEY, [...seen, kind].join(' '));
    await get(FILES + file, { mode: 'no-cors', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
    return file;
  } catch { return ''; }                 // never in the way of a flash
}

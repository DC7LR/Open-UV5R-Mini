// An app's web page as one document (docs/WEB-APPS.md): made at the site build for the apps repository's apps
// (tools/mkwebapps.mjs), and in the browser for an added repository's (webapps.js). It runs in a frame that has no
// network and nothing of the site: the radio object below is all it can reach.
export const CSP = "default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; form-action 'none'";
const STYLE = `:root{color-scheme:light dark}body{margin:12px;font:16px system-ui,sans-serif}button,input{font:inherit;padding:6px 10px}`;
// radio.awake(on): the phone's screen stays on while the page is up
// radio.save(text), radio.load(): a text of the page's own, kept by the site in this browser
// radio.send(text) -> the app's answer lines; radio.onMessage(fn) for what the app says on its own
// radio.post(text): a line without waiting for its answer, for a stream of them
// radio.mic(fn) -> the microphone, asked of the person by the site; fn(Int16Array at 8000 a second); radio.mic(null) stops
// radio.asset(name) -> a file of the app's web folder, as an ArrayBuffer
// radio.listen(on) -> turns the site's Listen on or off (no argument: only asks) -> whether it is on
const BRIDGE = `const radio=(()=>{const waiting=new Map();let next=0,heard=()=>{},sound=null;
addEventListener('message',e=>{if(e.source!==parent)return;const m=e.data;
if(m.radio==='msg')heard(m.text);else if(m.radio==='sound'){if(sound)sound(m.samples)}else if(m.radio==='reply'){const w=waiting.get(m.id);if(!w)return;waiting.delete(m.id);
m.error?w[1](new Error(m.error)):w[0](m.data!==undefined?m.data:m.lines)}});
const ask=(o)=>new Promise((res,rej)=>{const id=++next;waiting.set(id,[res,rej]);parent.postMessage({...o,id},'*')});
return{send:text=>ask({radio:'send',text}),post:text=>ask({radio:'post',text}),
mic:fn=>{sound=fn;return ask({radio:'mic',on:!!fn})},asset:name=>ask({radio:'asset',name:String(name)}),listen:on=>ask({radio:'listen',on}).then(l=>l[0]==='1'),
onMessage:fn=>{heard=fn},awake:on=>parent.postMessage({radio:'awake',on:!!on},'*'),save:text=>parent.postMessage({radio:'save',text:String(text)},'*'),
load:()=>ask({radio:'load'}).then(l=>l[0]||'')}})();`;

const safe = s => s.replace(/<\/(script|style)/gi, '<\\/$1');
export const appPage = ({ html = '', css = '', js }) => `<!doctype html><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>${STYLE}\n${safe(css)}</style>
${html}
<script>${BRIDGE}</script>
<script>(()=>{${safe(js)}
})();</script>
`;

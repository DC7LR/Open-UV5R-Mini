// The lights feature at run time in the built image (emu/boot_chain.py --serve --pins): a throw-away app drives the
// flashlight, backlight and LEDs through SYS_FEATURE_LIGHT, and FKEY holds both LEDs while # is down. The emulator's
// --pins events are the state of the real driver writes: GPIO port B bits 6 (lamp), 7 (backlight) and 9 (green), and
// P33 PR_OUT bit 0 (red), which IO_LedTx reads, sets and writes back.
//   node tests/lights_emu.mjs
//
// The auto-exit case is the core's backlight timer: the app keeps the light on after the stock 5 s setting has run out
// (so s_light_on is false), then closes itself. LIGHT_Reset must put the backlight back off, not force it on.
//
// Last DARK MODE (MENU -> SYSTEM), with a signal (the emulator's RX 1 / RX 0): asked for on the radio first; nothing lit,
// for apps neither; the keys and the flashlight locked once the light's time has run out; MENU held peeks, in an app and
// in the menu too, and the peek stays on while keys are used; asleep, the MENU press that wakes it peeks; kept over
// power-off; MENU held at power-on pauses it, and a safe start lights the screen.
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { LineLink } from '../web/lib/remote.js';
import { readConf, readSection, readOptions, putSetting } from '../web/lib/settings.js';
import { buildCode, extImage } from './userbuild.mjs';
import { PYTHON, ISA } from './python.mjs';

let bad = 0;
const check = (ok, what) => { bad += !ok; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };

const TEST_APP = String.raw`
#include <stddef.h>
#include "app/userapp.h"

#define APP_VERSION "1.0"

static const LightFeature_t *s_light;
static bool s_lamp, s_back, s_led, s_auto;
static uint32_t s_auto_until;

static void enter(void)
{
	const LightFeature_t *l = (const LightFeature_t *)SYS_Feature(SYS_FEATURE_LIGHT, LIGHT_FEATURE_REV);
	const uint16_t need = (uint16_t)(offsetof(LightFeature_t, led) + sizeof(l->led));

	s_light = l && l->size >= need ? l : 0;
	s_lamp = s_led = s_auto = false;
	s_back = true;                         /* the core lights it when the app opens */
	s_auto_until = 0;
}

static void leave(void)
{
	if (s_light) {
		s_light->flashlight(false);
		s_light->led(false, false);
	}
}

static AppsResult_t key(KEY_Code_t k)
{
	if (k == KEY_ACT_EXIT)
		return APPS_EXIT;
	if (!s_light)
		return APPS_STAY;
	if (k == KEY_1) {
		s_lamp = !s_lamp;
		s_light->flashlight(s_lamp);
	} else if (k == KEY_2) {
		s_back = !s_back;
		s_light->backlight(s_back);
	} else if (k == KEY_3) {
		s_led = !s_led;
		s_light->led(s_led, s_led);
	} else if (k == KEY_0) {              /* keep the light on while the core's own 5 s timer runs out */
		s_auto = true;
		s_auto_until = gAppsUptimeMs + 6500u;
		s_light->backlight(true);
	}
	return APPS_STAY;
}

static AppsResult_t tick(bool full)
{
	if (full)
		Clear("LIGHTS", "1 2 3 / 0 AUTO");
	if (s_led && s_light)                  /* the core's status tick can write green back */
		s_light->led(true, true);
	if (s_auto && s_light) {
		s_light->backlight(true);
		if ((int32_t)(s_auto_until - gAppsUptimeMs) <= 0)
			return APPS_EXIT;
	}
	return APPS_STAY;
}

USER_APP("LIGHTS", enter, key, tick, leave, "TEST THE LIGHTS");
`;

class Emu extends LineLink {
	constructor(ext, extra = []) {
		super();
		this.pb = 0;
		this.pr = 0;
		this.pbSeen = this.prSeen = false;
		this.reads = {};
		this.onEvent = e => {
			if (e.startsWith('read ')) {
				const [, n, h] = e.split(' ');
				this.reads[n] = h;
			} else if (e.startsWith('pb ')) {
				this.pb = parseInt(e.slice(3), 16);
				this.pbSeen = true;
			} else if (e.startsWith('pr ')) {
				this.pr = parseInt(e.slice(3), 16);
				this.prSeen = true;
			}
		};
		this.p = spawn(PYTHON, ['emu/boot_chain.py', '--isa', ISA, '--serve', '--pins', '--ext', ext, ...extra],
			{ stdio: ['pipe', 'pipe', 'inherit'] });
		createInterface({ input: this.p.stdout }).on('line', l => {
			if (l === '.') return;
			if (l.startsWith('EXT WRITE OUTSIDE')) check(false, l);
			else this.gotText(l + '\n');
		});
	}
	async write(b) { this.p.stdin.write(new TextDecoder().decode(b).replace(/\r\n/, '\n') + '\n\n'); }
	cmd(c) { return super.cmd(c, 300000); }
	async state() { return (await this.cmd('state'))[0]; }
	async up() { return Number(/up_ms (\d+)/.exec(await this.state())[1]); }
	async idle(n) { for (let i = 0; i < n; i++) await this.cmd('ping'); }
	async wait(ms) { const t = await this.up(); while (await this.up() - t < ms) await this.idle(10); }
	async key(k, ms = 70) { await this.cmd(`key ${k} ${ms}`); await this.wait(ms + 200); }
	async home() { for (let i = 0; i < 5 && !(await this.state()).includes('screen MAIN'); i++) await this.key('EXIT'); }
	async rows() {
		const s = (await readConf(this)).sections.find(x => x.name === 'BUTTON MAP');
		return s ? readSection(this, s.id) : [];
	}
	async set(n, what) {
		const conf = await readConf(this);
		let r;
		for (const s of conf.sections) {
			r = (await readSection(this, s.id)).find(x => x.name === n);
			if (r) break;
		}
		const o = await readOptions(this, r);
		const i = o.indexOf(what);
		if (i < 0) throw new Error(`${n} is not one of ${o.join(', ')}`);
		const got = await putSetting(this, r.id, i);
		check(got.value === what, `${n}: ${got.value}`);
	}
	async value(n) {
		for (const s of (await readConf(this)).sections) {
			const x = (await readSection(this, s.id)).find(y => y.name === n);
			if (x) return x.value;
		}
	}
	// a variable of the system image (READ name n, emu/boot_chain.py), as hex
	async read(n, len = 1) { delete this.reads[n]; this.p.stdin.write(`READ ${n} ${len}\n`); await this.idle(3); return this.reads[n]; }
	async rx(on) { this.p.stdin.write(`RX ${on}\n`); await this.wait(700); }
	async save(f) { await this.wait(8000); this.p.stdin.write(`EXT ${f}\n`); await this.idle(5); }
	end() { this.p.stdin.write('QUIT\n'); this.p.kill(); }
}

const fkey = readFileSync('web/examples/fkey.c', 'utf8').replace(/\r/g, '');
const lights = await buildCode(TEST_APP);
const fkeyApp = await buildCode(fkey);
check(lights && lights.name === 'LIGHTS', `the lights test app builds: ${lights ? lights.size + ' bytes' : 'no'}`);
check(fkeyApp && fkeyApp.name === 'FKEY', `FKEY builds: ${fkeyApp ? fkeyApp.size + ' bytes' : 'no'}`);
const ext = extImage([lights, fkeyApp], 'build/tmp/lights_ext.bin');
let r = new Emu(ext);
await r.cmd('ping');
await r.home();
await r.wait(1000);

const bits = { lamp: 1 << 6, back: 1 << 7, green: 1 << 9 };
const red = () => (r.pr & 1) !== 0;
const green = () => (r.pb & bits.green) !== 0;
const back = () => (r.pb & bits.back) !== 0;
const lamp = () => (r.pb & bits.lamp) !== 0;

check(r.pbSeen && back(), `the main screen has the backlight on (PB7, port B ${r.pb.toString(16)})`);
check(!lamp() && !green() && !red(), 'nothing else is lit at the start');

await r.set('= PRESS', 'LIGHTS');
await r.key('EQ');
let s = await r.state();
check(s.includes('screen APP app LIGHTS'), `the test app opens: ${s}`);
check(back() && !lamp() && !green() && !red(), 'on opening: backlight on, lamp and LEDs off');

await r.key('1');
check(lamp(), 'key 1 turns the flashlight on (PB6)');
await r.key('1');
check(!lamp(), 'and off again');

await r.key('2');
check(!back(), 'key 2 turns the backlight off (PB7)');
await r.key('2');
check(back(), 'and on again');

await r.key('3');
check(green() && red(), 'key 3 turns the green (PB9) and red (PR0) LEDs on');
await r.key('3');
check(!green() && !red(), 'and both off');

await r.key('1');
await r.key('3');
await r.key('2');
await r.key('EXIT');
await r.wait(300);
s = await r.state();
check(s.includes('screen MAIN'), `EXIT leaves the app: ${s}`);
check(back() && !lamp() && !green() && !red(), 'teardown: lamp and LEDs off, backlight back on with the core');

// The auto-exit case: the app keeps the light on after the stock timer's 5 s has expired, then closes itself.
await r.set('BACKLIGHT', '5S');
await r.set('= PRESS', 'LIGHTS');
await r.key('EQ');
await r.key('0');
await r.wait(7000);
s = await r.state();
check(s.includes('screen MAIN'), `the app closes itself after the timer: ${s}`);
check(!back(), `teardown after the core's timer ran out leaves the backlight off (port B ${r.pb.toString(16)})`);
await r.key('UP');
check(back(), 'the next key lights it again through the core');

await r.set('= PRESS', 'FKEY');
await r.key('EQ');
s = await r.state();
check(s.includes('screen APP app FKEY'), `FKEY opens: ${s}`);
check(!green() && !red(), 'FKEY starts with both LEDs off');
await r.cmd('key # 900');
await r.wait(350);
check(green() && red(), 'holding F lights both LEDs');
await r.wait(800);
check(!green() && !red(), 'letting F go turns both off');

await r.cmd('key # 900');
await r.wait(350);
check(green() && red(), 'holding F again lights both');
await r.key('EXIT');
await r.wait(300);
s = await r.state();
check(s.includes('screen MAIN'), `EXIT leaves FKEY: ${s}`);
check(!green() && !red(), 'leaving FKEY turns both LEDs off');
check(back(), 'and the backlight is the core\'s again');

// DARK MODE, asked for on the radio: MENU, SYSTEM, its sixth row; open, DOWN asks; EXIT says no, MENU yes
const dark = async () => (await r.read('s_dark_mode')) === '01';
const locked = async () => (await r.read('s_dark_locked')) === '01' || (await r.read('gStock', 28)).slice(-2) === '01';   // DARK MODE's lock, or raw[0x1B]
const freq = async () => /freq (\S+)/.exec(await r.state())[1];
await r.set('WATCH MODE', 'SINGLE VFO');   // the state's freq is then always side A's, not the side dual watch listens to
await r.rx(1);
check(green(), 'a signal lights the green LED');
await r.rx(0);
await r.home();
await r.key('LAMP');
check(lamp(), 'the flashlight on before DARK MODE');
await r.key('MENU');
await r.key('UP');
await r.key('UP');
await r.key('MENU');                     // SYSTEM
for (let i = 0; i < 5; i++) await r.key('DOWN');
await r.key('MENU');                     // DARK MODE's row opens
await r.key('DOWN');
check((await r.read('s_menu_dark')) === '01' && !(await dark()) && back(), 'DARK MODE: it asks first, nothing dark yet');
await r.key('EXIT');
check((await r.read('s_menu_dark')) === '00' && !(await dark()) && back(), 'EXIT: no');
await r.key('DOWN');
await r.key('MENU');
check((await dark()) && !back(), 'asked again, MENU: yes, and the screen goes dark at once');
check(!lamp(), 'and the flashlight goes out');
await r.home();
await r.rx(1);
check(!green() && !back(), 'DARK MODE: a signal lights neither the LED nor the screen');
await r.rx(0);
await r.set('= PRESS', 'LIGHTS');
if (await locked()) { await r.cmd('key * 1300'); await r.wait(1600); }
await r.key('EQ');
s = await r.state();
check(s.includes('screen APP app LIGHTS') && !back(), `DARK MODE: the app opens dark: ${s}`);
await r.key('3');
check(!green() && !red(), 'DARK MODE: the app cannot light the LEDs');
await r.key('1');
check(!lamp(), 'DARK MODE: the app cannot light the flashlight');
await r.key('1');
await r.key('2');
await r.key('2');
check(!back(), 'DARK MODE: the app cannot light the screen');
await r.cmd('key MENU 900');            // MENU held in an app: PEEK, the app keeps the screen
await r.wait(1200);
s = await r.state();
check((await r.read('s_preview')) === '01' && s.includes('screen APP app LIGHTS'), `PEEK in an app: MENU held shows the screen: ${s}`);
await r.wait(6000);
await r.key('3');
await r.key('EXIT');
await r.wait(300);

// the keys lock once the light's time has run out (BACKLIGHT 5S), the flashlight with them; MENU held peeks
await r.home();
await r.wait(7000);
const f0 = await freq();
await r.key('UP');
check((await locked()) && (await freq()) === f0, `DARK MODE: locked once the light has gone out, UP changes nothing (${f0})`);
await r.key('LAMP');
check(!lamp(), 'DARK MODE: the flashlight is locked too');
await r.cmd('key LAMP 900');            // held: the help page, locked too
await r.wait(1200);
check(!(await r.state()).includes('screen HELP') && !lamp(), 'DARK MODE: and the flashlight key held (help)');
await r.cmd('key MENU 900');            // MENU held: PEEK
await r.wait(1200);
check((await r.read('s_preview')) === '01' && (await r.state()).includes('screen MAIN'), 'PEEK, MENU held with the keys locked: the screen at 10 %, nothing else');
await r.wait(6000);
check((await r.read('s_preview')) === '00', 'PEEK: dark again after its 5 s');
await r.cmd('key MENU 900');            // PEEK again, unlocked during it
await r.wait(1200);
const tp = await r.up();
await r.cmd('key * 1300');               // * held: unlocked
for (let i = 0; i < 10 && (await locked()); i++) await r.wait(300);
await r.key('UP', 150);                  // a press the panel's quicker loop (held, dark) cannot miss
const f1 = await freq();
check(!(await locked()) && f1 !== f0, `unlocked with * held: UP tunes (${f0} -> ${f1})`);
await r.key('LAMP', 150);
check(!lamp(), 'unlocked: the flashlight key still lights nothing');
// the peek stays on while keys are used: into the menu and two rows down, 3 s apart
await r.key('MENU', 150);
await r.wait(3000);
await r.key('DOWN', 150);
await r.wait(3000);
await r.key('DOWN', 150);
s = await r.state();
check((await r.read('s_preview')) === '01' && s.includes('screen MENU'),
	`PEEK stays on while keys are used: in the menu ${Math.round((await r.up() - tp) / 1000)} s after it began: ${s}`);
await r.wait(5600);                      // the menu's own time-out is 10 s
const sel = await r.read('s_menu_sel');
check((await r.read('s_preview')) === '00' && (await r.state()).includes('screen MENU'), 'and goes out 5 s after the last key, the menu still open');
await r.cmd('key MENU 900');            // MENU held in the menu: PEEK, nothing opened
await r.wait(1200);
check((await r.read('s_preview')) === '01' && (await r.read('s_menu_sel')) === sel && (await r.read('s_menu_edit')) === '00',
	'PEEK in the menu: MENU held shows it, the row neither moves nor opens');
await r.home();
await r.wait(7000);
{
	const l = await locked();
	await r.key('UP', 150);
	const f2 = await freq();
	check(l && f2 === f1, `and the keys lock again once the light has gone out (locked ${l}, ${f1} -> ${f2})`);
}

// asleep (SLEEP 1 MIN): the MENU press that wakes the radio peeks at once
await r.set('SLEEP', '1 MIN');
await r.wait(68000);
check((await r.read('s_asleep')) === '01', 'DARK MODE, SLEEP 1 MIN: asleep after a minute');
await r.key('MENU', 150);
check((await r.read('s_asleep')) === '00' && (await r.read('s_preview')) === '01', 'asleep: the MENU press that wakes it peeks at once');
await r.wait(6000);

// an update the PC offers: its question (MENU accepts) is shown in DARK MODE, for as long as it waits; dark again after
await r.cmd('up ask 1 0 TEST');
await r.wait(7000);
s = await r.state();
check((await r.read('s_preview')) === '01' && s.includes('UPDATE'), `an update's question is shown, 7 s on: ${s}`);
await r.cmd('up bye');
await r.wait(6500);
check((await r.read('s_preview')) === '00' && !back(), 'the PC gives up: dark again');
await r.home();

// kept over power-off; MENU held at power-on pauses it; a safe start lights the screen
const DARK = 'build/tmp/lights_dark_ext.bin';
await r.save(DARK);
r.end();
r = new Emu(DARK);
await r.cmd('ping');
await r.wait(1000);
check((await r.value('DARK MODE')) === 'ON' && !back() && !green(), 'kept over power-off: DARK MODE ON, dark from the start');
check(!(await locked()), 'its lock is not kept: the keys work until the light\'s time has run out');
await r.rx(1);
check(!back() && !green(), 'after the restart: a signal lights nothing');
await r.rx(0);
r.end();
r = new Emu(DARK, ['--menu']);
await r.cmd('ping');
await r.wait(1000);
s = await r.state();
check(back() && s.includes('screen MAIN') && !s.includes('rssi -160'), `MENU held at power-on: lit, the main screen, not safe mode: ${s}`);
check((await r.read('s_dark_pause')) === '01' && (await r.value('DARK MODE')) === 'ON', 'MENU held at power-on: DARK MODE paused, still ON for the next start');
await r.rx(1);
check(green(), 'paused: a signal lights the green LED');
await r.rx(0);
r.end();
r = new Emu(DARK, ['--exit']);
await r.cmd('ping');
await r.wait(1000);
check(back(), 'a safe start (EXIT held at power-on) lights the screen in DARK MODE');

r.end();
console.log(bad ? `FAIL: ${bad}` : 'lights_emu: all passed');
process.exit(bad ? 1 : 0);

#!/usr/bin/env python3
"""The wire's volume (wirevol.h in the digital voice apps of UV-5R-Mini-Apps): keys 7 and 8 set REG_48 while the app listens, 1 to 9,
5 as it always was; kept when the app is left; the app and its mode start with it; the radio's own level comes back.
python tests/wirevol_host.py"""
import ctypes, os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
APPS = os.environ.get('UV5R_APPS') or os.path.join(os.path.dirname(ROOT), 'UV-5R-Mini-Apps')
OUT = os.path.join(ROOT, 'build', 'host_wirevol')
os.makedirs(OUT, exist_ok=True)
if os.name == 'nt' and os.path.isdir('C:/msys64/mingw64/bin'):
    os.add_dll_directory('C:/msys64/mingw64/bin')
V = open(os.path.join(HERE, 'voice_app_host.py'), encoding='utf8').read()
STUB = V[V.index("STUB = r'''") + 11:]
STUB = STUB[:STUB.index("'''")]
EXTRA = '''
EXPORT void sim_forget(void) { s_wv = s_wv_kept = 5; }                 /* as after a restart: the app's memory new, its kept bytes there */
EXPORT int sim_kept0(void) { return kept[0]; }
EXPORT void sim_keep(uint32_t n, uint32_t v) { kept_n = n; kept[0] = (uint8_t)v; }
EXPORT uint32_t sim_now(void) { return T; }
'''
LEVELS = [0xB230, 0xB290, 0xB2F0, 0xB350, 0xB3B0, 0xB3B3, 0xB3B7, 0xB3BB, 0xB3BF]
VOICE_APPS = {'p25': 'VOICE', 'dmr': 'AVOICE', 'nxdn': 'AVOICE', 'ysf': '', 'dstar': '', 'dpmr': '', 'm17': ''}
SKIP = ('voice.c', 'avoice.c', 'dvoice.c', 'codec2.c')
bad = 0


def check(ok, what):
    global bad
    bad += not ok
    print(('ok    ' if ok else 'FAIL  ') + what, flush=True)


first = None
for app, v in VOICE_APPS.items():
    d = os.path.join(APPS, app)
    if not os.path.isdir(d):
        print('skip  %s: not in the apps checkout' % app)
        continue
    h = open(os.path.join(d, 'wirevol.h'), 'rb').read().replace(b'\r\n', b'\n')
    first = first or h
    check(h == first, '%s: wirevol.h is the same as in the others' % app)
    s = STUB if v else STUB.replace('int %(v)s_Frame', 'void %(v)s_Frame').replace('pass(voice_ms); return 0; }', 'pass(voice_ms); }')
    c, dll = os.path.join(OUT, app + '_stub.c'), os.path.join(OUT, app + ('.dll' if os.name == 'nt' else '.so'))
    open(c, 'w', encoding='utf8').write(s % {'app': app + '.c', 'v': v or 'VOICE', 'n': 8} + EXTRA)
    srcs = [os.path.join(d, f) for f in sorted(os.listdir(d)) if f.endswith('.c') and f != app + '.c' and f not in SKIP and not f.startswith('mbe_')]
    subprocess.run(['gcc', '-std=gnu11', '-O2', '-w', '-shared', '-fPIC', '-I', d, '-I', os.path.join(ROOT, 'src'), '-o', dll, c] + srcs,
                   check=True, env=dict(os.environ, PATH=os.environ['PATH'] + os.pathsep + r'C:\msys64\mingw64\bin'))
    L = ctypes.CDLL(dll)
    var = lambda n: ctypes.c_uint32.in_dll(L, n)
    reg = lambda: L.sim_reg(0x48)
    dn, up, menu = L.sim_key7(), L.sim_key8(), L.sim_menu()

    L.sim_new(4, 9, 0)
    L.sim_setreg(0x48, 0xB3FF)
    L.sim_open(45000000, menu)
    L.sim_run(50)
    check(reg() == 0xB3B0, '%s: starts at 5, 0x%X as before' % (app, reg()))
    got = []
    for _ in range(6):
        L.sim_press(up); got.append(reg())
    for _ in range(10):
        L.sim_press(dn); got.append(reg())
    want = LEVELS[5:] + [LEVELS[8]] * 2 + LEVELS[7::-1] + [LEVELS[0]] * 2
    check(got == want, '%s: 8 up to 9 and 7 down to 1, at once, no further' % app)
    check(var('kept_saves').value == 0, '%s: nothing written while it listens' % app)
    L.sim_press(up)
    L.sim_end()
    check(reg() == 0xB3FF and var('kept_saves').value == 1 and L.sim_kept0() == 2, '%s: left: the radio has its own level back, 2 is kept' % app)
    L.sim_forget()
    L.sim_open(45000000, menu)
    L.sim_run(100)
    check(reg() == LEVELS[1], '%s: opened again after a restart: 2' % app)
    L.sim_end()
    check(var('kept_saves').value == 1, '%s: unchanged: not written again' % app)
    L.sim_forget()
    L.sim_setreg(0x48, 0xB3FF)
    L.sim_mode(45000000)
    a = reg()
    L.sim_setreg(0x48, 0xB3FF)                           # the radio sets its own again (a channel, a menu)
    L.sim_run(L.sim_now() + 600)
    check(a == LEVELS[1] and reg() == LEVELS[1], '%s: as a mode: 2 too, and again after the radio wrote its own' % app)
    L.sim_end()
    for what, n, val in (('0 kept', 1, 0), ('200 kept', 1, 200), ('nothing kept', 0, 0)):
        L.sim_forget()
        L.sim_keep(n, val)
        L.sim_open(45000000, menu)
        L.sim_run(L.sim_now() + 50)
        check(reg() == LEVELS[4], '%s: %s: 5' % (app, what))
        L.sim_end()
    var('kept_none').value = 1                           # a system without the storage
    L.sim_open(45000000, menu)
    L.sim_press(up)
    L.sim_end()
    check(var('kept_saves').value == 1, '%s: a system without storage: it works, nothing kept' % app)
print('wirevol_host: %s' % ('%d failed' % bad if bad else 'all passed'))
sys.exit(bad > 0)

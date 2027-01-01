#!/usr/bin/env python3
"""The real start_side, side_save and save_now's VFO part (src/app/app.c) on the PC: channels and settings come over the
cable while both sides show a channel. The VFOs keep their own transmit frequency, not the channel's."""
from pathlib import Path
import os
import re
import subprocess
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'build/vfo-reload-host'
OUT.mkdir(parents=True, exist_ok=True)
app = (ROOT / 'src/app/app.c').read_text(encoding='utf-8')


def function(name):
    m = re.search(r'^static [^\n]+\b' + name + r'\([^\n]*\)\n\{', app, re.M)
    assert m, name
    return app[m.start():app.index('\n}', m.end()) + 2]


def between(text, a, b):
    i = text.index(a)
    return text[i:text.index(b, i)]


reload = between(function('start_from_stock'), '\ts_side[0].vfo = s_side[1].vfo = gVfo;', '\ts_active = gStock.raw')
save = between(function('save_now'), '\tfor (int i = 0; i < 2; i++) {\n\t\tconst Vfo_t *v', '\tint rs =')
(OUT / 'vfo_reload.inc').write_text('\n'.join([
    function('side_save'), function('start_side'),
    'static void reload(void)\n{\n' + reload + '}', 'static void save(void)\n{\n' + save + '}']), encoding='utf-8')
exe = OUT / ('vfo_reload.exe' if os.name == 'nt' else 'vfo_reload')
subprocess.run([os.environ.get('CC', 'gcc'), '-std=c11', '-O1', '-Wall', '-Wextra', '-Werror', '-I', str(ROOT / 'src'),
                '-I', str(OUT), str(ROOT / 'tests/vfo_reload_host.c'), '-o', str(exe)], check=True)
subprocess.run([str(exe)], check=True)

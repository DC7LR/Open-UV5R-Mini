#!/usr/bin/env python3
"""The site's languages (web/lib/i18n.js). Fails when a translation lost or changed a {0} or <0> mark, or a file is
not readable. Phrases with no translation show in English, so they are listed but do not fail.
After adding English text to the site: python web/tools/i18n.py
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'web', 'tools'))
import i18n  # noqa: E402

keys = i18n.phrases()
bad = 0
for code in i18n.LANGS:
    missing, broken, old = i18n.problems(code, keys)
    print('%s %s: %d of %d translated' % ('FAIL' if broken else 'ok  ', code, len(keys) - len(missing), len(keys)))
    for k in broken:
        print('       marks differ: %r' % k)
    bad += len(broken)
print('ALL OK' if not bad else 'FAILED')
sys.exit(1 if bad else 0)

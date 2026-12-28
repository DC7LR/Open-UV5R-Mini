"""The wire check that every receiver app opens with (src/app/rxinput.c), against a made-up sampler and radio chip: python tests/rxinput_host.py"""
import os, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'build', 'host')
os.makedirs(OUT, exist_ok=True)
exe = os.path.join(OUT, 'rxinput_host.exe' if os.name == 'nt' else 'rxinput_host')
r = subprocess.run(['gcc', '-std=gnu11', '-O1', '-Wall', '-Wextra', '-DAPP_FM_ENABLE=1', '-I', os.path.join(ROOT, 'src'),
                    os.path.join(ROOT, 'tests', 'rxinput_host.c'), os.path.join(ROOT, 'src', 'app', 'rxinput.c'), '-o', exe, '-lm'])
sys.exit(r.returncode or subprocess.run([exe]).returncode)

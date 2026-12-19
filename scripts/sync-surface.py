"""Stage a separately built JSXGraph checkout for scene blocks only."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import subprocess

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--check', action='store_true', help='compare instead of writing')
parser.add_argument('--core', type=Path, default=root.parent / 'jsxgraph')
args = parser.parse_args()
core = args.core.resolve()
pin = json.loads((root / 'surface-runtime.json').read_text())
if subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=core, text=True).strip() != pin['commit']:
    raise SystemExit('Build JSXGraph from the exact revision in surface-runtime.json')
subprocess.run(['git', 'diff', '--exit-code', 'HEAD', '--', 'extensions/surface', 'src',
                'package.json', 'package-lock.json', 'config', 'Makefile'], cwd=core, check=True)
dest = root / '_extensions/jsxgraph/resources/linked'
if not args.check:
    dest.mkdir(exist_ok=True)
files = [core / 'extensions/surface' / name for name in
         'boards.js time.js math.js map.js surface.js explorer.js explorer.css presets.js'.split()]
for name, digest in pin['sha256'].items():
    file = core / 'distrib' / name
    if not file.exists() or sha256(file.read_bytes()).hexdigest() != digest:
        raise SystemExit(f'Expected verified make core output for {name}. See docs/surface.md')
    files.append(file)
for source in files:
    target = dest / source.name
    if not args.check:
        target.write_bytes(source.read_bytes())
    if target.read_bytes() != source.read_bytes():
        raise SystemExit('Out of sync: ' + source.name)
print('Verified linked scene sources and runtime at ' + pin['commit'])

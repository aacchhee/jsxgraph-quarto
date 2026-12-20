"""Stage a separately built JSXGraph checkout for scene blocks only.

Copies explorer.css and scenes.json from ../jsxgraph/extensions/surface and
every file named in surface-runtime.json "sha256" from ../jsxgraph/distrib
(jsxgraphcore.js, jsxgraph.css and the jsxgraph-surface.js/jsxgraph-time.js
bundles built by `make core surface`).

Default: strict. The checkout must be at the pinned commit with no local
changes, and every distrib file must match its pinned sha256.
--check: the same checks, then compare the staged copies instead of writing.
--dev: skip the commit, clean-tree and hash checks and copy the current files
(local development only; never for a release).
"""
import argparse
from hashlib import sha256
import json
from pathlib import Path
import subprocess

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
mode = parser.add_mutually_exclusive_group()
mode.add_argument('--check', action='store_true', help='compare instead of writing')
mode.add_argument('--dev', action='store_true', help='skip the pin, clean and hash checks')
parser.add_argument('--core', type=Path, default=root.parent / 'jsxgraph')
args = parser.parse_args()
core = args.core.resolve()
pin = json.loads((root / 'surface-runtime.json').read_text())
if not args.dev:
    if subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=core, text=True).strip() != pin['commit']:
        raise SystemExit('Build JSXGraph from the exact revision in surface-runtime.json')
    subprocess.run(['git', 'diff', '--exit-code', 'HEAD', '--', 'extensions/surface', 'src',
                    'package.json', 'package-lock.json', 'config', 'Makefile'], cwd=core, check=True)
dest = root / '_extensions/jsxgraph/resources/linked'
if not args.check:
    dest.mkdir(exist_ok=True)
files = [core / 'extensions/surface' / name for name in ('explorer.css', 'scenes.json')]
for name, digest in pin['sha256'].items():
    file = core / 'distrib' / name
    if not file.exists():
        raise SystemExit(f'Missing {file}. Run make core surface. See docs/surface.md')
    if not args.dev and sha256(file.read_bytes()).hexdigest() != digest:
        raise SystemExit(f'Expected verified make core surface output for {name}. See docs/surface.md')
    files.append(file)
for source in files:
    target = dest / source.name
    if not args.check:
        target.write_bytes(source.read_bytes())
    if target.read_bytes() != source.read_bytes():
        raise SystemExit('Out of sync: ' + source.name)
staged = {source.name for source in files}
for stale in sorted(dest.iterdir()) if dest.exists() else []:
    if stale.name not in staged:
        if args.check:
            raise SystemExit('Unexpected staged file: ' + stale.name)
        stale.unlink()
if args.dev:
    print('Copied the current linked scene sources and runtime (development, unverified)')
else:
    print('Verified linked scene sources and runtime at ' + pin['commit'])

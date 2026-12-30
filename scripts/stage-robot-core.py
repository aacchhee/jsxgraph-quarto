#!/usr/bin/env python3
"""Stage the tested post-release JSXGraph build for robot boards alone."""
import argparse
from hashlib import sha256
from pathlib import Path
import shutil
import subprocess

COMMIT = "b9e4ea3ccdea20f3b2433ccbd8258f7e603e7c5b"
HASH = "551247ae1c02929fda9a795e0cea22551a36e0651d221b9b9608f1bbdc399cfe"
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("core", type=Path, help="JSXGraph checkout after make core")
parser.add_argument("extension", type=Path, help="target _extensions/jsxgraph")
args = parser.parse_args()
revision = subprocess.check_output(["git", "-C", args.core, "rev-parse", "HEAD"], text=True).strip()
src = args.core / "distrib/jsxgraphcore.js"
if revision != COMMIT or sha256(src.read_bytes()).hexdigest() != HASH:
    raise SystemExit("Expected the reviewed build at " + COMMIT + " with SHA-256 " + HASH)
if not (args.extension / "robot-field.js").is_file():
    raise SystemExit("Install the robot-field filter in the target extension first")
dest = args.extension / "resources/robot"
dest.mkdir(parents=True, exist_ok=True)
for source in (src, args.core / "LICENSE.MIT"):
    shutil.copyfile(source, dest / source.name)
(dest / "SOURCE.txt").write_text("https://github.com/jsxgraph/jsxgraph/commit/" + COMMIT +
                                  "\njsxgraphcore.js SHA-256 " + HASH + "\n", encoding="utf-8")

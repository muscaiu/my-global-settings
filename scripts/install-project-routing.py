"""Install scoped personal T3 instructions without overwriting existing settings."""
from pathlib import Path
import sys
import os

if len(sys.argv) != 2 or sys.argv[1] not in ("mac", "omarchy"):
    raise SystemExit("Pass mac or omarchy")
machine = sys.argv[1]
src = Path(__file__).resolve().parents[1] / "hq" / ("personal-" + machine + ".md")
if not src.is_file():
    raise SystemExit("Missing routing instructions")
for path in [".codex/AGENTS.md", ".claude/CLAUDE.md", ".pi/agent/AGENTS.md", ".gemini/GEMINI.md"]:
    dst = Path.home() / path
    if dst.resolve() == src:
        continue
    if os.path.lexists(dst):
        raise SystemExit(f"Existing instructions at {dst}. Merge manually to preserve them.")
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.symlink_to(src)
    print(f"Linked {dst}")

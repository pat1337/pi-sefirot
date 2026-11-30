#!/bin/sh
# Copy the working files from a loose install in the Pi agent directory into this checkout,
# ready to commit. Run it from anywhere; it only reads from the agent directory.
set -eu
repo=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
agent=${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}

for name in sefirot-header.ts slash-show.ts model-heart.ts thinking-show.ts maintenance-bay.ts; do
	if [ -f "$agent/extensions/$name" ]; then cp "$agent/extensions/$name" "$repo/extensions/"; fi
done
if [ -d "$agent/extensions/shows" ]; then
	rm -rf "$repo/extensions/shows"
	cp -r "$agent/extensions/shows" "$repo/extensions/shows"
fi
for name in sefirot.json hell.json; do
	if [ -f "$agent/themes/$name" ]; then cp "$agent/themes/$name" "$repo/themes/"; fi
done
if [ -d "$agent/skills/pi-animations" ]; then
	rm -rf "$repo/skills/pi-animations"
	cp -r "$agent/skills/pi-animations" "$repo/skills/"
fi
git -C "$repo" status --short

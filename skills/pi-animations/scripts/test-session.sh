#!/bin/sh
# Start Pi in a detached tmux session with a throwaway copy of the config, so that testing
# the animation extensions never touches the real settings.
#
#   test-session.sh [cols] [rows] [--auth]
#
# --auth also copies the login and model list (needed when a model must be selected).
# The session is called pi-anim; the config copy is printed and removed by the next run.
set -eu

cols=153
rows=36
auth=no
n=0
for arg in "$@"; do
	case "$arg" in
		--auth) auth=yes ;;
		*) n=$((n + 1)); if [ "$n" = 1 ]; then cols=$arg; else rows=$arg; fi ;;
	esac
done

real=${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}
copy=${TMPDIR:-/tmp}/pi-anim-test-agent
# The extensions and themes under test: this package if the script is inside one, else the
# loose files in the agent directory.
src=$(CDPATH= cd -- "$(dirname -- "$0")/../../.." && pwd)
[ -f "$src/extensions/sefirot-header.ts" ] || src=$real

tmux kill-session -t pi-anim 2>/dev/null || true
rm -rf "$copy"
mkdir -p "$copy/extensions" "$copy/themes"
for name in sefirot-header.ts slash-show.ts model-heart.ts thinking-show.ts maintenance-bay.ts; do
	if [ -f "$src/extensions/$name" ]; then cp "$src/extensions/$name" "$copy/extensions/"; fi
done
if [ -d "$src/extensions/shows" ]; then cp -r "$src/extensions/shows" "$copy/extensions/"; fi
cp "$src"/themes/*.json "$copy/themes/" 2>/dev/null || true
cp "$real/settings.json" "$copy/" 2>/dev/null || true
if [ -f "$real/sefirot-header.json" ]; then cp "$real/sefirot-header.json" "$copy/"; fi
if [ "$auth" = yes ]; then
	cp "$real/auth.json" "$real/models-store.json" "$copy/" 2>/dev/null || true
	chmod 600 "$copy/auth.json" 2>/dev/null || true
fi

tmux new-session -d -s pi-anim -x "$cols" -y "$rows" \
	"cd \"$HOME\" && COLORTERM=truecolor PI_CODING_AGENT_DIR=\"$copy\" pi --no-session; sleep 600"

echo "session: pi-anim (${cols}x${rows})   extensions from: $src   config copy: $copy"
echo "wait about 8 seconds for Pi to start, then: tmux capture-pane -t pi-anim -p"
echo "edit the copies under $copy/extensions to try a change; restart with this script"

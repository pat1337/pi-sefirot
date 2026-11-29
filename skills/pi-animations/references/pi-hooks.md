# How the extensions hook into Pi, and how to test them

Written against **Pi 1.7.0**. Pi's code is under
`~/.pi/agent/install/releases/<version>/node_modules/@earendil-works/`
(`pi-coding-agent/dist`, `pi-tui/dist`, and `pi-coding-agent/docs`).

## Supported API used

- `ctx.ui.setHeader(factory)`: the header component. It may define `handleMouse`.
- `ctx.ui.setWidget(key, factory, { placement })`: rows above or below the editor.
- `ctx.ui.setTheme(nameOrTheme)`: a name is saved to settings; a Theme object is not.
- `ctx.ui.getEditorText()`, `ctx.getContextUsage()`, `pi.getThinkingLevel()`.
- Events: `session_start`, `before_agent_start`, `agent_start`, `agent_end`,
  `message_update` (`thinking_start`, `thinking_delta`, `text_delta`),
  `tool_execution_start`, `user_bash`, `session_shutdown`.

## Internals wrapped (no supported API exists for these)

Each wrap sets an instance property that shadows the class method; `delete obj.method`
restores Pi's own. Both extensions undo their wraps on `session_shutdown`.

| Wrapped | By | Why |
|---|---|---|
| `render` of each container in `tui.children.slice(1)` (pending, status, widgets, editor, widgets, footer) | sefirot-header | paint behind the dock |
| `tui.compositeScrollToEndIndicator(screen, layout, width)` | sefirot-header | read the scroll state, paint transcript rows, see lines scroll off; clear the `scrollToEndIndicator` option for the start-page frame |
| the editor's `render` | slash-show | draw a picture beside the command list |

Also read, not wrapped: `tui.children[0]` is the transcript document;
`layout.primaryScrollView` has `scrollTop`, `contentHeight`, `currentViewportHeight`,
`isFollowingEnd`, `scrollTo`, `scrollToEnd`; an editor is recognised by `getText` /
`isShowingAutocomplete`, and its list by `autocompleteList`.

If a Pi update changes any of this, the code is written to skip drawing rather than throw.
Symptom: a painting or picture silently stops appearing.

The `tui` handed to `setHeader` is a `Proxy` whose target is an empty object: reads and
assignments are forwarded to the live renderer, but `delete` and `Object.hasOwn` act on the
empty target. So a wrapped method is undone by assigning over it and restored by assigning
the saved method back; `delete tui.x` or `Object.hasOwn(tui, "x")` never sees the renderer.

## Rendering facts

- Fullscreen mode (the default) draws only the visible rows, so anything may animate.
- Regular mode writes into the terminal's scrollback. Changing a line that has scrolled
  away forces a full redraw, so the header animates only while everything fits on screen.
- A rendered line must not be wider than the terminal. Use `visibleWidth` /
  `truncateToWidth` from `@earendil-works/pi-tui` rather than counting characters.
- The editor pads its lines with trailing spaces. Strip escape codes and `trimEnd()` before
  measuring real text.
- A scroll view that reaches its end starts following it again. Changing the height of
  something docked at the bottom can therefore snap a small scroll back to the end.

## Testing

`scripts/test-session.sh [cols] [rows] [--auth]` starts Pi in tmux session `pi-anim` with a
throwaway copy of the config (`PI_CODING_AGENT_DIR`). It takes the extensions and themes
from the package it is in, or from `~/.pi/agent` when installed loose there, and needs tmux
and a POSIX shell (Linux, macOS or WSL). `--auth` also copies the login, which
is needed for anything that depends on a model being selected (thinking levels).

```sh
tmux send-keys -t pi-anim '/sefirot' Enter       # flip to the figures face
tmux send-keys -t pi-anim '!seq 1 60' Enter      # transcript output without a model
tmux send-keys -t pi-anim '/'                    # open the slash list
tmux send-keys -t pi-anim Down                   # move the highlight
tmux capture-pane -t pi-anim -p                  # text
tmux capture-pane -t pi-anim -p -e -N            # with colours and trailing spaces
```

Mouse events are SGR sequences sent with `send-keys -l`:

```sh
m() { tmux send-keys -t pi-anim -l "$(printf '\033[<%s;%s;%s%s' "$1" "$2" "$3" "$4")"; }
m 0 45 10 M; m 0 45 10 m          # click at column 45, row 10
m 0 20 10 M; m 32 35 10 M; m 0 35 10 m   # drag from column 20 to 35
m 64 40 10 M                      # wheel up (65 is wheel down)
```

Simulating a reply: edit the **test copy** of the extension (in the throwaway config) to
register a temporary command that calls `scene?.work(true)`,
`scene?.demon("read", "read", "hook")`, `scene?.answer(true)` after a few seconds, then
`scene?.work(false)`. To see the bats at a given context fill, make the `usage` callback
passed to `createScene` return a fixed `{ tokens, fill }`.

Painted rows can be counted with
`tmux capture-pane -t pi-anim -p -e | rg -c '48;2;'` (background colour codes).

What simulation cannot show: timing against a real model's stream, a real mouse, and how
the colours look in the user's terminal. Say so in the report.

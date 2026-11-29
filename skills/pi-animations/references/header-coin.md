# Header coin, panel and themes

File: `extensions/sefirot-header.ts`. Installed with `ctx.ui.setHeader`.

## The coin

A 60x24-cell picture (`W`, `H`) that replaces the Pi logo. `angle` 0 shows the tree, pi the
figures; in between it is drawn narrower (`TURN_DETAIL` widths), like a coin seen edge-on.

- **Tree face** (`treeGrid`): ten sefirot in `SEFIROT`, 22 `PATHS` drawn in braille dots.
  Colours are Cordovero's (`COLOR`); several sefirot have a pair (name in the first colour,
  meaning in the second) and Chokhmah's Hebrew name is a rainbow. Paths blend between the
  colours of the two sefirot they join. The tree also carries the conversation (below).

## The tree's life (`TreeLife`)

The tree face is not a still picture: it is the state of the chat. Every moving thing is caused
by something, and an idle session is completely still.

| What | Drawn as | Driven by |
|---|---|---|
| Tide | paths below a waterline carry `MOONLIGHT` → `LAMPLIGHT`, fading over ~10 dots; the sefirot below it are mixed into that light, Malkuth first | `life.fill`, sampled from `ctx.getContextUsage()` at most every `FILL_SAMPLE_MS` (2 s) |
| Thought | a bright 5-dot spark with a fading tail running a route | `control.mind("think" | "answer")` from `before_agent_start`, `agent_start`, `thinking_delta`, `text_delta`; a new one every `THOUGHT_EVERY` |
| Tool | one spark from the tool's sefirah down to Malkuth (`TOOL_ROUTES`, keyed by the same `Strike` the demons use), then a ring at Malkuth that fades over `SEAL_S` | `control.act(tool)` from `tool_execution_start` |
| Turn | Malkuth keeps `min(0.55, turns * 0.045)` brightness | `control.settle()` from `agent_end`, then one slow `SETTLE_INK` spark down the middle pillar |

Routes: thinking runs the two side pillars into Tiferet (`[1,3,5]`, `[2,4,5]`), the answer runs
the middle pillar (`[0,5,8,9]`). All of them are existing `PATHS` edges. `life.tick` is part of
the `treeGrid` cache key, so a changed tree is redrawn once per frame; `cache` is cleared at 240
entries. The pulse timer (`lifeTimer`, `TREE_FRAME_MS` = 90 ms) only runs while something moves
and stops itself when the tree is idle; it never draws while the header is off screen, but
sparks keep their timing so they cannot pile up.

Do not add motion that no signal causes: no breathing, no sparkle, no drifting. The beauty is
that every light means something.
- **Figures face** (`figuresGrid`): braille art in `FIGURES`. Red at the top, fading into
  the theme's `accent`, then `dim` at the feet (`figureColor`, `readPalette`).

## Turning

`handleMouse` (fullscreen only): press captures the drag; a release without movement flips
once (`flip`); a release after movement throws it with the speed of the last 120 ms, then
`FRICTION` slows it and it falls onto the next face (`LAND_SPEED`). `/sefirot` flips from
the keyboard.

`follow()` runs whenever the angle changes: the moment the coin passes edge-on it switches
the theme, the right-hand panel and the painting. Mid-spin, themes are applied as loaded
objects so nothing is saved; `land()` saves the face it rests on (`applyFace(true)`).

`spawning`: a fresh Pi always shows the tree and resets the theme to the tree's.

## Right-hand panel

Shown when the terminal is wide enough (`PANEL_MIN`); otherwise compact lines go under the
art, and below 61 columns only the text shows.

- **Tree face** (`panelLines`): title, MODEL, HARDWARE, WORKSPACE, TOOLS, EXTENSIONS,
  SKILLS, PROMPTS, MCP. Each heading is coloured by a sefirah chosen for its meaning; the
  mapping and reasons are in the comment in that function.
- **Figures face** (`radarLines`): a six-point load shape with no frame. One solid shape
  that grows toward each label (CPU, NET down, NET up, MEM, DISK W, DISK R), dark red at
  the centre and yellow where a reading nears its limit. Readings come from `/proc`
  (`createProcSampler`); rates use a log scale (`NET_CEILING`, `DISK_CEILING`). Where there is
  no `/proc` (Windows, macOS) `createCpuMemSampler` still reports CPU and memory from node, and
  the network and disk spokes read `—` and stay at the centre, because no portable source for
  throughput exists there. The shape is drawn only once a reading exists, so the first second
  of the face still shows the info panel. The title row
  carries the selected model (`titleLine`) right-aligned after `π  pi  v…`, cut with an
  ellipsis when the panel is too narrow for it; it is dropped below ~6 cells of room.

Title on `TITLE_ROW`, rule below it, hint on `HINT_ROW`, on both faces.

## Themes

- `sefirot.json`: UI roles mapped to sefirot colours (errors Gevurah red, success Binah
  green, accent Tiferet purple, borders and links Malkuth blue, tool titles Yesod orange,
  thinking levels climbing the tree).
- `hell.json`: bone text, ember accent, blood borders; thinking levels heat from oxblood to
  white-hot. `userMessageBg` is `""` (terminal default) on purpose: the user did not want a
  coloured box around their own messages.

Pi hot-reloads a theme file when it changes.

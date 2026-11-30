# Header coin, panel and themes

File: `extensions/sefirot-header.ts`. Installed with `ctx.ui.setHeader`.

## The coin

A 60x24-cell picture (`W`, `H`) that replaces the Pi logo. `angle` 0 shows the tree, pi the
figures; in between it is drawn narrower (`TURN_DETAIL` widths), like a coin seen edge-on.

- **Tree face** (`treeGrid`): ten sefirot in `SEFIROT`, 22 `PATHS` drawn in braille dots.
  Colours are Cordovero's (`COLOR`); several sefirot have a pair (name in the first colour,
  meaning in the second) and Chokhmah's Hebrew name is a rainbow. Paths blend between the
  colours of the two sefirot they join.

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
- **Figures face** (`radarLines`): the load star, a six-pointed star made of two triangles
  laid across each other, drawn as what is left. Its outline is always whole, in the theme's
  `dim`. Each point holds the light of one reading (CPU, NET down, NET up, MEM, DISK W,
  DISK R, clockwise from the top, `STAR_POINTS`): full while the reading is idle, draining
  from the tip toward the centre as it is used, gone at its limit. An idle machine is a full
  star and a spent one is a bare outline. The light is dark red at the heart and gold at the
  tips, and where the two triangles cross their lines are left dark, so a full star still
  shows both triangles. The labels stand one cell clear of the outline and do not move.
  Readings come from `/proc` (`createProcSampler`); rates use a log scale (`NET_CEILING`,
  `DISK_CEILING`). Where there is no `/proc` (Windows, macOS) `createCpuMemSampler` still
  reports CPU and memory from node, and the network and disk points read `—` and keep their
  light, because no portable source for throughput exists there. The star is drawn only once
  a reading exists, so the first second of the face still shows the info panel. The title
  row carries the selected model (`titleLine`) right-aligned after `π  pi  v…`, cut with an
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

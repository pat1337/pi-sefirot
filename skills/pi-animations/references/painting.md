# The volcano painting

File: `extensions/sefirot-header.ts`, section "Cave scene" (`createScene`).
Figures face only.

## How it is drawn

- Half-block pixels: each cell is `▀` with the top pixel as foreground and the bottom as
  background, so a row of text is two pixels tall.
- `paintBackdrop(width, height, withMoon, maxPeak)` generates the still scene for an exact
  height, measured up from the ground: volcano with a crater and a cave at its base, a
  hazy far range, dusk sky, moon, stars. A short picture gets a low cone and a squeezed
  sky; a tall one gets the full volcano and open sky.
- `picture(width, rows)` copies the backdrop and adds what moves this frame. It also fills
  `overlay`, a map of letters to show in otherwise empty cells.
- `paintBehind(line, ...)` puts the picture behind one already-rendered line: it walks the
  line's escape codes, adds background colours, darkens behind letters (`TEXT_SCRIM`), and
  draws full-resolution pixels or overlay letters in open space.
- `writeLetters(line, ...)` draws overlay letters on rows that have no painting.

## What moves

| Thing | Where it starts | Trigger |
|---|---|---|
| Steady bats | cave mouth | context tokens: `sqrt(tokens / TOKENS_PER_BAT_SQUARED)`, none at zero |
| Bat groups (`flock`) | cave mouth | `thinking_start`, then every `FLOCK_EVERY` chars of thinking; size from `FLOCK_SIZE` |
| Tool daemons (`demon`) | cave mouth | `tool_execution_start`; text like `4f a6 19 write▸`, colour by kind (`demonFor`) |
| Devils and thrown lines | top of the screen | the transcript scrolls while following; `ψ` flashes and fragments fall into the crater |
| Crater flare | crater | a thrown fragment lands |
| Eclipse | sky | editor text matches `/name` with nothing chosen yet |

## Size and position

`mode()` is the `/hell` setting.

- `minimal`: only behind the dock (status row, chat bar, footer).
- `rise`: at rest as minimal. `work(true, prompt)` on `before_agent_start` makes it climb
  to the screen row where the prompt's first line is found (up to `RISE_MAX`); `work(false)`
  on `agent_end` lets it sink one row every `RISE_FALL_TICKS` frames.
- `full`: behind the whole conversation; taller volcano, bats over the full height.

`rise` is the number of transcript rows painted above the dock. The dock rows are painted
in `dockFrame`; the transcript rows are painted in the wrapped
`compositeScrollToEndIndicator`, using the same picture.

`bandRows` is a band of blank rows above the chat bar. It is now used only for the eclipse.

## Guards

- `bandOpen`: false while the transcript is scrolled up; nothing is painted then.
- `dialogOpen()`: true when Pi has swapped the editor for a menu or dialog; nothing is
  painted then.
- `MESSAGE_TINT = 0` for transcript rows (blocks do not cut the picture), `DOCK_TINT = 1`
  for the dock (menu highlights stay solid).

## Tuning

All constants are at the top of the section: `RISE_*`, `FLOCK_*`, `DAEMON_*`, `THROW_*`,
`ECLIPSE_*`, `BAT_*`, `MOUNTAIN_PX`, `SKY`, `TEXT_SCRIM`.

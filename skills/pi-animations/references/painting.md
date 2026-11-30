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

| Thing | Where | Trigger |
|---|---|---|
| Bats | out of the cave | how full the context is: none at zero tokens, `BAT_FEW` early, up to `BAT_MAX` at full (`fill ** BAT_CURVE`). This is their only trigger |
| The city's fate | the skyline on the horizon | also the context fill, in stages (`CITY_STAGES`), each adding to the last: smoke and fires, bombs, laser beams from above, saucers with tractor beams, meteors, and finally a mushroom cloud with a white flash. Buildings are knocked down as it goes (`ruin` in `paintBackdrop`) |
| Cutscene | the whole painting above the editor | `tool_execution_start`, when at least `CUT_MIN_ROWS` rows are painted and no other cutscene is playing. A caption types out what the tool is doing (`▌TOOL▸ what`); the picture cuts to black (`CUT_BLACK`, faded in and out with `paintBehind`'s `card`) and a demon takes those rows over (`cover`: the conversation text there is not drawn while it lasts); it kills the person in front of it; then it fades |
| Quick kill | foreground, or a rooftop | a tool call that does not get a cutscene: a pixel close-up (`kill`) in a picture at least `CLOSEUP_MIN_PX` tall, else a small strike on a rooftop |
| Devil with the body | to the crater | follows any of the above: `ψi read` flies an arc to the crater, dripping blood, and the crater flares when it lands |
| Devils and thrown lines | top of the screen | the transcript scrolls while following; `ψ` flashes and fragments of the line fall into the crater |
| Eclipse | sky | editor text matches `/name` with nothing chosen yet |

Which demon a tool gets (`demonFor` gives the strike; `DEMONS` the model, `cutArt` the drawing):

| Tool | Demon | What it does |
|---|---|---|
| read, ls | the demoness (`hook`: slim, hip blades) | beams from her eyes; the person's head bursts |
| grep, find | the winged fiend (`sweep`) | eats the limbs, spits them out, lifts the body away with its eyes |
| write, edit | the imp (`slash` and `cross` share `IMP`: the same body at `scale` 0.62) | eats the limbs, spits them out, drops the body |
| bash and the rest | the dragon (`blast`: wide maw) | the same, from the dragon |

The demons are this project's own drawing: one spiky model (`DemonModel`) rasterised into
braille dots at 44x24 cells, so horns, wings and claws are shared by all four and the shape
survives at terminal resolution. `ink()` colours it rim-lit — near-black inside, blood red
at the edge, `EYE` cells lighting up when it attacks — and the eyes double as the anchors of
the stare (`float`) and the beams (`art.eyes`). Feet sit on the ground row, the mouth is at
the left edge of the jaw so the body is pulled up beside the head rather than into the chest.
The art is cached per strike in `ART_CACHE`.

When changing it: keep it a silhouette (dense fill reads as one shape), keep it sharp, and
keep it this project's own work — the four borrowed drawings it replaced are gone, with
their signatures.

The city is part of the backdrop (`cityHeights`, `roofs` in `paintBackdrop`): a skyline on
the horizon to the right of the volcano, with a few lit windows. It scales with the picture
like everything else.

## Size and position

`mode()` is the `/hell` setting.

- `minimal`: only behind the dock (status row, chat bar, footer).
- `rise`: at rest as minimal. While the model is working it fills the screen to the top:
  `work(true)` on `before_agent_start`, and `answer(false)` on `thinking_start` and
  `tool_execution_start`. When the answer's own text arrives (`answer(true)` on
  `text_delta`) it sinks one row every `RISE_FALL_TICKS` frames, and rises again if the
  model goes back to thinking or a tool. `work(false)` on `agent_end` drops the rest quickly
  (`RISE_DROP_TICKS`).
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

All constants are at the top of the section: `RISE_*`, `BAT_*`, `CITY_STAGES`, `CUT_*`, `STRIKE_S`, `CLOSEUP_*`, `CHARGE_S`, `SWING_S`, `LUNGE_S`, `DAEMON_*`, `THROW_*`,
`ECLIPSE_*`, `BAT_*`, `MOUNTAIN_PX`, `SKY`, `TEXT_SCRIM`.

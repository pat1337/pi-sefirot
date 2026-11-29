# Pictures beside the slash command list

File: `extensions/slash-show.ts`.

## What plays

| Highlighted command or typed text | `playing` | Drawn by |
|---|---|---|
| anything else | `eclipse` | `eclipse(scale)` |
| `model`, or `/model` typed | `heart` | `heart(scale)` |
| `thinking`, or `/thinking` typed | `balls` | `balls(rows, cols, level, t)` |
| `tree`, or `/tree` typed | `tree` | `fractalTree(rows, cols, t)` |

`wanted()` decides, every `FRAME_MS`, from the editor's text and the highlighted item.

- **Balls**: count from `BALL_COUNT` by thinking level (off is one ball at rest, max is 13),
  and time runs faster at higher levels. While the level list is open, it shows the level
  that is highlighted, otherwise the level in use.
- **Tree**: six generations, grows over `TREE_GROW_S` from when it started playing
  (`changedAt`), then sways. Shaded by depth, with bright leaves.
- **Eclipse and heart** are adapted from ascii.rest (MIT; keep the notice).

## Placement

`withPicture` wraps the editor's `render`. The command list is the last `list` lines the
editor draws; each picture row is appended to the matching list row.

- `sideFrame(rows, room)` returns the picture at exactly `rows` rows on a stage whose width
  depends only on the row count. Every picture is centred in that stage.
- The eclipse is scaled so the sun fills the height with one row of sky above and below;
  the rest of its sky is cropped. The heart is scaled to the height.
- The balls and the tree get at least `BOX_MIN_ROWS`, running on below a shorter list.
- The picture's left edge comes from the terminal width alone. The list keeps `LIST_KEPT`
  columns; a description that would reach the picture is cut with `…`.
- If the terminal is too narrow for that (`beside` false), the widget under the editor
  draws it there instead, capped at `BOX_MAX_ROWS` for the boxes.

## Colours

`tones(theme)` builds ramps from the theme's `dim`, `muted` and `text` colours, cached per
theme name. `paint` colours ramp characters; the tree is shaded per cell with `shades`.

It does not play on the `hell` theme (`SKIP_THEME`); the painting has its own eclipse there.

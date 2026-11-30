---
name: pi-animations
description: Change or debug the pi-sefirot animated interface for Pi - the Tree of Life / devil header coin, the volcano painting behind the chat bar (bats, tool daemons, devils, eclipse), the pictures beside the slash command list (eclipse, heart, bouncing balls, fractal tree), and the sefirot and hell themes. Use before editing sefirot-header.ts, slash-show.ts or maintenance-bay.ts, and whenever the user says an animation looks wrong, is in the wrong place, or glitches.
---

# Pi animations

An animated interface for Pi, built as extensions. This skill says where things are, the rules
that must not be broken, and how to test a change without touching the real config.

## Do this, in order

1. Find the piece in the map below and read its reference file. Read the opening comment of
   the extension file too: it describes current behaviour.
2. Check the request against **Rules** below. Most of them exist because the opposite was
   tried and rejected.
3. Make a small, targeted edit. Keep constants at the top of their section and keep the
   opening comment true.
4. Test in an isolated config with `scripts/test-session.sh` (never the real one), at a wide
   and a narrow width. Look at the captured screen, not just for errors.
5. Report what you saw, and say plainly what you could not test (real model replies, real
   mouse, colours in the user's terminal).

## Map

| Piece | File | Reference |
|---|---|---|
| Header coin, info panel, load shape | `extensions/sefirot-header.ts` | `references/header-coin.md` |
| Volcano painting behind the chat bar | same file, "Cave scene" section | `references/painting.md` |
| Tree instrument under the editor (tree face), Da'at π | same file, "Tree instrument" section | that section's opening comment; `/instrument-demo` with `PI_SEFIROT_DEMO=1` |
| Pictures beside the slash command list | `extensions/slash-show.ts` | `references/slash-show.md` |
| The six shows the `thinking` picture shuffles through | `extensions/shows/shows.ts` | its own opening comment |
| Show beside the `/thinking` dialog | `extensions/thinking-show.ts` | its own opening comment |
| Beating heart beside the `/model` picker | `extensions/model-heart.ts` | its own opening comment |
| `/settings` maintenance screen | `extensions/maintenance-bay.ts` | its own opening comment |
| Themes | `themes/sefirot.json`, `themes/hell.json` | `references/header-coin.md` |
| How the extensions hook into Pi | — | `references/pi-hooks.md` |

Paths are relative to the root of the pi-sefirot package (three directories above this
file) when it is installed as a package, and to `~/.pi/agent/` when the files are installed
loose there.

Commands: `/sefirot` flips the coin. `/hell [minimal|rise|full]` sets the painting's size
(saved in `~/.pi/agent/sefirot-header.json`). `/builtin-header` restores Pi's header.
`/slash-show` toggles the slash-list pictures. `/maintenance-bay` sets the settings art.
`/thinking-show` toggles the show beside the thinking dialog, `/model-heart` the one beside
the model picker.

The balls for `thinking` in `slash-show.ts` are wanted and stay on, and so is the beating
heart beside the `/model` picker (`model-heart.ts`, `/model-heart` to toggle; it took the
place of the bouncing balls that used to sit there, and was asked for by name). They were
once removed by mistake; do not remove or park any of them without being asked.

## Rules

Header and scrolling
- Pi always starts on the tree face. Do not restore "start on the saved face".
- A new session opens scrolled to the top of the header, by moving the view **once**. Never
  hold or re-apply a scroll position: it fights the user's scrolling. On that start page pi's
  "jump to latest message" marker is hidden (it would sit on the header art, with nothing to
  jump to); it is pi's again from the first prompt on.
- The title and hint sit on the same rows on both faces (`TITLE_ROW`, `HINT_ROW`).

Load star (figures face)
- It is a six-pointed star: two triangles, six points, one reading to a point. A filled
  hexagon or any other solid blob in its place was rejected.
- It is drawn as what is left: full at rest, each point draining as its reading is used. It
  never fills in or grows as load rises.
- The outline stays whole at every load, so it is still a star when the machine is spent.

Painting (figures face)
- Scrolled up means no painting at all, including behind the chat bar.
- It stays out of Pi's menus and dialogs.
- No pinned strip or widget above the chat bar. It blocks the header art.
- Never stretch or repeat part of the picture; generate it at the height on screen.
- At rest it is a complete small scene, not the bottom slice of a tall one.
- Text wins: letters get a dark backing, and flying text only appears in open space, never
  in the single spaces between words.
- Message and tool blocks must not cut the painting into strips; the selected item in a
  menu must stay solid.
- Nothing cute or cartoonish. Tiny far-off sprites were rejected twice. A tool call is a
  cutscene: the picture cuts to black, a big braille demon takes the scene and kills the
  person in front of it, with a caption saying what the tool is doing. The demon must read as
  one sharp silhouette (near-black inside, blood red at the edge, lit eyes), never as a
  texture over the volcano. Bats mean context fill and nothing else, and the city on the
  horizon gets worse as the context fills.

Slash-list pictures
- Exactly as tall as the list, row for row. The `thinking` show is the one exception on
  purpose: it gets `THINK_MIN_ROWS` rows, so it runs on below a short list.
- All pictures are centred on one shared stage, so they share a middle column.
- Position depends only on terminal width, never on which commands are in view.
- Drawn in the list's own tones (theme `dim`, `muted`, `text`), not their own colours.

Thinking shows
- Beside the command list, the `thinking` picture is a shuffle of five: the physics balls
  (as many as the thinking level, faster the higher it is), the terrain flyover, the puzzle
  cube, the Klein bottle and the double helix (`THINK_SHOWS` in `slash-show.ts`). It moves on
  every `SHUFFLE_MS` and whenever the highlight moves between thinking levels.
- The `/thinking` dialog (`thinking-show.ts`) shuffles all six shows in `shows.ts` instead:
  the ascii-magic balls in a box take the physics balls' place, and the Chladni figures are
  added. Those two are for the dialog only. Every move of the highlight plays the next one.
- Both go through `shuffler()`: every show once, in a new order each round, never the same
  one twice running. Only a real change takes a show from the round (not the dialog closing).
- Looks, as asked for by name: terrain, cube and helix in ascii-magic's "ASCII" set, the
  Klein bottle in "Dense ASCII" (`looked()` in `shows.ts`). Balls and Chladni keep their blocks.
- The shows are resolution independent: they take the box they are given and scale their
  world to it. They read best at 40x13 or bigger; below about 32x8 the Klein bottle and the
  Chladni figures stop reading as what they are.
- Beside the command list they are drawn in the list's tones (brightness of their own
  palette picks the grey). In the `/thinking` dialog they are drawn in the theme's colours:
  each show's `tokens` says which theme colour each of its own colours stands for.
- The ascii-magic notice for the shows is in `extensions/shows/shows.ts`; keep it.

General
- Do not edit `~/.pi/agent/settings.json` to set up a test. Flipping the coin rewrites the
  saved theme, and an open Pi session may write it back.
- These extensions wrap Pi internals (see `references/pi-hooks.md`). After a Pi update, if
  something stops appearing, look there first.
- Keep the MIT notice in `slash-show.ts`.

## Testing

```sh
scripts/test-session.sh            # 153x36, tree face
scripts/test-session.sh 84 44      # narrow
tmux send-keys -t pi-anim '/sefirot' Enter     # flip to the figures face
tmux capture-pane -t pi-anim -p                # the screen as text (-e colours, -N keep spaces)
tmux kill-session -t pi-anim
```

More in `references/pi-hooks.md`: sending mouse events, producing transcript output without
a model, and simulating tool calls and thinking.

## Not done yet

The tree face has no painting. The code already switches per face; the scene for the tree
has not been chosen.

# pi-sefirot

An animated interface for the [Pi coding agent](https://pi.dev): a coin for a header with
the Kabbalah Tree of Life on one face and a pair of devils on the other, a volcano painted
behind the chat bar that reacts to what the model is doing, and small animations beside the
command list.

Everything is drawn in the terminal with text: braille dots, half-block pixels and plain
ASCII.

## What you get

**A coin where the Pi logo was**

- **Tree face.** The ten sefirot with their Hebrew names and the 22 paths between them,
  coloured after Cordovero. Beside it, a panel with your model, hardware, workspace, tools
  and extensions.
- **Figures face.** Two horned figures, and beside them a live six-point shape of your
  machine's load: CPU, memory, network down and up, disk read and write.
- **Flip it.** Click the coin to turn it over, or drag it and let go to spin it; it slows
  and falls onto a face. Each face has its own theme, and a fast spin flickers the whole
  interface between the two.

**A volcano behind the chat bar** (figures face)

- Bats leave the cave as the conversation uses tokens, and in groups while the model thinks.
- Every tool the model uses fires a tagged streak out of the cave: `4f a6 19 read▸`.
- When a prompt is sent the painting rises behind the conversation, then sinks back when
  the answer is complete.
- Lines that scroll off the top of the screen are seized by devils and thrown into the
  crater.
- Typing a `/` command raises the sky and plays a solar eclipse.

**Pictures beside the command list**

- A solar eclipse while you browse the slash commands.
- A beating heart on `model`.
- Bouncing balls on `thinking`: more of them, and faster, the higher the thinking level.
- A fractal tree that grows and sways on `tree`.
- Balls that drop in beside the `/model` picker as you move through it.

**And** a maintenance-bay look for `/settings`, two themes (`sefirot` and `hell`), and a
skill that teaches your own agent how all of it works.

## Install

```sh
pi install git:github.com/pat1337/pi-sefirot
```

That is the same on Linux, macOS and Windows. Restart Pi afterwards.

To use the tree face's colours across the whole interface, pick the `sefirot` theme in
`/settings`. The `hell` theme is applied by itself when the coin shows the figures.

Update with `pi update --extensions`, remove with `pi remove git:github.com/pat1337/pi-sefirot`.

## Commands

| Command | Does |
|---|---|
| `/sefirot` | Flip the coin |
| `/hell [minimal\|rise\|full]` | How much of the screen the volcano takes; no argument steps to the next size |
| `/builtin-header` | Bring back Pi's own header for this session |
| `/slash-show` | Turn the pictures beside the command list off or on |
| `/model-balls` | Turn the balls beside the model picker off or on |
| `/maintenance-bay [dense\|blocks]` | Style of the settings screen, or off |

## Requirements

- **Pi 1.7.0.** Parts of this reach into Pi's interface code, because Pi has no supported
  way to draw a background or to draw beside the command list. A later Pi may move those
  parts; if so the affected animation simply stops appearing until this is updated.
- **A terminal with 24-bit colour and a font with braille and block characters.** Windows
  Terminal, Konsole, Kitty, WezTerm, iTerm2 and Ghostty all work.
- **About 100 columns** for the header with its side panel; it folds down for narrower
  windows.
- **Pi's fullscreen mode** (the default) for the mouse and for most of the motion.

Platform notes:

- The load shape on the figures face reads `/proc`, so it shows on **Linux** only.
  Elsewhere that side shows the info panel on both faces.
- The GPU line in the info panel needs `lspci` (Linux).
- Hebrew is laid out right-to-left by terminals that support it and left-to-right by those
  that do not.

## For your agent

The package includes a skill, `pi-animations`. Pi lists it for the model, which loads it
when you ask for a change to any of this; you can also call it with
`/skill:pi-animations`. It holds a map of the code, the rules the animations follow and
why, and a script that starts Pi in tmux against a throwaway config for testing
(`skills/pi-animations/scripts/test-session.sh`, needs tmux).

## Layout

```text
extensions/sefirot-header.ts    the coin, its panels, and the volcano painting
extensions/slash-show.ts        eclipse, heart, balls and tree beside the command list
extensions/model-balls.ts       balls beside the /model picker
extensions/maintenance-bay.ts   the /settings screen
themes/sefirot.json             theme of the tree face
themes/hell.json                theme of the figures face
skills/pi-animations/           notes and a test script for whoever works on the above
```

Each extension's opening comment describes what it does and lists its settings.

## Credits

Some of the drawings are adapted from other people's work; see
[THIRD_PARTY.md](THIRD_PARTY.md). In particular the two figures on the coin are by an
unknown artist and are not covered by this project's licence.

## Licence

[MIT](LICENSE), except for the material listed in THIRD_PARTY.md.

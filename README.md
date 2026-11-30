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
- **Figures face.** Two horned figures, and beside them a live six-pointed star of your
  machine's load: CPU, memory, network down and up, disk read and write. The star is full
  while the machine is idle, and each point drains as its reading is used.
- **Flip it.** Click the coin to turn it over, or drag it and let go to spin it; it slows
  and falls onto a face. Each face has its own theme, and a fast spin flickers the whole
  interface between the two.

**A volcano behind the chat bar** (figures face)

- **It moves with the model.** Small at rest, it fills the screen while the model thinks or
  uses tools, and sinks back as the answer arrives.
- **Bats measure the context.** None before the first prompt, a few early on, a swarm
  pouring out of the cave as the context window nears full.
- **The city pays for it.** On the horizon is a city, and the fuller the context gets the
  worse things go there: smoke and fires, then bombing, then beams from machines overhead,
  saucers taking people up, meteors, and at the end a mushroom cloud.
- **Every tool call is a kill.** The picture cuts to black, a caption says what the tool is
  doing, a demon takes over the screen and kills the person standing in front of it, and a
  devil carries the body to the crater. The demons are drawn from one spiky model, rim-lit
  black and blood red with lit eyes. Each tool has its demon:

  | Tool | Demon | How |
  |---|---|---|
  | read, ls | a demoness | beams from her eyes; the head bursts |
  | grep, find | a winged fiend | eats the limbs, spits them out, lifts the body away with its eyes |
  | write, edit | a small imp | eats the limbs and drops what is left |
  | bash and the rest | a dragon | the same, larger |

- Lines that scroll off the top of the screen are seized by devils and thrown into the
  crater.
- Typing a `/` command raises the sky and plays a solar eclipse.

**Pictures beside the command list**

- A solar eclipse while you browse the slash commands.
- A beating heart on `model`.
- A shuffle on `thinking`: bouncing balls (more of them, and faster, the higher the thinking
  level), a terrain flyover, a puzzle cube and a double helix in ASCII, and a Klein bottle in
  dense ASCII. Moving between thinking levels plays the next one.
- A fractal tree that grows and sways on `tree`.
- A beating heart beside the `/model` picker that thumps harder as you move through it.
- Beside the `/thinking` dialog, the same shows in colour, with balls in a box and Chladni
  figures in the set: every move of the highlight plays the next one.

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
| `/hell [minimal\|rise\|full]` | How much of the screen the volcano takes: only the chat bar, rising while the model works (the default), or always the whole conversation. No argument steps to the next |
| `/builtin-header` | Bring back Pi's own header for this session |
| `/slash-show` | Turn the pictures beside the command list off or on |
| `/model-heart` | Turn the beating heart beside the model picker off or on |
| `/thinking-show` | Turn the animation beside the thinking dialog off or on |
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

- The load star on the figures face reads `/proc` for network and disk throughput, so off
  **Linux** those four points read `—` and keep their light. CPU and memory are still shown
  there (from node).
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
extensions/slash-show.ts        eclipse, heart, thinking shows and tree beside the command list
extensions/model-heart.ts       beating heart beside the /model picker
extensions/thinking-show.ts     the thinking show beside the /thinking dialog
extensions/shows/shows.ts       the shows the thinking dialog and the `thinking` picture shuffle through
extensions/maintenance-bay.ts   the /settings screen
themes/sefirot.json             theme of the tree face
themes/hell.json                theme of the figures face
skills/pi-animations/           notes and a test script for whoever works on the above
```

Each extension's opening comment describes what it does and lists its settings.

## Working on it

Clone the repository, change the files, and point Pi at your clone with
`pi install /path/to/pi-sefirot` to try them. If you instead edit the files loose in
`~/.pi/agent/`, `scripts/sync-from-agent.sh` copies them back into the clone, ready to
commit.

## Credits

Some of the drawings are adapted from other people's work; see
[THIRD_PARTY.md](THIRD_PARTY.md). In particular the two figures on the coin and the four
demons of the cutscenes are ASCII art by other people, signed where the artist signed, and
are not covered by this project's licence.

## Licence

[MIT](LICENSE), except for the material listed in THIRD_PARTY.md.

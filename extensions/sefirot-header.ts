/**
 * Sefirot header
 *
 * Replaces the startup logo with a coin: the Tree of Life on one face, two horned
 * figures on the other.
 *
 *   Tree face     info panel (model, hardware, tools, extensions), the theme you chose
 *   Figures face  live six-point shape of the machine's load (CPU, memory, network, disk),
 *                 the "hell" theme. The selected model sits on the version line above it.
 *                 Network and disk come from /proc, so on Windows those two spokes read "—".
 *
 * On the figures face a painting of a volcano at dusk sits behind the editor and the footer.
 * While the model is thinking or using tools it rises to fill the screen to the top; when
 * the answer's own text starts to arrive it sinks back down (`/hell` changes this). Bats
 * leave the cave by how full the context is: none before the first prompt, a few early on,
 * a swarm as it nears full. On the horizon is a city: for every tool the model uses, a devil
 * strikes a rooftop, lifts a person off it and carries them to the crater. Lines that scroll off the top of
 * the screen are hurled into the crater by devils (nothing is lost: the transcript has only
 * scrolled). While a slash command is being typed the sky rises and a solar eclipse plays.
 * When there is room, a tool call opens as a cutscene instead: the picture cuts to black and a
 * big braille demon takes the scene, captioned with the tool it is about to run.
 *
 * A conversation is a life for the tree on this face. A tide of light rises through the paths as
 * the context fills, reaching each sefirah in turn from Malkuth up to Keter; sparks of thought
 * run down the side pillars while the model thinks and down the middle pillar while it answers;
 * every tool sends a spark from its sefirah down to Malkuth, which leaves a ring of light and
 * keeps a little more brightness for every finished turn. Nothing moves on its own: the tide is
 * the context window, the sparks are the model's own stream, and an idle session is still.
 *
 * A new session opens scrolled to the top of the header (fullscreen mode), and goes back to
 * following the newest message when the first prompt is sent. While the start page is showing,
 * pi's "jump to latest message" marker stays hidden: there is nothing below it yet, and it would
 * be drawn on the header art. It comes back with the first prompt.
 *
 * In fullscreen mode, click the art to flip it, or drag to turn it by hand and
 * throw it; it spins, slows, and falls onto a face. `/sefirot` flips it from the
 * keyboard. The theme changes each time the coin passes edge-on, so a fast spin
 * flickers between the two. pi always starts on the tree face: the figures face lasts
 * only for the session it was flipped to in.
 *
 * In regular (non-fullscreen) mode the header only moves while everything fits on
 * screen: once it is in the scrollback, changing it forces a full redraw.
 *
 * Commands:
 *   /sefirot          flip the coin
 *   /hell [size]      how much of the screen the painting takes: minimal, rise (default) or
 *                     full; with no argument, the next one. Remembered between sessions.
 *   /builtin-header   restore the built-in header
 */
import { execFile } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { cpus, freemem, homedir, release, totalmem, type } from "node:os";
import { basename, join } from "node:path";
import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { getAgentDir, VERSION } from "@earendil-works/pi-coding-agent";
import { visibleWidth } from "@earendil-works/pi-tui";

// ── Motion ───────────────────────────────────────────────────────────────────
const FRAME_MS = 33;
const FLIP_SPEED = Math.PI / 0.55; // rad/s of a click's half turn
const MAX_SPEED = 60;
const LAND_SPEED = 4.5; // below this a thrown coin falls onto the next face
const FRICTION = 0.9; // per second
const DRAG_RADIANS = Math.PI / 30; // turn per cell dragged: half the width is half a turn
const TURN_DETAIL = 40; // distinct widths drawn between edge-on and facing

// ── Faces ────────────────────────────────────────────────────────────────────
const HELL_THEME = "hell"; // theme of the figures face: <agent-dir>/themes/hell.json
const TREE_THEME = "sefirot"; // theme of the tree face when pi was started on the figures face
// Optional: a terminal background for the figures face, set with OSC 11 and reset with OSC 111,
// for example "#170a0c". Leave empty to keep the terminal's own background. Not every terminal
// can reset it; if yours cannot, the color stays until the tab is closed.
const HELL_BACKGROUND = "";

// ── Radar ────────────────────────────────────────────────────────────────────
const RADAR_MIN_WIDTH = 40;
const RADAR_LABEL = 10; // cells kept free on each side for labels
const RADAR_FRAME_MS = 200; // redraw while the shape eases toward new readings
const RADAR_SAMPLE_MS = 1000;
const NET_CEILING = 125e6; // bytes/s at the rim: 1 Gbit
const DISK_CEILING = 2e9; // bytes/s at the rim

// ── Canvas ───────────────────────────────────────────────────────────────────
const W = 60; // cells
const H = 24;
const DW = W * 2; // braille dots
const DH = H * 4;
const AXIS = 30; // cell column of the middle pillar
const PANEL_MIN = 30;
const PANEL_MAX = 46;
const GAP = 3;
const VIEWPORT_TUI = Symbol.for("@earendil-works/pi-tui/viewport");

type RGB = readonly [number, number, number];

const PATH_LIGHT = 0.62; // paths are drawn dimmer than the names they join
const IVORY: RGB = [226, 220, 204];
const ASH: RGB = [140, 130, 112];
const DEVIL_RED: RGB = [228, 30, 38];
// The tree's own life. A tide of light rises through the paths as the context fills; sparks run
// down them while the model thinks and answers. Moonlight at the roots, lamplight when the
// window is nearly full.
const MOONLIGHT: RGB = [186, 208, 255];
const LAMPLIGHT: RGB = [255, 202, 132];
const THOUGHT_INK: RGB = [176, 198, 255];
const ANSWER_INK: RGB = [255, 242, 210];
const SETTLE_INK: RGB = [255, 224, 168];

/** Theme colors the figures fade into: the accent, then the footer's dim text. */
interface Palette {
	accent: RGB;
	dim: RGB;
}

const FIGURES = [
	"⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⣀⣤⠶⠖⢛⣻⡿⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⣀⡔⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀",
	"⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⢠⣶⣋⣩⣤⠶⠾⣿⡁⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⢀⣀⣴⣿⠋⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀",
	"⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠈⠉⠉⣠⣴⣾⣿⣿⣿⣷⣄⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⣴⣿⣿⣿⣿⣿⣷⣤⣀⣀⡤⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀",
	"⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⢀⣾⣿⣿⣿⣿⣿⣿⣿⣿⣧⠀⠀⠀⠀⢀⣠⣴⣶⡇⠀⣼⣿⣿⣿⣿⣿⣿⣿⣿⣿⡏⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀",
	"⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⣾⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⡆⠀⣠⣶⣿⣿⣿⣿⠃⣸⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀",
	"⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣾⣿⣿⣿⣿⣿⠃⢠⣿⣿⣿⠿⣿⣿⣿⣿⣿⣿⣿⣿⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀",
	"⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⣿⣿⣿⣿⣿⡿⣫⣷⣾⣿⣿⣿⣿⣿⣿⣿⡏⠀⢠⣿⣿⣿⣿⣿⣿⣯⡻⣿⣿⣿⣿⣿⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀",
	"⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⢀⣿⣿⣿⣿⣫⣾⣿⣿⣿⣿⣿⣿⣿⣿⣿⡟⠀⠀⣼⣿⣿⣿⣿⣿⣿⣿⣿⣞⣿⣿⣿⣿⡄⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀",
	"⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⢪⣿⣿⢟⣽⣿⣿⡿⣫⣽⣿⣿⣿⣿⣿⡟⠀⠀⢠⣿⣿⣿⣿⣿⣿⣯⡻⣿⣿⣷⣝⠿⣿⣏⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀",
	"⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⢹⣫⣶⣿⣿⡿⣫⣾⣿⣿⣿⣿⣿⣿⣿⡁⡀⢠⣀⣿⣿⣿⣿⣿⣿⣿⣿⣮⡻⣿⣿⣷⣮⣃⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀",
	"⠀⠀⠀⠀⠀⠀⠀⠀⠀⢀⣠⣤⣶⣿⣿⡿⠟⢭⣾⡿⣻⣿⣿⣿⣿⣿⣿⣿⡟⠁⠀⢹⣿⣿⣿⣿⣿⣿⣿⣯⣻⠿⠮⠙⠿⣿⣿⣿⣶⣤⣄⡀⠀⠀⠀⠀⠀⠀⠀⠀",
	"⠀⠀⠀⠀⠀⣀⣤⣶⣿⡿⠿⠿⠿⢛⠋⠀⠀⠀⠐⣿⣿⣿⣿⣿⣿⣿⣿⣿⠃⠀⠀⢈⣿⣿⣿⣿⣿⣿⣿⣿⡿⠃⠀⠀⣀⣈⣙⣛⣛⣻⠿⠿⢿⣶⣤⣀⠀⠀⠀⠀",
	"⠀⠀⢀⣴⣿⠟⠉⠀⣰⣾⣿⣿⣿⣿⣿⡿⣷⣦⡀⠈⠿⣿⣿⣿⣿⣿⣿⣏⠁⠀⠀⠀⢼⣿⣿⣿⣿⣿⣿⠛⠀⣠⣶⡿⣿⣿⣿⣿⣿⣿⣿⣆⠀⠀⠹⣿⣷⣄⠀⠀",
	"⠀⣴⣿⡿⠋⠀⠀⠀⢿⣿⡿⣿⣿⣿⣿⣿⣮⣟⢿⣦⣴⣿⣿⣿⣿⣿⡏⠃⠀⠀⠀⠀⠘⢸⣿⣿⣿⣿⣿⣷⣾⠟⣫⣾⣿⣿⣿⣿⡿⣟⣿⡿⠀⠀⠀⠈⠻⣿⣧⡀",
	"⢊⢼⠟⠀⠀⠀⠀⠀⠘⢿⣿⣮⣻⣿⣿⣿⣿⣿⣷⣽⣿⣿⣿⣿⣿⣿⡇⠀⠀⠀⠀⠀⠀⢸⣿⣿⣿⣿⣿⣿⣷⣿⣿⣿⣿⣿⣿⢯⣾⣿⡿⠁⠀⠀⠀⠀⠀⠹⠗⠈",
	"⠀⠀⠀⠀⠀⠀⠀⠀⠀⠈⠻⣿⣷⡹⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⡇⠀⠀⠀⠀⠀⠀⠸⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⢫⣿⣿⠟⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀",
	"⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠹⣿⣷⡝⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⠀⠀⠀⠀⠀⠀⠀⠀⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⡿⣣⣿⡿⠃⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀",
	"⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠈⢿⣿⣮⡻⣿⣿⣿⣿⣿⣿⣿⡿⠃⠀⠀⠀⠀⠀⠀⠀⠀⣿⡿⣿⣿⣿⣿⣿⣿⡿⣫⣾⣿⠟⠁⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀",
	"⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⢀⡟⣿⣿⣶⣽⡛⠛⠛⠛⠉⠀⠀⠀⠀⠀⠀⠀⠀⠀⢰⣿⠃⠀⠉⠉⠛⣫⣵⣿⣿⣿⢹⡄⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀",
	"⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⢀⡾⣵⣿⣿⡿⣿⡟⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⣰⡿⠃⠀⠀⠀⠀⠀⢹⡿⠿⣿⣿⣷⣻⣄⡀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀",
	"⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠐⠚⣛⣼⣿⣿⡟⠂⢸⠁⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⢀⣾⠏⠀⠀⠀⠀⠀⠀⠀⠀⡇⠘⠹⣿⣿⣷⣍⣙⠃⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀",
	"⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠒⠛⠛⠛⠛⠋⠀⠀⠘⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⢾⣇⠀⠀⠀⠀⠀⣀⣠⣤⠴⠗⠚⠛⠛⣯⠉⠉⠉⠉⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀",
	"⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠈⠛⠷⠶⠖⠛⠋⠉⠁⣀⠀⢀⣀⣠⡴⠟⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀",
	"⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠉⠛⠻⠿⡍⠉⠁⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀",
];

// ── Tree of Life ─────────────────────────────────────────────────────────────
interface Sefirah {
	dx: number; // cell offset from the middle pillar
	row: number;
	hebrew: string;
	name: string;
	meaning: string;
	inline: boolean; // meaning inside the parentheses (middle pillar) or on the row below
	color: RGB; // Hebrew name, and this end of every path
	second?: RGB; // second color of the pair, used for the meaning
	rainbow?: boolean; // Hebrew name written in every color
}

// Colors follow Moses Cordovero's Pardes Rimonim. Several sefirot have a pair of colors: the
// first colors the Hebrew name and the paths, the second the meaning. Chokhmah is "a color
// that includes all colors", so its name is written in a rainbow over a pearl base.
const COLOR = {
	keter: [255, 255, 255], // blinding white
	chokhmah: [200, 214, 255],
	binah: [120, 200, 80], // green ...
	binahYellow: [230, 220, 90], // ... and yellow
	chesed: [245, 245, 250], // white ...
	chesedSilver: [176, 184, 196], // ... and silver
	gevurah: [235, 64, 52], // red ...
	gevurahGold: [230, 180, 70], // ... and gold
	tiferet: [250, 214, 60], // yellow ...
	tiferetPurple: [176, 110, 230], // ... and purple
	netzach: [255, 182, 206], // light pink
	hod: [214, 72, 134], // dark pink
	yesod: [255, 150, 50], // orange
	malkuth: [72, 130, 245], // blue
} satisfies Record<string, RGB>;
const RAINBOW: RGB[] = [
	[255, 120, 120],
	[255, 220, 110],
	[120, 230, 150],
	[130, 170, 255],
];

const PILLAR = 19;
const SEFIROT: Sefirah[] = [
	{ dx: 0, row: 0, hebrew: "כֶּתֶר", name: "Keter", meaning: "Crown", inline: true, color: COLOR.keter },
	{ dx: -PILLAR, row: 4, hebrew: "בִּינָה", name: "Binah", meaning: "Understanding", inline: false, color: COLOR.binah, second: COLOR.binahYellow },
	{ dx: PILLAR, row: 4, hebrew: "חָכְמָה", name: "Chokhmah", meaning: "Wisdom", inline: false, color: COLOR.chokhmah, rainbow: true },
	{ dx: -PILLAR, row: 9, hebrew: "גְּבוּרָה", name: "Gevurah", meaning: "Strength", inline: false, color: COLOR.gevurah, second: COLOR.gevurahGold },
	{ dx: PILLAR, row: 9, hebrew: "חֶסֶד", name: "Chesed", meaning: "Loving-Kindness", inline: false, color: COLOR.chesed, second: COLOR.chesedSilver },
	{ dx: 0, row: 13, hebrew: "תִּפְאֶרֶת", name: "Tiferet", meaning: "Beauty", inline: true, color: COLOR.tiferet, second: COLOR.tiferetPurple },
	{ dx: -PILLAR, row: 16, hebrew: "הוֹד", name: "Hod", meaning: "Splendor", inline: false, color: COLOR.hod },
	{ dx: PILLAR, row: 16, hebrew: "נֶצַח", name: "Netzach", meaning: "Endurance", inline: false, color: COLOR.netzach },
	{ dx: 0, row: 20, hebrew: "יְסוֹד", name: "Yesod", meaning: "Foundation", inline: true, color: COLOR.yesod },
	{ dx: 0, row: 23, hebrew: "מַלְכוּת", name: "Malkuth", meaning: "Kingdom", inline: true, color: COLOR.malkuth },
];

// The 22 paths, as index pairs into SEFIROT.
const PATHS: Array<[number, number]> = [
	[0, 1], [0, 2], [0, 5], [1, 2], [1, 3], [2, 4], [1, 5], [2, 5],
	[3, 4], [3, 5], [4, 5], [3, 6], [4, 7], [5, 6], [5, 7], [6, 7],
	[6, 8], [7, 8], [5, 8], [6, 9], [7, 9], [8, 9],
];

// ── The tree's life ──────────────────────────────────────────────────────────
// A conversation is a life for this tree. Light rises through the paths as the context fills,
// thoughts run down them while the model works, and every tool leaves a little light at Malkuth,
// which keeps a share of every finished turn. Nothing moves without something causing it.
const TREE_FRAME_MS = 90; // ~11 fps, only while something is moving
const THOUGHT_S = 1.6; // a thought takes this long to run its route
const THOUGHT_EVERY = 240; // ms between thoughts while the model is thinking or answering
const TOOL_S = 1.1; // a tool's spark runs to the world faster than a thought
const SETTLE_S = 2.6; // the closing thought of a finished turn is slower
const SEAL_S = 8; // seconds for a tool's light at Malkuth to fade
const FILL_SAMPLE_MS = 2000; // asking pi for the context size walks the session
const THOUGHT_ROUTES: Record<"think" | "answer", number[][]> = {
	think: [[1, 3, 5], [2, 4, 5]], // the two side pillars, meeting at the heart
	answer: [[0, 5, 8, 9]], // the middle pillar: crown to kingdom
};
// Where a tool's effect enters the tree, and how it runs down to the world.
const TOOL_ROUTES: Record<Strike, number[]> = {
	hook: [1, 3, 6, 8, 9], // read, ls: understanding, judgment, splendor, foundation, kingdom
	sweep: [2, 4, 7, 9], // grep, find: wisdom, kindness, endurance
	slash: [4, 7, 8, 9], // write: kindness, endurance, foundation
	cross: [4, 7, 8, 9], // edit
	blast: [3, 6, 8, 9], // bash and the rest: strength, splendor, foundation
};

// ── Cell grid ────────────────────────────────────────────────────────────────
interface Grid {
	ch: string[];
	fg: Array<RGB | null>;
}

function newGrid(): Grid {
	return { ch: new Array<string>(W * H).fill(" "), fg: new Array<RGB | null>(W * H).fill(null) };
}

/** Split into terminal cells: combining marks (niqqud) ride on the letter before them. */
function toCells(text: string): string[] {
	const cells: string[] = [];
	for (const cp of text) {
		if (/\p{M}/u.test(cp) && cells.length > 0) cells[cells.length - 1] += cp;
		else cells.push(cp);
	}
	return cells;
}

function put(grid: Grid, center: number, row: number, parts: Array<[string, RGB]>): void {
	const cells: Array<[string, RGB]> = [];
	for (const [text, color] of parts) for (const c of toCells(text)) cells.push([c, color]);
	let col = Math.round(center - cells.length / 2);
	for (const [c, color] of cells) {
		if (col >= 0 && col < W && row >= 0 && row < H) {
			grid.ch[row * W + col] = c;
			grid.fg[row * W + col] = c === " " ? null : color;
		}
		col++;
	}
}

// Braille dot bit for (x, y) inside a 2x4 cell.
const DOT_BITS = [
	[0x01, 0x08],
	[0x02, 0x10],
	[0x04, 0x20],
	[0x40, 0x80],
];

function dotsToGrid(dots: Uint8Array, grid: Grid, color: (row: number, col: number) => RGB): void {
	for (let row = 0; row < H; row++) {
		for (let col = 0; col < W; col++) {
			let bits = 0;
			for (let y = 0; y < 4; y++) {
				for (let x = 0; x < 2; x++) {
					if (dots[(row * 4 + y) * DW + col * 2 + x]) bits |= DOT_BITS[y][x];
				}
			}
			if (bits) {
				grid.ch[row * W + col] = String.fromCharCode(0x2800 + bits);
				grid.fg[row * W + col] = color(row, col);
			}
		}
	}
}

function mix(a: RGB, b: RGB, t: number): RGB {
	return [
		Math.round(a[0] + (b[0] - a[0]) * t),
		Math.round(a[1] + (b[1] - a[1]) * t),
		Math.round(a[2] + (b[2] - a[2]) * t),
	];
}

function shade(color: RGB, light: number): RGB {
	return [Math.round(color[0] * light), Math.round(color[1] * light), Math.round(color[2] * light)];
}

const FIGURE_DOTS = (() => {
	const dots = new Uint8Array(DW * DH);
	FIGURES.forEach((line, row) => {
		[...line].forEach((ch, col) => {
			const bits = ch.charCodeAt(0) - 0x2800;
			if (col >= W || bits <= 0 || bits > 0xff) return;
			for (let y = 0; y < 4; y++) {
				for (let x = 0; x < 2; x++) {
					if (bits & DOT_BITS[y][x]) dots[(row * 4 + y) * DW + col * 2 + x] = 1;
				}
			}
		});
	});
	return dots;
})();

/** The tree turned so that its width is `c` of full (1 = facing, 0 = edge-on). */
/**
 * What the conversation adds to the tree. Nothing here moves on its own: the tide follows the
 * context window, sparks follow the model's own stream, and the light at Malkuth is left by the
 * tools it used.
 */
interface TreeLife {
	fill: number; // 0..1 of the context window: how far up the paths the tide has risen
	turns: number; // finished turns this session: Malkuth keeps their light
	sparks: Array<{ route: number[]; at: number; ms: number; color: RGB }>; // `at` runs 0..1 along the route
	seal: number; // 0..1 heat of the freshest delivery at Malkuth
}

function treeGrid(c: number, life?: TreeLife): Grid {
	const grid = newGrid();
	const light = 0.4 + 0.6 * c;
	const x = (s: Sefirah) => AXIS + s.dx * c;
	// Dot rows run top to bottom; the tide starts at the roots and climbs toward the crown.
	const fill = Math.max(0, Math.min(1, life?.fill ?? 0));
	const tideRow = DH - 6 - fill * (DH - 16);
	const tideInk = mix(MOONLIGHT, LAMPLIGHT, fill);

	// Each path runs from the color of one sefirah to the color of the other.
	const dots = new Uint8Array(DW * DH);
	const tint = new Float32Array(W * H * 4); // summed r, g, b and sample count per cell
	const drop = (px: number, py: number, color: RGB, weight = 1) => {
		if (px < 0 || px >= DW || py < 0 || py >= DH) return;
		dots[py * DW + px] = 1;
		const cell = ((py >> 2) * W + (px >> 1)) * 4;
		tint[cell] += color[0] * weight;
		tint[cell + 1] += color[1] * weight;
		tint[cell + 2] += color[2] * weight;
		tint[cell + 3] += weight;
	};
	for (const [a, b] of PATHS) {
		const from = SEFIROT[a];
		const to = SEFIROT[b];
		const x0 = Math.round(x(from) * 2);
		const y0 = from.row * 4 + 2;
		const x1 = Math.round(x(to) * 2);
		const y1 = to.row * 4 + 2;
		const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
		for (let i = 0; i <= steps; i++) {
			const px = Math.round(x0 + ((x1 - x0) * i) / steps);
			const py = Math.round(y0 + ((y1 - y0) * i) / steps);
			let color = mix(from.color, to.color, i / steps);
			// The tide: paths below the waterline carry its light, fading out over a few dots.
			const under = Math.max(0, Math.min(1, (py - tideRow) / 10));
			if (life && under > 0) color = mix(color, tideInk, under * 0.6);
			drop(px, py, color);
		}
	}
	// Sparks of thought: a bright head with a short tail, running one leg of a route.
	for (const spark of life?.sparks ?? []) {
		const route = spark.route;
		const u = Math.max(0, Math.min(1, spark.at)) * (route.length - 1);
		const leg = Math.min(route.length - 2, Math.floor(u));
		const along = u - leg;
		const from = SEFIROT[route[leg]];
		const to = SEFIROT[route[leg + 1]];
		const x0 = Math.round(x(from) * 2);
		const y0 = from.row * 4 + 2;
		const x1 = Math.round(x(to) * 2);
		const y1 = to.row * 4 + 2;
		for (let k = 0; k < 5; k++) {
			const t = along - k * 0.04;
			if (t < 0) break;
			drop(Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t), shade(spark.color, 1 - k * 0.19), 2.2);
		}
	}
	// A tool that has just reached the world leaves a ring of light at Malkuth.
	if (life && life.seal > 0) {
		const malkuth = SEFIROT[SEFIROT.length - 1];
		const mx = Math.round(x(malkuth) * 2);
		const my = malkuth.row * 4 + 2;
		for (let dy = -3; dy <= 3; dy++) {
			for (let dx = -3; dx <= 3; dx++) {
				const r = Math.hypot(dx, dy);
				if (r > 3.2 || r < 1.4) continue;
				drop(mx + dx, my + dy, mix(IVORY, LAMPLIGHT, 0.45), life.seal * 2);
			}
		}
	}
	dotsToGrid(dots, grid, (row, col) => {
		const cell = (row * W + col) * 4;
		const n = tint[cell + 3] || 1;
		return shade([tint[cell] / n, tint[cell + 1] / n, tint[cell + 2] / n], light * PATH_LIGHT);
	});

	const dim = shade(ASH, light);
	const ivory = shade(IVORY, light);
	// Malkuth keeps a little more light for every turn the conversation has finished.
	const kept = Math.min(0.55, (life?.turns ?? 0) * 0.045) * light;
	for (const s of SEFIROT) {
		const center = x(s) + 0.5;
		// The tide reaches each sefirah in turn as the context climbs the tree: Malkuth first.
		const reached = life ? Math.max(0, Math.min(1, (s.row * 4 + 2 - tideRow) / 10)) : 0;
		const lit = shade(mix(s.color, tideInk, reached * 0.75), light);
		const last = s.row === SEFIROT[SEFIROT.length - 1].row;
		const bright = last ? mix(lit, IVORY, kept) : lit;
		const soft = shade(mix(s.second ?? mix(s.color, ASH, 0.35), tideInk, reached * 0.6), light);
		if (c > 0.93) {
			const hebrew: Array<[string, RGB]> = s.rainbow
				? toCells(s.hebrew).map((cell, i) => [cell, shade(RAINBOW[i % RAINBOW.length], light)])
				: [[s.hebrew, bright]];
			const parts: Array<[string, RGB]> = [[" ( ", dim], ...hebrew, [" / ", dim], [s.name, ivory]];
			if (s.inline) parts.push([" / ", dim], [s.meaning, soft]);
			parts.push([" ) ", dim]);
			put(grid, center, s.row, parts);
			if (!s.inline) put(grid, center, s.row + 1, [[` ${s.meaning} `, soft]]);
		} else if (c > 0.5) {
			put(grid, center, s.row, [["(", dim], [s.name, bright], [")", dim]]);
		} else {
			put(grid, center, s.row, [["⣿", bright]]);
		}
	}
	return grid;
}

/** Red horns and shoulders, the theme accent through the legs, the footer color at the feet. */
function figureColor(row: number, palette: Palette): RGB {
	const t = row / (H - 1);
	if (t < 0.3) return DEVIL_RED;
	if (t < 0.72) return mix(DEVIL_RED, palette.accent, (t - 0.3) / 0.42);
	return mix(palette.accent, palette.dim, (t - 0.72) / 0.28);
}

/** The figures squeezed toward the axis to `s` of full width. */
function figuresGrid(s: number, palette: Palette): Grid {
	const grid = newGrid();
	const light = 0.4 + 0.6 * s;
	let dots = FIGURE_DOTS;
	if (s < 0.999) {
		dots = new Uint8Array(DW * DH);
		const mid = (DW - 1) / 2;
		for (let y = 0; y < DH; y++) {
			for (let xo = 0; xo < DW; xo++) {
				const xs = Math.round(mid + (xo - mid) / Math.max(s, 0.02));
				if (xs >= 0 && xs < DW && FIGURE_DOTS[y * DW + xs]) dots[y * DW + xo] = 1;
			}
		}
	}
	dotsToGrid(dots, grid, (row) => shade(figureColor(row, palette), light));
	return grid;
}

// ── Color output ─────────────────────────────────────────────────────────────
// Windows Terminal draws 24-bit colour but does not set COLORTERM; it does set WT_SESSION.
const TRUECOLOR = /truecolor|24bit/i.test(process.env.COLORTERM ?? "") || Boolean(process.env.WT_SESSION);

function sgr(color: RGB, background = false): string {
	const kind = background ? 48 : 38;
	if (TRUECOLOR) return `\x1b[${kind};2;${color[0]};${color[1]};${color[2]}m`;
	const q = (v: number) => Math.round((v / 255) * 5);
	return `\x1b[${kind};5;${16 + 36 * q(color[0]) + 6 * q(color[1]) + q(color[2])}m`;
}

function paint(color: RGB, text: string): string {
	return `${sgr(color)}${text}\x1b[39m`;
}

function gridToLines(grid: Grid): string[] {
	const lines: string[] = [];
	for (let row = 0; row < H; row++) {
		let out = "";
		let current: RGB | null = null;
		for (let col = 0; col < W; col++) {
			const color = grid.fg[row * W + col];
			if (color && (!current || color[0] !== current[0] || color[1] !== current[1] || color[2] !== current[2])) {
				out += sgr(color);
				current = color;
			}
			out += grid.ch[row * W + col];
		}
		lines.push(current ? `${out}\x1b[39m` : out);
	}
	return lines;
}

function ansiToRgb(ansi: string): RGB | undefined {
	const direct = ansi.match(/38;2;(\d+);(\d+);(\d+)/);
	if (direct) return [Number(direct[1]), Number(direct[2]), Number(direct[3])];
	const indexed = ansi.match(/38;5;(\d+)/);
	if (!indexed) return undefined;
	const n = Number(indexed[1]);
	if (n >= 232) return [8 + 10 * (n - 232), 8 + 10 * (n - 232), 8 + 10 * (n - 232)];
	if (n < 16) return undefined;
	const level = (v: number) => (v === 0 ? 0 : 55 + 40 * v);
	return [level(Math.floor((n - 16) / 36)), level(Math.floor((n - 16) / 6) % 6), level((n - 16) % 6)];
}

function readPalette(theme: Theme): Palette {
	const read = (name: "accent" | "dim", fallback: RGB): RGB => {
		try {
			return ansiToRgb(theme.getFgAnsi(name)) ?? fallback;
		} catch {
			return fallback;
		}
	};
	return { accent: read("accent", [167, 139, 250]), dim: read("dim", [128, 132, 150]) };
}

const HINT = "click the art to flip it · drag to spin";
// Both faces lay their panel out on the same rows, so nothing jumps when the coin turns over.
const TITLE_ROW = 1; // "π  pi  v…", with the rule on the row below
const HINT_ROW = H - 2;

// ── Info panel ───────────────────────────────────────────────────────────────
type Style = "title" | "text" | "muted" | "dim" | "accent";
type Segment = [Style | RGB, string]; // an RGB style is a bold heading in that color
type PanelLine = Segment[];

interface Machine {
	cpu: string;
	gpu?: string;
	memory: string;
	os: string;
}

function readMachine(): Machine {
	const list = cpus();
	const cpu = (list[0]?.model ?? "unknown CPU")
		.replace(/\((R|TM)\)/gi, "")
		.replace(/\b(CPU|Processor)\b/gi, "")
		.replace(/@.*$/, "")
		.replace(/\b\d+-Core\b/gi, "")
		.replace(/\s+/g, " ")
		.trim();
	let os = type();
	try {
		const text = readFileSync("/etc/os-release", "utf8");
		const field = (key: string) => text.match(new RegExp(`^${key}="?([^"\\n]*)"?$`, "m"))?.[1];
		const name = field("NAME");
		if (name) os = [name, field("VERSION_ID")].filter(Boolean).join(" ");
	} catch {
		// not Linux, or unreadable: keep the kernel name
	}
	return {
		cpu: `${cpu} · ${list.length} threads`,
		memory: `${Math.round(totalmem() / 2 ** 30)} GB RAM`,
		os: `${os} · ${release().split("-")[0]}`,
	};
}

function parseGpu(lspci: string): string | undefined {
	const names: string[] = [];
	for (const line of lspci.split("\n")) {
		if (!/VGA compatible|3D controller|Display controller/i.test(line)) continue;
		const device = line.replace(/^.*?controller:\s*/i, "").replace(/\s*\(rev [^)]*\)\s*$/, "");
		const vendor = /\bnvidia\b/i.test(device)
			? "NVIDIA"
			: /\bintel\b/i.test(device)
				? "Intel"
				: /advanced micro|\bAMD\b|\bATI\b/i.test(device)
					? "AMD"
					: "";
		const brackets = [...device.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]).filter((b) => !/^AMD\/ATI$/i.test(b));
		const model = brackets.length > 0 ? brackets[brackets.length - 1] : device;
		names.push(vendor && !model.toLowerCase().startsWith(vendor.toLowerCase()) ? `${vendor} ${model}` : model);
	}
	return names.length > 0 ? names.join(" + ") : undefined;
}

function fitSegments(line: PanelLine, max: number): PanelLine {
	const out: PanelLine = [];
	let used = 0;
	for (const [style, text] of line) {
		const chars = [...text];
		if (used + chars.length <= max) {
			out.push([style, text]);
			used += chars.length;
			continue;
		}
		const room = max - used;
		if (room > 0) out.push([style, `${chars.slice(0, Math.max(0, room - 1)).join("")}…`]);
		break;
	}
	return out;
}

/** Wrap names into at most `maxLines` lines, ending with a "+N more" note when they do not all fit. */
function wrapNames(names: string[], width: number, maxLines: number): string[] {
	const lines: string[] = [];
	let current = "";
	let shown = 0;
	for (const name of names) {
		const next = current ? `${current} ${name}` : name;
		if ([...next].length <= width) {
			current = next;
			shown++;
			continue;
		}
		if (lines.length + 1 >= maxLines) break;
		if (current) lines.push(current);
		current = name;
		shown++;
	}
	let rest = names.length - shown;
	if (rest > 0) {
		// Make room for the note by giving up names from the last line.
		while (current && [...`${current} +${rest} more`].length > width) {
			current = current.split(" ").slice(0, -1).join(" ");
			rest++;
		}
		current = current ? `${current} +${rest} more` : `+${rest} more`;
	}
	if (current) lines.push(current);
	return lines;
}

function tokens(n: number | undefined): string | undefined {
	if (!n) return undefined;
	if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)}M`;
	if (n >= 1000) return `${Math.round(n / 1000)}k`;
	return String(n);
}

function shortPath(path: string): string {
	const home = homedir();
	return path === home ? "~" : path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

interface Info {
	model: string;
	modelDetail: string;
	modelCount: string;
	cwd: string;
	tools: string[];
	extensions: string[];
	skills: string[];
	prompts: string[];
	mcp: string[];
}

function collectInfo(pi: ExtensionAPI, ctx: ExtensionContext): Info {
	const attempt = <T,>(fn: () => T, fallback: T): T => {
		try {
			return fn();
		} catch {
			return fallback;
		}
	};
	const model = ctx.model;
	const thinking = attempt(() => pi.getThinkingLevel(), undefined as string | undefined);
	const detail = [
		model?.reasoning && thinking ? `thinking ${thinking}` : undefined,
		tokens(model?.contextWindow) ? `${tokens(model?.contextWindow)} context` : undefined,
	].filter(Boolean);
	const available = attempt(() => ctx.modelRegistry.getAvailable(), []);
	const providers = new Set(available.map((m) => m.provider));

	const commands = attempt(() => pi.getCommands(), []);
	const allTools = attempt(() => pi.getAllTools(), []);
	const active = attempt(() => pi.getActiveTools(), []);

	const stem = (path: string) => basename(path).replace(/\.(ts|js|mjs|cjs)$/, "");
	const extensions = new Set<string>();
	for (const entry of attempt(() => readdirSync(join(getAgentDir(), "extensions"), { withFileTypes: true }), [])) {
		if (entry.isDirectory() || /\.(ts|js|mjs|cjs)$/.test(entry.name)) extensions.add(stem(entry.name));
	}
	for (const item of [...commands.filter((c) => c.source === "extension"), ...allTools]) {
		const path = item.sourceInfo?.path;
		if (!path || path.startsWith("builtin:") || !/[\\/]/.test(path)) continue;
		const name = stem(path);
		extensions.add(name === "index" ? basename(join(path, "..")) : name);
	}

	return {
		model: model ? `${model.provider} / ${model.id}` : "no model selected",
		modelDetail: detail.join(" · "),
		modelCount:
			available.length > 0
				? `${available.length} models ready · ${providers.size} provider${providers.size === 1 ? "" : "s"}`
				: "",
		cwd: shortPath(ctx.cwd),
		tools: active.length > 0 ? active : allTools.map((t) => t.name),
		extensions: [...extensions].sort(),
		skills: commands.filter((c) => c.source === "skill").map((c) => c.name.replace(/^skill:/, "")),
		prompts: commands.filter((c) => c.source === "prompt").map((c) => c.name),
		mcp: attempt(() => pi.getMcpServers().map((s) => s.name), []),
	};
}

function panelLines(info: Info, machine: Machine, width: number, interactive: boolean): PanelLine[] {
	const inner = width - 2;
	const lines: PanelLine[] = [];
	const section = (title: string, color: RGB, count?: number) => {
		lines.push([]);
		lines.push(count === undefined ? [[color, title]] : [[color, title], ["dim", `  ${count}`]]);
	};
	const row = (style: Style, text: string) => {
		if (text) lines.push([["dim", "  "], [style, text]]);
	};
	const list = (title: string, color: RGB, names: string[], maxLines: number) => {
		if (names.length === 0) return;
		section(title, color, names.length);
		for (const line of wrapNames(names, inner, maxLines)) row("muted", line);
	};

	lines.push([["title", "π  pi"], ["dim", `  v${VERSION}`]]);
	lines.push([["dim", "─".repeat(width)]]);

	// Each heading takes the color of the sefirah it answers to:
	//   model      Chokhmah  wisdom, where insight comes from
	//   hardware   Gevurah   strength, and the limits it sets
	//   workspace  Malkuth   the kingdom, where the work becomes real
	//   tools      Yesod     the foundation: the one channel from everything above into the kingdom
	//   extensions Chesed    expansion, giving more
	//   skills     Hod       craft and learned form
	//   prompts    Binah     understanding, giving an intention its shape
	//   mcp        Tiferet   the hub that joins the others
	lines.push([[COLOR.chokhmah, "MODEL"]]);
	row("accent", info.model);
	row("muted", info.modelDetail);
	row("dim", info.modelCount);

	section("HARDWARE", COLOR.gevurah);
	row("text", machine.cpu);
	if (machine.gpu) row("text", machine.gpu);
	row("muted", `${machine.memory} · ${machine.os}`);

	section("WORKSPACE", COLOR.malkuth);
	const cwd = [...info.cwd];
	row("text", cwd.length > inner ? `…${cwd.slice(cwd.length - inner + 1).join("")}` : info.cwd);

	list("TOOLS", COLOR.yesod, info.tools, 2);
	list("EXTENSIONS", COLOR.chesedSilver, info.extensions, 2);
	list("SKILLS", COLOR.hod, info.skills, 2);
	list("PROMPTS", COLOR.binah, info.prompts, 1);
	list("MCP", COLOR.tiferet, info.mcp, 1);

	// Drop whole trailing sections rather than cut one in half.
	const room = (interactive ? HINT_ROW - 1 : H) - TITLE_ROW; // rows between the title and the hint
	while (lines.length > room) {
		let cut = lines.length - 1;
		while (cut > 0 && lines[cut].length > 0) cut--;
		lines.length = cut;
	}
	return lines.map((line) => fitSegments(line, width));
}

function compactLines(info: Info, machine: Machine, width: number): PanelLine[] {
	const lines: PanelLine[] = [
		[["title", "π  pi"], ["dim", `  v${VERSION}   `], ["accent", info.model], ["muted", info.modelDetail ? `  ${info.modelDetail}` : ""]],
		[["dim", "hardware    "], ["muted", [machine.cpu, machine.gpu, machine.memory].filter(Boolean).join(" · ")]],
	];
	const add = (label: string, names: string[]) => {
		if (names.length === 0) return;
		lines.push([["dim", label.padEnd(12)], ["muted", wrapNames(names, Math.max(8, width - 12), 1)[0] ?? ""]]);
	};
	add("tools", info.tools);
	add("extensions", info.extensions);
	add("skills", info.skills);
	add("mcp", info.mcp);
	return lines.map((line) => fitSegments(line, width));
}

function styled(theme: Theme, line: PanelLine): string {
	return line
		.map(([style, text]) => {
			if (typeof style !== "string") return theme.bold(paint(style, text));
			switch (style) {
				case "title":
					return theme.bold(paint(COLOR.keter, text));
				case "accent":
					return theme.fg("accent", text);
				case "muted":
					return theme.fg("muted", text);
				case "dim":
					return theme.fg("dim", text);
				default:
					return theme.fg("text", text);
			}
		})
		.join("");
}

// ── System radar ─────────────────────────────────────────────────────────────
interface Reading {
	cpu: number; // 0..1
	memUsed: number; // bytes
	memTotal: number;
	down?: number; // bytes/s, only where the platform reports them (Linux /proc)
	up?: number;
	read?: number;
	write?: number;
}

/** Returns a function that reads /proc and reports rates since its previous call (Linux). */
function createProcSampler(): () => Reading | undefined {
	let last: { time: number; busy: number; total: number; rx: number; tx: number; rd: number; wr: number } | undefined;
	let reading: Reading | undefined;
	return () => {
		try {
			const cpu = readFileSync("/proc/stat", "utf8").split("\n")[0].trim().split(/\s+/).slice(1, 9).map(Number);
			const total = cpu.reduce((a, b) => a + b, 0);
			const busy = total - cpu[3] - cpu[4]; // minus idle and iowait

			const mem = readFileSync("/proc/meminfo", "utf8");
			const kb = (key: string) => Number(mem.match(new RegExp(`^${key}:\\s+(\\d+)`, "m"))?.[1] ?? 0) * 1024;

			let rx = 0;
			let tx = 0;
			for (const line of readFileSync("/proc/net/dev", "utf8").split("\n").slice(2)) {
				const f = line.trim().split(/[:\s]+/);
				if (f.length < 10 || /^(lo|veth|docker|br-|virbr|tun|tap|wg)/.test(f[0])) continue;
				rx += Number(f[1]);
				tx += Number(f[9]);
			}

			let rd = 0;
			let wr = 0;
			for (const line of readFileSync("/proc/diskstats", "utf8").split("\n")) {
				const f = line.trim().split(/\s+/);
				// whole disks only: partitions and device-mapper volumes would count the same bytes twice
				if (f.length < 10 || !/^(sd[a-z]+|hd[a-z]+|vd[a-z]+|nvme\d+n\d+|mmcblk\d+)$/.test(f[2])) continue;
				rd += Number(f[5]) * 512;
				wr += Number(f[9]) * 512;
			}

			const time = performance.now();
			if (last && time - last.time >= 200) {
				const seconds = (time - last.time) / 1000;
				const rate = (now: number, before: number) => Math.max(0, now - before) / seconds;
				reading = {
					cpu: total > last.total ? (busy - last.busy) / (total - last.total) : 0,
					memUsed: kb("MemTotal") - kb("MemAvailable"),
					memTotal: kb("MemTotal"),
					down: rate(rx, last.rx),
					up: rate(tx, last.tx),
					read: rate(rd, last.rd),
					write: rate(wr, last.wr),
				};
			}
			if (!last || time - last.time >= 200) last = { time, busy, total, rx, tx, rd, wr };
			return reading;
		} catch {
			return undefined;
		}
	};
}

/**
 * CPU and memory from node, for platforms without /proc. Network and disk throughput have no
 * portable source there, so those spokes stay blank rather than pretending to be idle.
 */
function createCpuMemSampler(): () => Reading | undefined {
	let last: { time: number; busy: number; total: number } | undefined;
	let reading: Reading | undefined;
	return () => {
		const time = performance.now();
		let busy = 0;
		let total = 0;
		for (const cpu of cpus()) {
			const t = cpu.times;
			const all = t.user + t.nice + t.sys + t.irq + t.idle;
			total += all;
			busy += all - t.idle;
		}
		if (last && time - last.time >= 200) {
			const ticks = total - last.total;
			reading = {
				cpu: ticks > 0 ? Math.max(0, Math.min(1, (busy - last.busy) / ticks)) : 0,
				memUsed: totalmem() - freemem(),
				memTotal: totalmem(),
			};
		}
		if (!last || time - last.time >= 200) last = { time, busy, total };
		return reading;
	};
}

/** /proc where it can be read (Linux); elsewhere CPU and memory from node. */
function createSampler(): () => Reading | undefined {
	let proc = false;
	try {
		proc = readFileSync("/proc/stat", "utf8").length > 0;
	} catch {
		// not Linux, or a container that masks /proc
	}
	return proc ? createProcSampler() : createCpuMemSampler();
}

function formatBytes(n: number): string {
	const units = ["B", "KB", "MB", "GB", "TB"];
	let i = 0;
	while (n >= 1000 && i < units.length - 1) {
		n /= 1024;
		i++;
	}
	return `${n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)} ${units[i]}`;
}

/** Rates span six orders of magnitude, so they are placed on a logarithmic scale. */
function rateScale(bytesPerSecond: number, ceiling: number): number {
	return Math.min(1, Math.log10(1 + bytesPerSecond / 1024) / Math.log10(1 + ceiling / 1024));
}

// The six points, clockwise from the top.
interface Spoke {
	name: string;
	value: (r: Reading) => string;
	scale: (r: Reading) => number;
}
/** A network or disk spoke: shown as "—" where the platform does not report it. */
const rateSpoke = (name: string, key: "down" | "up" | "read" | "write", ceiling: number): Spoke => ({
	name,
	value: (r) => {
		const bytes = r[key];
		return bytes === undefined ? "—" : `${formatBytes(bytes)}/s`;
	},
	scale: (r) => {
		const bytes = r[key];
		return bytes === undefined ? 0 : rateScale(bytes, ceiling);
	},
});
const SPOKES: Spoke[] = [
	{ name: "CPU", value: (r) => `${Math.round(r.cpu * 100)}%`, scale: (r) => r.cpu },
	rateSpoke("NET ↓", "down", NET_CEILING),
	rateSpoke("NET ↑", "up", NET_CEILING),
	{
		name: "MEM",
		value: (r) => `${(r.memUsed / 2 ** 30).toFixed(1)} / ${Math.round(r.memTotal / 2 ** 30)} GB`,
		scale: (r) => (r.memTotal > 0 ? r.memUsed / r.memTotal : 0),
	},
	rateSpoke("DISK W", "write", DISK_CEILING),
	rateSpoke("DISK R", "read", DISK_CEILING),
];

interface RadarColors {
	core: RGB; // the shape at its center
	body: RGB; // the shape most of the way out
	rim: RGB; // the shape where a reading is at its limit
	name: RGB;
	value: RGB;
	hint: RGB;
}

/**
 * A six-point radar with no frame: one solid shape that reaches toward each label as that
 * reading rises, and fills out to a full hexagon when the machine is at its limit. Returns
 * H lines, or undefined when `width` is too narrow for a legible chart.
 */
function radarLines(
	width: number,
	values: number[],
	labels: Array<{ name: string; value: string }>,
	colors: RadarColors,
	hint: boolean,
): string[] | undefined {
	const dotsWide = width * 2;
	const centerX = width; // in dots
	const centerY = 12 * 4 + 2; // leaves the title rows above and the hint row below clear
	const radius = Math.min(30, Math.floor(((width / 2 - RADAR_LABEL) * 2) / Math.cos(Math.PI / 6)));
	if (width < RADAR_MIN_WIDTH || radius < 18) return undefined;

	const ch = new Array<string>(width * H).fill(" ");
	const fg = new Array<RGB | null>(width * H).fill(null);

	const point = (spoke: number, r: number): [number, number] => {
		const a = -Math.PI / 2 + (spoke * Math.PI) / 3;
		return [centerX + Math.cos(a) * r, centerY + Math.sin(a) * r];
	};
	// Even at rest a small seed remains, so there is always something to grow from.
	const corners = SPOKES.map((_, i) => point(i, radius * (0.1 + 0.9 * Math.max(0, Math.min(1, values[i] ?? 0)))));
	const inside = (x: number, y: number) => {
		let hit = false;
		for (let i = 0, j = corners.length - 1; i < corners.length; j = i++) {
			const [xi, yi] = corners[i];
			const [xj, yj] = corners[j];
			if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
		}
		return hit;
	};

	for (let row = 0; row < H; row++) {
		for (let col = 0; col < width; col++) {
			let bits = 0;
			for (let y = 0; y < 4; y++) {
				for (let x = 0; x < 2; x++) {
					if (inside(col * 2 + x + 0.5, row * 4 + y + 0.5)) bits |= DOT_BITS[y][x];
				}
			}
			if (!bits) continue;
			// Hotter toward the rim: the tips glow when a reading nears its limit.
			const reach = Math.min(1, Math.hypot(col * 2 + 1 - centerX, row * 4 + 2 - centerY) / radius);
			ch[row * width + col] = String.fromCharCode(0x2800 + bits);
			fg[row * width + col] =
				reach < 0.6 ? mix(colors.core, colors.body, reach / 0.6) : mix(colors.body, colors.rim, (reach - 0.6) / 0.4);
		}
	}

	const write = (col: number, row: number, text: string, color: RGB) => {
		const cells = [...text];
		col = Math.max(0, Math.min(width - cells.length, col));
		if (row < 0 || row >= H) return;
		cells.forEach((cell, i) => {
			if (col + i >= width) return;
			ch[row * width + col + i] = cell;
			fg[row * width + col + i] = cell === " " ? null : color;
		});
	};
	const centered = (row: number, name: string, value: string) => {
		const start = Math.round(width / 2 - (name.length + 2 + value.length) / 2);
		write(start, row, name, colors.name);
		write(start + name.length + 2, row, value, colors.value);
	};
	const side = (spoke: number, firstRow: number) => {
		const [x] = point(spoke, radius);
		const right = x > centerX;
		for (const [offset, text, color] of [
			[0, labels[spoke].name, colors.name],
			[1, labels[spoke].value, colors.value],
		] as Array<[number, string, RGB]>) {
			const col = right ? Math.round(x / 2) + 2 : Math.round(x / 2) - 1 - [...text].length;
			write(col, firstRow + offset, text, color);
		}
	};
	const top = Math.floor((centerY - radius) / 4);
	const bottom = Math.floor((centerY + radius) / 4);
	const upper = Math.floor(point(1, radius)[1] / 4);
	const lower = Math.floor(point(2, radius)[1] / 4);
	centered(top - 1, labels[0].name, labels[0].value);
	centered(bottom + 1, labels[3].name, labels[3].value);
	side(1, upper - 1);
	side(2, lower);
	side(4, lower);
	side(5, upper - 1);
	if (hint && bottom + 1 < HINT_ROW && HINT.length <= width) write(0, HINT_ROW, HINT, colors.hint);

	const lines: string[] = [];
	for (let row = 0; row < H; row++) {
		let out = "";
		let current: RGB | null = null;
		let end = width;
		while (end > 0 && ch[row * width + end - 1] === " ") end--;
		for (let col = 0; col < end; col++) {
			const color = fg[row * width + col];
			if (color && (!current || color[0] !== current[0] || color[1] !== current[1] || color[2] !== current[2])) {
				out += sgr(color);
				current = color;
			}
			out += ch[row * width + col];
		}
		lines.push(current ? `${out}\x1b[39m` : out);
	}
	return lines;
}

// ── Cave scene ───────────────────────────────────────────────────────────────
// On the figures face a painting sits at the bottom of the screen. At rest it is small: only
// behind the editor and the footer, which keep their own text and layout. While the model is
// thinking or using tools it rises behind the conversation to the top of the screen; when the
// answer's own text starts to arrive it sinks back down to the editor, the bats with it, and
// drops the rest of the way when the run ends.
// The mountain is a volcano that always fits the picture: a low cone at rest, full height
// when risen. Bats leave its cave by how full the context is. Lines that scroll off the top
// of the screen are thrown into its crater by devils, and for each tool the model uses a
// devil carries someone there from the city on the horizon. A cliff with a cave, a dusk sky and a moon, drawn as half-block pixels, two per
// cell. It never lies behind messages. It belongs to the bottom of the conversation: while
// the transcript is scrolled up the band folds away and the editor and footer are plain, and
// when the transcript is back at its end the painting returns with the editor set into it.
//
// Pi has no extension point for a background, so this wraps two things inside pi: the
// render() of the containers docked at the bottom (found by position among the TUI's
// children), and, in fullscreen mode, a step of the screen composition that is used here
// only to read how far the transcript is scrolled. If either is not what is expected, that
// part is simply skipped.
const SCENE_KEY = "sefirot-scene";
const RISE_STEP = 2; // rows per frame on the way up
const RISE_FALL_TICKS = 3; // frames per row while the answer arrives: about a third of a second each
const RISE_DROP_TICKS = 1; // frames per row once the run is over: the rest comes down quickly
const ECLIPSE_ROWS = 9; // rows the sky rises while a slash command is being typed
const ECLIPSE_SUN_PX = 6; // radius of the sun in pixels (half-rows)
const ECLIPSE_LOOP_S = 16; // seconds for the moon to cross; totality is in the middle
const BAND_RISE_TICKS = 1; // frames per row on the way up: about two thirds of a second in all
const BAND_FALL_TICKS = 4; // frames per row on the way down: about two and a half seconds
const GROUND_PX = 4; // dark ground behind the two footer rows
const SCENE_FRAME_MS = 110;
const TEXT_SCRIM = 0.5; // the painting is darkened this much directly behind a letter
// How much of its own background color a block keeps where the painting is behind it:
// 1 keeps it solid, 0 lets the painting through completely.
const DOCK_TINT = 1; // menus and selections in the editor area stay solid, so the selected item is clear
const MESSAGE_TINT = 0; // message and tool blocks in the conversation do not cut the painting into strips
const BAT_MAX = 220; // bats in the air when the context is full
const BAT_FEW = 3; // ... and when a conversation has only just begun
const BAT_CURVE = 1.6; // above 1, the swarm thickens fastest as the context nears full
const BAT_CYCLE_S = 9; // seconds from the cave mouth to the right edge

/** Deterministic noise in 0..1. */
function noise(n: number): number {
	const v = Math.sin(n * 127.1) * 43758.5453;
	return v - Math.floor(v);
}

function mixStops(stops: Array<[number, RGB]>, t: number): RGB {
	for (let i = 1; i < stops.length; i++) {
		if (t <= stops[i][0]) {
			const [t0, c0] = stops[i - 1];
			const [t1, c1] = stops[i];
			return mix(c0, c1, (t - t0) / (t1 - t0));
		}
	}
	return stops[stops.length - 1][1];
}

const MOUNTAIN_PX = 30; // height of the volcano's rim above the ground, at its tallest
const SKY_PX = 26; // the dusk glow fades to night this far above the ground
const SKY: Array<[number, RGB]> = [
	[0, [14, 7, 18]],
	[0.5, [60, 16, 36]],
	[0.82, [136, 38, 34]],
	[1, [230, 100, 46]],
];

interface Backdrop {
	width: number;
	height: number; // pixels
	pixels: Uint8Array; // r, g, b per pixel, row 0 at the top
	mouthX: number;
	mouthY: number;
	craterX: number; // the volcano's vent, where words are thrown out
	craterY: number;
	skyFrom: number; // first column clear of the volcano
	roofs: Array<[number, number]>; // the city's rooftops, as pixel [x, y]: where people are taken from
}

/** Smooth one-dimensional terrain noise in 0..1: random heights joined by eased slopes. */
function terrain(x: number, seed: number): number {
	const i = Math.floor(x);
	const f = x - i;
	const ease = f * f * (3 - 2 * f);
	return noise(i + seed) * (1 - ease) + noise(i + 1 + seed) * ease;
}

/**
 * The scene for a picture `height` pixels tall. Everything is measured up from the ground, so
 * a taller picture shows more of the mountain and then open sky above it, never a stretched
 * copy of a shorter one.
 */
function paintBackdrop(width: number, height: number, withMoon: boolean, maxPeak = MOUNTAIN_PX, ruin = 0): Backdrop {
	const pixels = new Uint8Array(width * height * 3);
	const horizon = height - GROUND_PX; // first ground row
	// The whole scene always fits: behind the editor alone it is a small complete picture, a low
	// cone under a full dusk sky, and it grows to full size as the picture rises.
	const peak = Math.max(4, Math.min(maxPeak, horizon - Math.max(2, Math.min(4, Math.round(horizon * 0.15)))));
	const scale = Math.min(1, peak / MOUNTAIN_PX);
	const fullFoot = Math.max(28, Math.min(64, Math.round(width * 0.4)));
	const foot = Math.round(fullFoot * (0.5 + 0.5 * scale)); // where the volcano meets the ground; narrower when low
	const skySpan = Math.min(SKY_PX, Math.max(6, horizon)); // the dusk gradient is squeezed into a short picture
	const center = foot * 0.5;
	const mouthX = foot - Math.round(5 + 8 * scale);
	const mouthUp = Math.max(1.5, 4.5 * Math.min(1, scale * 1.6)); // cave mouth center, pixels above the ground
	const mouthR = Math.max(1, 3.6 * Math.min(1, scale * 1.6));
	const moonX = width - Math.max(10, Math.round(width * 0.14));
	const moonUp = Math.max(4, Math.min(25, horizon - 4)); // clear of the city's rooftops when there is room

	// The volcano: concave flanks rising to a rim, a crater notched into the top, the left flank
	// running off the edge of the picture.
	const near = (x: number) => {
		if (x >= foot) return 0;
		const d = x < center ? (center - x) / (center * 1.7) : (x - center) / (foot - center);
		const cone = (1 - d) ** 1.5;
		const crater = Math.max(0, 1 - Math.abs(x - center) / 3.5) * 0.16;
		const rough = ((terrain(x / 7, 3) - 0.5) * 6 + (terrain(x / 2.5, 40) - 0.5) * 2.5) * scale;
		return Math.max(0, peak * (cone - crater) + rough * Math.min(1, (foot - x) / 6) * Math.min(1, d * 4));
	};
	// Far range: lower, hazier ridges along the whole horizon.
	const far = (x: number) => (3 + terrain(x / 15, 90) * 9 + terrain(x / 5, 150) * 3) * Math.max(0.35, peak / MOUNTAIN_PX);
	const nearHeights = Array.from({ length: width + 3 }, (_, x) => near(x));
	// The city: a skyline on the horizon to the right of the volcano, in front of the far range.
	// Blocks of different widths and heights, a spire here and there, a few windows still lit.
	const cityHeights = new Float32Array(width);
	const roofs: Array<[number, number]> = [];
	const cityScale = Math.max(0.3, Math.min(1, (horizon - 3) / 26));
	for (let x = Math.max(foot + 10, Math.round(width * 0.5)), k = 0; x < width - 3; k++) {
		const wide = 3 + Math.floor(noise(k * 3.1 + 5) * 5);
		// `ruin` (0 to 6) knocks buildings down and leaves their tops ragged.
		const standing = 1 - Math.min(0.78, ruin * 0.2 * noise(k * 4.4 + 3));
		const tall = Math.max(2, cityScale * (5 + noise(k * 7.7 + 2) * 13) * standing);
		for (let i = 0; i < wide && x + i < width - 3; i++) {
			cityHeights[x + i] = Math.max(1, tall - (ruin >= 2 ? noise((x + i) * 9.1) * ruin * 0.55 * cityScale : 0));
		}
		const mid = Math.min(width - 4, x + Math.floor(wide / 2));
		if (noise(k * 1.9 + 8) > 0.78) cityHeights[mid] = tall + Math.max(1, 3 * cityScale); // a spire
		roofs.push([mid, horizon - Math.round(cityHeights[mid])]);
		x += wide + (noise(k * 5.3) > 0.6 ? 1 : 0);
	}

	for (let y = 0; y < height; y++) {
		const up = horizon - y; // pixels above the ground; zero or less is ground
		const sky = mixStops(SKY, Math.max(0, Math.min(1, 1 - (up - 1) / skySpan)));
		for (let x = 0; x < width; x++) {
			let color: RGB = sky;
			const depth = nearHeights[x] - up; // how far below the near mountain's surface
			if (up <= 0) {
				color = x < foot ? [20, 10, 14] : [14, 6, 10];
			} else if (depth > 0) {
				// Rock: strata and grain, lighter on slopes that face the last light on the right.
				const grain = noise(Math.floor(x / 3) * 12.9 + Math.floor((y + x * 0.3) / 2) * 78.2);
				const facing = Math.max(0, Math.min(1, (nearHeights[x] - nearHeights[x + 3]) / 5));
				color = mix([20, 10, 15], [70, 34, 40], grain * 0.7 + facing * 0.3);
				if (depth < 2.5) color = mix(color, [168, 70, 48], (0.3 + 0.4 * facing) * (1 - depth / 2.5)); // lit crest
				const mouth = ((x - mouthX) / (mouthR * 2)) ** 2 + ((up - mouthUp) / mouthR) ** 2;
				if (mouth < 1) color = [2, 1, 3];
				else if (mouth < 1.45) color = x > mouthX ? [104, 46, 38] : [12, 6, 9]; // lit lip, shadowed back
			} else if (up <= cityHeights[x]) {
				const lit = up > 1 && x % 2 === 0 && Math.floor(up) % 2 === 0 && noise(x * 3.3 + Math.floor(up) * 5.1) > 0.7 + ruin * 0.045;
				color = lit ? [255, 176, 84] : up > cityHeights[x] - 1 ? [44, 16, 20] : [12, 5, 10];
			} else if (up < far(x)) {
				color = mix([48, 18, 30], sky, 0.25 + 0.35 * (up / 15)); // haze thickens toward the ridge line
			} else {
				const moon = Math.hypot(x - moonX, up - moonUp);
				if (withMoon && moon < 2.6) color = moon < 1.6 ? [255, 240, 208] : [236, 214, 176];
				else if (up > 12 && noise(x * 13.1 + up * 7.7) > 0.987) color = mix(sky, [255, 232, 220], 0.6);
			}
			pixels.set(color, (y * width + x) * 3);
		}
	}
	return {
		width,
		height,
		pixels,
		mouthX: mouthX + Math.round(mouthR),
		mouthY: horizon - mouthUp - 1,
		craterX: Math.round(center),
		craterY: Math.round(horizon - nearHeights[Math.round(center)]),
		skyFrom: foot + 2,
		roofs,
	};
}

const ESCAPE = /^\x1b(?:\[[0-9;:<=>?]*[ -/]*[@-~]|[\]_PX^][^\x07\x1b]*(?:\x07|\x1b\\))/;
const sameColor = (a: RGB | undefined, b: RGB) => a !== undefined && a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

/**
 * Put the painting behind one rendered line. `row` is the painting row (0 at its top; rows
 * above the painting repeat its top edge). Text keeps its own colors and gets a darkened
 * backing, spaces between words included; empty stretches show the painting at full
 * resolution. `blockTint` says how much of its own background a block keeps (see DOCK_TINT).
 */
function paintBehind(
	line: string,
	width: number,
	pixels: Uint8Array,
	row: number,
	blockTint = DOCK_TINT,
	overlay?: Overlay,
	card = 0, // how far a cutscene's black card replaces the painting on this row
): string {
	const y = Math.max(0, row) * 2;
	let tint: RGB | undefined; // a background color the line set itself: the painting is seen through it
	const at = (x: number, py: number): RGB => {
		const i = (py * width + Math.min(width - 1, x)) * 3;
		const pixel: RGB = [pixels[i], pixels[i + 1], pixels[i + 2]];
		const seen = card > 0 ? mix(pixel, CUT_BLACK, card) : pixel;
		return tint && blockTint > 0 ? mix(seen, tint, blockTint) : seen;
	};
	let out = "";
	let col = 0;
	let bg: RGB | undefined; // background this function last set
	let ownBg = false; // the line has set a background that cannot be blended (a palette color)
	let attrs = 0; // bold, dim, underline, reverse ... currently on
	let fgCode = ""; // the line's current foreground, as SGR parameters
	let fgBorrowed = false; // the foreground was changed to draw a half block
	let afterText = false; // the previous cell held a letter

	const blank = (x: number) => {
		const top = at(x, y);
		const bottom = at(x, row < 0 ? y : y + 1);
		if (!sameColor(bg, bottom)) {
			out += sgr(bottom, true);
			bg = bottom;
		}
		const letter = overlay?.get(row * width + x);
		if (letter) {
			out += sgr(letter[1]) + letter[0];
			fgBorrowed = true;
			return;
		}
		if (sameColor(top, bottom)) {
			out += " ";
			return;
		}
		out += `${sgr(top)}▀`;
		fgBorrowed = true;
	};

	for (let i = 0; i < line.length; ) {
		if (line[i] === "\x1b") {
			const rest = line.slice(i);
			const csi = rest.match(/^\x1b\[[0-9;:<=>?]*[ -/]*[@-~]/);
			const seq = csi?.[0] ?? rest.match(/^\x1b[\]_PX^][^\x07\x1b]*(?:\x07|\x1b\\)/)?.[0] ?? rest.slice(0, 2);
			if (csi && seq.endsWith("m")) {
				const params = seq.slice(2, -1).split(";");
				for (let k = 0; k < params.length; k++) {
					const n = Number(params[k] || 0);
					const extended = () => {
						const length = params[k + 1] === "2" ? 5 : params[k + 1] === "5" ? 3 : 1;
						const code = params.slice(k, k + length).join(";");
						k += length - 1;
						return code;
					};
					if (n === 0) {
						ownBg = false;
						tint = undefined;
						bg = undefined;
						attrs = 0;
						fgCode = "";
					} else if (n === 38) fgCode = extended();
					else if (n === 48) {
						// A message block's own background: tint the painting with it instead of covering it.
						const rgb = extended().match(/^48;2;(\d+);(\d+);(\d+)$/);
						tint = rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : undefined;
						ownBg = !rgb;
						bg = undefined;
					} else if ((n >= 30 && n <= 37) || (n >= 90 && n <= 97)) fgCode = String(n);
					else if (n === 39) fgCode = "";
					else if ((n >= 40 && n <= 47) || (n >= 100 && n <= 107)) ownBg = true;
					else if (n === 49) {
						ownBg = false;
						tint = undefined;
						bg = undefined;
					} else if (n >= 1 && n <= 9) attrs |= 1 << n;
					else if (n === 22) attrs &= ~((1 << 1) | (1 << 2));
					else if (n >= 23 && n <= 29) attrs &= ~(1 << (n - 20));
				}
				if (seq !== "\x1b[m" && /(^|;)(3[0-9]|9[0-7])(;|$)/.test(seq.slice(2, -1))) fgBorrowed = false;
			}
			out += seq;
			i += seq.length;
			continue;
		}
		const cp = line.codePointAt(i) ?? 32;
		const ch = String.fromCodePoint(cp);
		i += ch.length;
		const wide =
			cp >= 0x1100 &&
			(cp <= 0x115f || (cp >= 0x2e80 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe30 && cp <= 0xfe6f) || (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0x1f300 && cp <= 0x1faff));
		const cells = cp < 32 || /\p{M}|‍|[︀-️]/u.test(ch) ? 0 : wide ? 2 : 1;
		if (cells === 0 || ownBg) {
			out += ch;
			col += cells;
			continue;
		}
		if (ch === " " && attrs === 0) {
			// One or two spaces between words belong to the text; anything longer is open sky.
			let end = i;
			while (line[end] === " ") end++;
			let next = line.slice(end);
			for (let skip = next.match(ESCAPE); skip; skip = next.match(ESCAPE)) next = next.slice(skip[0].length);
			if (!(afterText && end - i < 2 && next !== "" && next[0] !== " ")) {
				blank(col);
				afterText = false;
				col += 1;
				continue;
			}
		}
		if (fgBorrowed) {
			out += fgCode ? `\x1b[${fgCode}m` : "\x1b[39m";
			fgBorrowed = false;
		}
		afterText = true;
		const behind = shade(at(col, row < 0 ? y : y + 1), TEXT_SCRIM);
		if (!sameColor(bg, behind)) {
			out += sgr(behind, true);
			bg = behind;
		}
		out += ch;
		col += cells;
	}
	// Whatever the line left unfilled: painting only. Measured with pi's own ruler, so the
	// result is never wider than the screen even where the count above is off.
	const missing = width - visibleWidth(line);
	if (missing > 0) {
		out += "\x1b[0m";
		bg = undefined;
		tint = undefined;
		for (let x = width - missing; x < width; x++) blank(x);
	}
	return `${out}\x1b[39;49m`;
}

// Letters drawn over the painting in cells that are otherwise empty, keyed by row * width + column.
type Overlay = Map<number, [string, RGB]>;

// For every tool the model uses, someone is killed, in a way that depends on the tool, and a
// devil (ψ) then carries the body over to the volcano, tagged with the tool's name, and drops
// it into the crater. In a tall picture the kill is a close-up in the foreground; in a short
// one it is a distant strike on a rooftop in the city.
type DemonKind = "read" | "write" | "act";
const DAEMON_COLOR: Record<DemonKind, RGB> = {
	read: [255, 170, 60],
	write: [255, 236, 120],
	act: [255, 250, 235],
};
const STRIKE_S = 0.35; // the flash on the rooftop before the devil lifts off
const DAEMON_MIN_S = 1.6; // seconds from the rooftop to the crater, fastest and slowest
const DAEMON_MAX_S = 2.6;
const DAEMON_MAX = 30;
const VICTIM = "i";
// When the painting is tall enough, the kill happens up close instead: the demon charges in
// from the city to stand over a person in the foreground, kills them, and lunges out past the
// camera. Only then does a small devil carry the body off to the crater.
const CLOSEUP_MIN_PX = 40; // picture height (pixels) needed for the close-up; shorter ones keep the distant strike
const CLOSEUP_S = 1.6; // the whole close-up
const CHARGE_S = 0.5; // ... of which the charge in
const SWING_S = 0.16; // ... and the blow
const LUNGE_S = 0.3; // ... and, at the end, the lunge at the camera
const DEMON_UNITS = 46; // the demon is modelled this many units tall, the person 28

// ── Cutscenes ────────────────────────────────────────────────────────────────
// When the painting fills enough of the screen, a tool call opens with a cutscene: a caption
// says what the tool is doing, one of the demons below takes over the picture, kills the
// person standing in front of it in its own way, and the body is then carried to the crater.
// The demons are drawn here, from one spiky model rasterised into braille dots (2x4 per
// cell), so they share a silhouette: horns, barbed wings, claws. The rows a cutscene takes
// over are blacked out (CUT_BLACK), so the demon is black and blood red rather than another
// texture over the volcano.
const CUT_BLACK: RGB = [6, 3, 8]; // the card a cutscene blanks the painting with
const DEMON_W = 44; // cells
const DEMON_H = 24;
const EYE = "⣿"; // a dense braille cell, used for a lit eye: where a stare or a beam starts

/** One demon. Everything is in model units: x from the middle, y above the ground, dots at scale 1. */
interface DemonModel {
	scale?: number; // a smaller demon, feet still on the ground
	hip: number; // half width of the hips
	waist: number; // ... and of the waist (for the middle line only)
	shoulder: [number, number]; // half width, height
	head: [number, number, number]; // half width, height of the jaw, height of the crown
	horn: [number, number, number]; // length, thickness, curl per step
	arm: [number, number, number]; // hand x, hand y, claw length
	wing: { root: [number, number]; tips: Array<[number, number]> };
	jaw?: boolean; // a wide open maw instead of a row of teeth
	lasers?: boolean; // beams from its eyes instead of eating the body
	float?: boolean; // what is left of the body is lifted by its eyes
	blades?: number; // spikes at the hips
}

const DEMONS: Record<Strike, DemonModel> = {
	// read, ls: the demoness, slim, blades at the hips, wings thrown wide
	hook: {
		hip: 11,
		waist: 7,
		shoulder: [16, 70],
		head: [7, 70, 86],
		horn: [34, 2.2, 0.03],
		arm: [26, 44, 13],
		wing: { root: [12, 64], tips: [[46, 96], [40, 78], [33, 62]] },
		blades: 2,
		lasers: true,
	},
	// grep, find: the fiend, broad, winged
	sweep: {
		hip: 14,
		waist: 10,
		shoulder: [22, 66],
		head: [11, 66, 84],
		horn: [30, 2.6, 0.035],
		arm: [31, 30, 12],
		wing: { root: [14, 60], tips: [[44, 92], [40, 74], [33, 60]] },
		float: true,
	},
	// write, edit: the imp, small and crouched
	slash: {
		scale: 0.62,
		hip: 14,
		waist: 10,
		shoulder: [22, 66],
		head: [11, 66, 84],
		horn: [26, 2.2, 0.05],
		arm: [31, 30, 13],
		wing: { root: [14, 60], tips: [[42, 80], [38, 66], [32, 56]] },
	},
	// bash and the rest: the dragon, wide maw
	blast: {
		hip: 14,
		waist: 10,
		shoulder: [22, 66],
		head: [13, 66, 84],
		horn: [26, 2.8, 0.05],
		arm: [31, 30, 12],
		wing: { root: [12, 56], tips: [[46, 88], [42, 70], [34, 56]] },
		jaw: true,
	},
};

// The person: head, torso, two arms, two legs, each cell tagged so that parts can come off.
const HUMAN = ["  _  ", " (_) ", " /|\ ", "/ | \\", " / \ ", "/   \\"];
const HUMAN_PART = ["  h  ", " hhh ", " atb ", "a t b", " c d ", "c   d"]; // h head, t torso, a b arms, c d legs

interface CutArt {
	lines: string[];
	act: "lasers" | "devour";
	mouth: [number, number]; // column and row in the drawing where a person is eaten
	float: boolean; // afterwards the body is lifted by the demon's eyes rather than dropped
	eyes: Array<[number, number]>; // cells that light when it attacks, and where its stare starts
}

/** Rasterise a model into braille rows; the eyes are then punched in as `EYE` cells. */
function demonArt(model: DemonModel): CutArt {
	const dotsWide = DEMON_W * 2;
	const dotsHigh = DEMON_H * 4;
	const dots = new Uint8Array(dotsWide * dotsHigh);
	const cx = dotsWide / 2;
	const ground = dotsHigh - 2;
	const k = model.scale ?? 1;
	const X = (x: number) => Math.round(cx + x * k);
	const Y = (y: number) => Math.round(ground - y * k);
	const put = (x: number, y: number) => {
		const px = Math.round(x);
		const py = Math.round(y);
		if (px >= 0 && px < dotsWide && py >= 0 && py < dotsHigh) dots[py * dotsWide + px] = 1;
	};
	const disc = (x: number, y: number, r: number) => {
		for (let py = Math.floor(y - r); py <= Math.ceil(y + r); py++)
			for (let px = Math.floor(x - r); px <= Math.ceil(x + r); px++)
				if ((px - x) ** 2 + (py - y) ** 2 <= r * r + 0.2) put(px, py);
	};
	const stroke = (x0: number, y0: number, x1: number, y1: number, thick = 1) => {
		const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
		for (let i = 0; i <= steps; i++) disc(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps, thick / 2);
	};
	const shape = (points: Array<[number, number]>) => {
		const ys = points.map((point) => point[1]);
		for (let y = Math.ceil(Math.min(...ys)); y <= Math.floor(Math.max(...ys)); y++) {
			const cuts: number[] = [];
			for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
				const [xi, yi] = points[i];
				const [xj, yj] = points[j];
				if (yi > y !== yj > y) cuts.push(xi + ((y - yi) / (yj - yi)) * (xj - xi));
			}
			cuts.sort((a, b) => a - b);
			for (let i = 0; i + 1 < cuts.length; i += 2) {
				for (let x = Math.round(cuts[i]); x <= Math.round(cuts[i + 1]); x++) put(x, y);
			}
		}
	};
	// In model units: a filled shape, a spike from (x, y) toward `a`, a horn curling as it climbs.
	const body = (points: Array<[number, number]>) => shape(points.map(([x, y]) => [X(x), Y(y)]));
	const spike = (x: number, y: number, a: number, len: number, half: number) => {
		const side = (turn: number): [number, number] => [X(x + Math.cos(a + turn) * half), Y(y + Math.sin(a + turn) * half)];
		body([side(Math.PI / 2), side(-Math.PI / 2), [x + Math.cos(a) * len, y + Math.sin(a) * len]]);
	};
	const horn = (x: number, y: number, a: number, len: number, thick: number, bend: number, side: number) => {
		for (let i = 0; i < len; i++) {
			disc(X(x), Y(y), Math.max(0.4, thick * (1 - (i / len) * 1.15)));
			x += Math.cos(a) * side;
			y -= Math.sin(a);
			a += bend * side;
		}
	};

	const [shoulderW, shoulderY] = model.shoulder;
	const [headW, jawY, crownY] = model.head;
	// legs, knee spurs
	for (const s of [-1, 1]) {
		body([
			[s * 4, 34],
			[s * (model.hip - 2), 34],
			[s * (model.hip - 4), 14],
			[s * (model.hip + 2), 0],
			[s * 5, 0],
			[s * 6, 16],
		]);
		spike(s * (model.hip - 3), 24, s > 0 ? -0.5 : Math.PI + 0.5, 8, 2);
	}
	// torso
	body([
		[-model.hip, 36],
		[model.hip, 36],
		[shoulderW, shoulderY],
		[-shoulderW, shoulderY],
	]);
	// hip blades
	for (let i = 0; i < (model.blades ?? 0); i++)
		for (const s of [-1, 1]) spike(s * (model.hip - 1), 38 - i * 5, s > 0 ? -0.35 - i * 0.25 : Math.PI + 0.35 + i * 0.25, 16 - i * 4, 3 - i);
	// pauldrons
	for (const s of [-1, 1]) spike(s * (shoulderW - 2), shoulderY - 2, s > 0 ? -0.6 : Math.PI + 0.6, 20, 3.4);
	// arms and claws
	const [handX, handY, clawLen] = model.arm;
	for (const s of [-1, 1]) {
		stroke(X(s * (shoulderW - 2)), Y(shoulderY - 4), X(s * handX), Y(handY), 2.8);
		for (let i = -1; i <= 1; i++) {
			const a = Math.PI / 2 + i * 0.42;
			stroke(X(s * handX), Y(handY), X(s * handX + Math.cos(a) * clawLen * s), Y(handY + Math.sin(a) * clawLen), 1.2);
		}
	}
	// head, horns, crown spikes
	body([
		[-headW, jawY],
		[headW, jawY],
		[headW * 0.75, crownY],
		[-headW * 0.75, crownY],
	]);
	for (const s of [-1, 1]) {
		horn(s * headW * 0.55, crownY, s > 0 ? -1.9 : -1.24, model.horn[0], model.horn[1], model.horn[2], s);
		spike(s * headW * 0.8, crownY - 1, s > 0 ? -2.75 : -0.39, 9, 1.6);
	}
	// teeth, or a maw
	if (model.jaw) {
		body([
			[-headW - 6, jawY - 1],
			[headW - 2, jawY - 4],
			[headW, jawY - 12],
			[-headW - 6, jawY - 10],
		]);
		for (let i = 0; i < 6; i++) spike(-headW - 5 + i * 4, jawY - 1, Math.PI / 2, 4.6, 1.3);
	}
	for (let i = -4; i <= 4; i++) spike(i * 2.2, jawY, Math.PI / 2, 4 + (i % 2 === 0 ? 2 : 0), 1.1);
	// wings: long fingers with webbing between them, one barb at the leading tip
	const [rootX, rootY] = model.wing.root;
	for (const s of [-1, 1]) {
		const root: [number, number] = [X(s * rootX), Y(rootY)];
		const tips = model.wing.tips.map(([x, y]): [number, number] => [X(s * x), Y(y)]);
		for (const [tx, ty] of tips) stroke(root[0], root[1], tx, ty, 1.6);
		for (let i = 0; i + 1 < tips.length; i++) shape([root, tips[i], tips[i + 1]]);
		const [bx, by] = tips[0];
		stroke(bx, by, bx + s * 5, by - 5, 1.4);
	}

	// Encode: a cell is the braille dots that fall inside it.
	const lines: string[] = [];
	for (let row = 0; row < DEMON_H; row++) {
		let text = "";
		for (let col = 0; col < DEMON_W; col++) {
			let bits = 0;
			for (let y = 0; y < 4; y++)
				for (let x = 0; x < 2; x++) if (dots[(row * 4 + y) * dotsWide + col * 2 + x]) bits |= DOT_BITS[y][x];
			text += bits ? String.fromCharCode(0x2800 + bits) : " ";
		}
		lines.push(text.replace(/\s+$/, ""));
	}
	// The eyes sit in the sockets, high on the head; they are the cells a beam or a stare starts from.
	const eyes: Array<[number, number]> = [];
	for (const s of [-1, 1]) {
		const col = Math.floor(X(s * headW * 0.42) / 2);
		const row = Math.floor(Y(jawY + (crownY - jawY) * 0.58) / 4);
		const line = lines[row];
		if (line === undefined || col < 0) continue;
		lines[row] = `${line.slice(0, col)}${EYE}${line.slice(col + 1)}`;
		eyes.push([col, row]);
	}
	return {
		lines,
		act: model.lasers ? "lasers" : "devour",
		mouth: [Math.floor(X(-headW * 0.9) / 2), Math.floor(Y(jawY) / 4)],
		float: model.float === true,
		eyes,
	};
}

const ART_CACHE = new Map<Strike, CutArt>();
const cutArt = (strike: Strike): CutArt => {
	let art = ART_CACHE.get(strike);
	if (!art) ART_CACHE.set(strike, (art = demonArt(DEMONS[strike])));
	return art;
};

const CUT_S = 3.2; // one cutscene, start to finish
const CUT_ATTACK_S = 0.9; // the caption and the demon's entrance come before this
const CUT_MIN_ROWS = 18; // rows of painting above the editor needed for a cutscene

// The city's fate follows the context window. Each threshold of fill adds something worse,
// and what came before carries on: smoke and fire, bombing, lasers, saucers, meteors, the bomb.
const CITY_STAGES = [0.12, 0.28, 0.44, 0.6, 0.76, 0.9];

/**
 * How much of the screen the painting takes on the figures face:
 *   minimal  only behind the editor and footer, always
 *   rise     behind the editor at rest; fills the screen while the model thinks or uses tools
 *   full     behind the whole conversation, always
 */
type SceneMode = "minimal" | "rise" | "full";
const SCENE_MODES: SceneMode[] = ["minimal", "rise", "full"];

// How the person is killed depends on the tool:
//   hook   read, ls            run through from below and hoisted: a red line straight up
//   sweep  grep, find, search  a blade swept level across the rooftop
//   slash  write               one diagonal cut
//   cross  edit, patch         two cuts, crossing
//   blast  bash and the rest   blown apart: a burst of fire that keeps burning for a moment
type Strike = "hook" | "sweep" | "slash" | "cross" | "blast";

function demonFor(tool: string): { label: string; kind: DemonKind; strike: Strike } {
	const name = tool.toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 10) || "tool";
	if (/^(grep|find|glob|search)/.test(name)) return { label: name, kind: "read", strike: "sweep" };
	if (/^(read|ls)/.test(name)) return { label: name, kind: "read", strike: "hook" };
	if (/^(edit|patch)/.test(name)) return { label: name, kind: "write", strike: "cross" };
	if (/^write/.test(name)) return { label: name, kind: "write", strike: "slash" };
	return { label: name === "bash" ? "exec" : name, kind: "act", strike: "blast" };
}

// Lines that scroll off the top of the screen are seized by devils (ψ) and hurled into the
// volcano, where they burn. Nothing is really removed: the transcript has only scrolled.
const THROW_S = 1.5; // seconds from the top of the screen to the crater
const THROW_MAX = 24; // fragments in the air at once
const THROW_PER_LINE = 2;
const THROW_HEAT: Array<[number, RGB]> = [
	[0, [176, 164, 156]],
	[0.5, [255, 150, 50]],
	[1, [255, 244, 180]],
];
const DEVIL = "ψ";
const DEVIL_S = 0.5; // how long a devil shows at the top after a throw

/**
 * Write letters into the empty cells of a rendered line that has no painting behind it.
 * `letters` maps a column to a character and its color.
 */
function writeLetters(line: string, width: number, letters: Map<number, [string, RGB]>): string {
	let out = "";
	let col = 0;
	let plain = true; // no background or attribute of the line's own is active
	let fgCode = "";
	let afterText = false;
	for (let i = 0; i < line.length; ) {
		const seq = line[i] === "\x1b" ? line.slice(i).match(ESCAPE)?.[0] : undefined;
		if (seq) {
			if (seq.endsWith("m") && seq.startsWith("\x1b[")) {
				const params = seq.slice(2, -1).split(";");
				for (let k = 0; k < params.length; k++) {
					const n = Number(params[k] || 0);
					if (n === 38 || n === 48) {
						const length = params[k + 1] === "2" ? 5 : params[k + 1] === "5" ? 3 : 1;
						if (n === 38) fgCode = params.slice(k, k + length).join(";");
						else plain = false;
						k += length - 1;
					} else if (n === 0) {
						plain = true;
						fgCode = "";
					} else if (n === 49 || (n >= 22 && n <= 29)) plain = true;
					else if ((n >= 30 && n <= 37) || (n >= 90 && n <= 97)) fgCode = String(n);
					else if (n === 39) fgCode = "";
					else if ((n >= 1 && n <= 9) || (n >= 40 && n <= 47) || (n >= 100 && n <= 107)) plain = false;
				}
			}
			out += seq;
			i += seq.length;
			continue;
		}
		const cp = line.codePointAt(i) ?? 32;
		const ch = String.fromCodePoint(cp);
		i += ch.length;
		// Only open space takes a letter: a single space between two words belongs to the text.
		let open = ch === " " && plain;
		if (open && afterText) {
			let rest = line.slice(i);
			for (let skip = rest.match(ESCAPE); skip; skip = rest.match(ESCAPE)) rest = rest.slice(skip[0].length);
			if (rest !== "" && rest[0] !== " ") open = false;
		}
		const letter = open ? letters.get(col) : undefined;
		out += letter ? `${sgr(letter[1])}${letter[0]}${fgCode ? `\x1b[${fgCode}m` : "\x1b[39m"}` : ch;
		afterText = ch !== " ";
		if (!(cp < 32 || /\p{M}|\u200d|[\ufe00-\ufe0f]/u.test(ch))) col += 1;
	}
	// Past the end of the line, as far as the last letter (measured with pi's own ruler).
	const end = visibleWidth(line);
	const last = Math.min(width - 1, Math.max(-1, ...letters.keys()));
	if (last >= end) {
		out += "\x1b[0m";
		for (let x = end; x <= last; x++) {
			const letter = letters.get(x);
			out += letter ? sgr(letter[1]) + letter[0] : " ";
		}
		out += "\x1b[39m";
	}
	return out;
}

interface Bat {
	speed: number; // cycles per second
	phase: number;
	lift: number; // how high this one climbs, 0..1
	big: boolean;
	born: number; // seconds; NaN while it is still in the cave
}

interface Renderable {
	render(width: number): string[];
	children?: unknown[];
}

interface Scene {
	/** `on`: paint at all (follows the face that is showing). `band`: the band above the editor may rise. */
	show(on: boolean, band: boolean): void;
	/** A prompt was sent (the painting rises to the top) or its run is over (it drops back). */
	work(active: boolean): void;
	/** The answer's text is arriving (true) or the model went back to thinking or using a tool (false). */
	answer(active: boolean): void;
	/** The size setting changed: redraw. */
	refresh(): void;
	/** A devil takes someone from the city to the crater (the model used a tool). */
	demon(label: string, kind: DemonKind, strike: Strike, detail?: string): void;
	/** A slash command is being typed: the sky rises and an eclipse plays until one is chosen. */
	eclipse(active: boolean): void;
	/** The band's rows: blank lines that the dock painting fills. */
	bandLines(): string[];
	/** Go back to following the newest message (a prompt was sent). */
	followEnd(): void;
	dispose(): void;
}

function createScene(
	tui: { requestRender(): void; terminal: { columns: number }; children?: unknown[] },
	usage: () => { tokens: number; fill: number }, // context tokens used, and that as a share of the window
	openAtTop: { armed: boolean; page: boolean },
	slash?: () => void, // called every frame to check whether a slash command is being typed
	mode: () => SceneMode = () => "rise",
): Scene | undefined {
	// pi mounts: transcript document, then the bottom dock (pending messages, status, widgets,
	// editor, widgets, footer). The startup listing is the document's second child.
	const isRenderable = (c: unknown): c is Renderable => typeof (c as Renderable | undefined)?.render === "function";
	const mounted = (tui.children ?? []).filter(isRenderable);
	if (mounted.length < 4) return undefined;
	const dock = mounted.slice(1);
	// The dock part that holds the editor. When pi swaps the editor for a menu or dialog (settings,
	// model picker, a confirmation), that screen has its own look and the painting stays out of it.
	const isEditor = (c: unknown) => typeof (c as { getText?: unknown } | undefined)?.getText === "function";
	const editorPart = dock.find((part) => isEditor(part.children?.[0]));
	const dialogOpen = () => editorPart !== undefined && !isEditor(editorPart.children?.[0]);
	const wrapped: Renderable[] = [];
	const original = new Map<Renderable, (width: number) => string[]>();

	const started = performance.now();
	const bats: Bat[] = Array.from({ length: BAT_MAX }, (_, i) => ({
		speed: (0.8 + noise(i * 1.7) * 0.5) / BAT_CYCLE_S,
		phase: noise(i * 9.1) * Math.PI * 2,
		lift: 0.25 + noise(i * 4.3) * 0.75,
		big: i % 4 === 3,
		born: Number.NaN,
	}));
	let on = false;
	const backdrops = new Map<string, Backdrop>();
	let wanted = 0;
	let lastCount = 0;
	let lastTime = 0;
	let band = false; // the band may rise (the coin rests on the figures face)
	let bandRows = 0; // its height now
	let bandGoal = 0; // the height it is moving toward
	let bandTicks = 0;
	let working = false; // a prompt is being answered
	let answering = false; // ... and the answer's own text is arriving, rather than thinking or tool use
	let rise = 0; // rows of transcript above the dock that are painted now
	let riseGoal = 0;
	let riseTicks = 0;
	let dockRows = 0; // height of the dock in the last frame
	let latest: { width: number; rows: number; pixels: Uint8Array; overlay: Overlay; cover: Set<number>; card: number } | undefined; // the picture last drawn
	let cardNow = 0; // how far a cutscene has blacked the painting out in the picture being drawn
	let overlay: Overlay = new Map(); // the flying words of the picture being drawn
	let demons: Array<{
		label: string;
		detail: string; // what the tool is working on, for the caption
		kind: DemonKind;
		strike: Strike;
		cut: boolean; // opens with a cutscene
		from?: [number, number]; // where the body is when the cutscene ends, in pixels
		born: number;
		life: number;
		arc: number;
		roof: number;
	}> = [];
	let cover = new Set<number>(); // picture rows a cutscene has taken over: the text there is not drawn
	let sceneRows = 0; // rows of painting above the dock in the picture last drawn
	let fillNow = 0; // how full the context is, 0 to 1
	let closeUp = false; // the picture last drawn was tall enough for the close-up kill
	// Fragments of lines on their way from the top of the screen to the crater, in screen cells.
	let thrown: Array<{ text: string; col: number; row: number; born: number }> = [];
	let devils: Array<{ col: number; born: number }> = [];
	let craterHot = -1; // when a fragment last fell into the crater
	let screenRows = 0; // height of the screen in the last frame
	let topRows: string[] = []; // plain text of the top rows of the screen in the last frame
	let lastScrollTop = -1;
	let eclipseStart: number | undefined; // set while a slash command is being typed
	let bandOpen = true; // the transcript is at its end: the painting shows, and the band may open
	let frame: { width: number; rows: number; painted: Map<Renderable, string[]> } | undefined;

	const count = () => {
		// Asking for the context size walks the session, so do it at most every two seconds.
		if (lastCount && performance.now() - lastCount < 2000) return;
		lastCount = performance.now();
		// None before the first prompt, a few early on, and a swarm as the context nears full.
		const { tokens, fill } = usage();
		fillNow = fill;
		wanted = tokens > 0 ? Math.max(1, Math.min(BAT_MAX, Math.round(BAT_FEW + (BAT_MAX - BAT_FEW) * fill ** BAT_CURVE))) : 0;
	};
	/** Send out bats that should be flying and call in those that should not, each as it reaches the edge. */
	const muster = (now: number) => {
		bats.forEach((bat, i) => {
			const out = !Number.isNaN(bat.born);
			if (!out && i < wanted) {
				bat.born = now + noise(i * 2.9 + now) * 2.5; // a staggered start from the cave mouth
			} else if (out && i >= wanted && now > bat.born) {
				const before = ((lastTime - bat.born) * bat.speed) % 1;
				const after = ((now - bat.born) * bat.speed) % 1;
				if (after < before) bat.born = Number.NaN;
			}
		});
		lastTime = now;
	};
	const scenery = (width: number, rows: number) => {
		// One painting per size. During the eclipse the sun and moon are drawn live, so the still
		// moon is left out.
		const moon = eclipseStart === undefined;
		const full = mode() === "full";
		const ruin = CITY_STAGES.filter((at) => fillNow >= at).length;
		const key = `${width}x${rows}${moon ? "m" : ""}${full ? "f" : ""}r${ruin}`;
		let backdrop = backdrops.get(key);
		if (!backdrop) {
			if (backdrops.size > 40) backdrops.clear();
			// Filling the screen, the volcano may stand taller: up to two fifths of the picture.
			backdrop = paintBackdrop(width, rows * 2, moon, full ? Math.max(MOUNTAIN_PX, Math.round(rows * 2 * 0.4)) : MOUNTAIN_PX, ruin);
			backdrops.set(key, backdrop);
		}
		return backdrop;
	};
	/**
	 * Where every thrown fragment and devil is at `now`, by screen row and column. Fragments
	 * fall from where their line left the screen toward the crater, losing letters and heating up.
	 */
	const flying = (now: number, width: number): Map<number, Map<number, [string, RGB]>> => {
		const cells = new Map<number, Map<number, [string, RGB]>>();
		const put = (row: number, col: number, ch: string, color: RGB) => {
			if (row < 0 || col < 0 || col >= width) return;
			let line = cells.get(row);
			if (!line) cells.set(row, (line = new Map()));
			line.set(col, [ch, color]);
		};
		if (thrown.length === 0 && devils.length === 0) return cells;
		const picRows = Math.max(1, rise + dockRows);
		const scene = scenery(width, picRows);
		const craterRow = screenRows - picRows + Math.floor(scene.craterY / 2);
		for (const piece of thrown) {
			const u = (now - piece.born) / THROW_S;
			if (u < 0 || u >= 1) continue;
			const text = piece.text.slice(0, Math.max(1, Math.ceil(piece.text.length * (1 - 0.8 * u * u))));
			const col = Math.round(piece.col + (scene.craterX - text.length / 2 - piece.col) * (u * u * (3 - 2 * u)));
			const row = Math.round(piece.row + (craterRow - piece.row) * u ** 1.6);
			const color = mixStops(THROW_HEAT, u);
			[...text].forEach((ch, i) => put(row, col + i, ch, color));
		}
		for (const devil of devils) {
			const age = now - devil.born;
			if (age >= 0 && age < DEVIL_S) put(0, devil.col, DEVIL, mix([255, 70, 50], [120, 20, 28], age / DEVIL_S));
		}
		return cells;
	};
	/** The painting for a dock of `rows` rows, with this moment's bats and, when one is running, the eclipse. */
	const picture = (width: number, rows: number): Uint8Array => {
		const scene = scenery(width, rows);
		const height = scene.height;
		const pixels = scene.pixels.slice();
		const now = (performance.now() - started) / 1000;
		count();
		muster(now);
		cardNow = 0; // set again below if a cutscene is playing
		const sky = height - GROUND_PX; // bats stay above the ground
		const dot = (x: number, y: number, color: RGB) => {
			x = Math.round(x);
			y = Math.round(y);
			if (x < 0 || x >= width || y < 0 || y >= sky) return;
			pixels.set(color, (y * width + x) * 3);
		};
		// The ribbon climbs at most this far, so in a tall picture the bats do not all leave for the top.
		// (Filling the screen, they have all of it.)
		const ceiling = mode() === "full" ? 1 : Math.max(1, scene.mouthY - 22);
		bats.forEach((bat, i) => {
			if (Number.isNaN(bat.born) || now < bat.born) return;
			const p = ((now - bat.born) * bat.speed) % 1;
			// A ribbon that climbs out of the mouth and levels off across the sky, each bat wobbling in it.
			const x = scene.mouthX + p * (width - scene.mouthX + 4);
			const climb = 1 - (1 - Math.min(1, p * 2.2)) ** 2;
			const y = scene.mouthY - climb * Math.max(0, scene.mouthY - ceiling - 1) * bat.lift + Math.sin(p * 14 + bat.phase);
			// Black against the glow near the ground, paler higher up where the sky itself is black.
			const height01 = Math.max(0, Math.min(1, (sky - y) / 44));
			const color = mix(mix([5, 3, 10], [52, 30, 44], p), [112, 74, 100], height01 * 0.8);
			const tip = Math.floor(now * 8 + i) % 2 === 0 ? -1 : 1;
			dot(x, y, color);
			if (p < 0.04) return; // still a speck in the cave mouth
			dot(x - 1, y + (bat.big ? 0 : tip), color);
			dot(x + 1, y + (bat.big ? 0 : tip), color);
			if (bat.big) {
				dot(x - 2, y + tip, color);
				dot(x + 2, y + tip, color);
			}
		});
		overlay = new Map();
		cover = new Set();
		sceneRows = Math.max(0, rows - dockRows);
		// The crater flares when a thrown line falls into it.
		const flare = 1 - (now - craterHot) / 0.6;
		if (flare > 0) {
			for (let dy = -2; dy <= 1; dy++) {
				for (let dx = -3; dx <= 3; dx++) {
					if (Math.abs(dx) + Math.abs(dy) * 1.5 > 3.5 * flare + 0.5) continue;
					dot(scene.craterX + dx, scene.craterY + dy, [255, 150 + 80 * noise(now * 9 + dx + dy), 50]);
				}
			}
		}
		// Thrown lines and their devils, where they cross this picture.
		for (const [screenRow, letters] of flying(now, width)) {
			const row = screenRow - (screenRows - rows);
			if (row < 0 || row >= rows) continue;
			for (const [col, letter] of letters) overlay.set(row * width + col, letter);
		}
		// Filled shapes for the foreground figures.
		const poly = (points: Array<[number, number]>, color: RGB) => {
			const ys = points.map((point) => point[1]);
			for (let y = Math.ceil(Math.min(...ys)); y <= Math.floor(Math.max(...ys)); y++) {
				const xs: number[] = [];
				for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
					const [xi, yi] = points[i];
					const [xj, yj] = points[j];
					if (yi > y !== yj > y) xs.push(xi + ((y - yi) / (yj - yi)) * (xj - xi));
				}
				xs.sort((a, b) => a - b);
				for (let k = 0; k + 1 < xs.length; k += 2) {
					for (let x = Math.round(xs[k]); x <= Math.round(xs[k + 1]); x++) dot(x, y, color);
				}
			}
		};
		const disc = (cx: number, cy: number, r: number, color: RGB) => {
			for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) {
				for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
					if (dx * dx + dy * dy <= r * r + 0.3) dot(cx + dx, cy + dy, color);
				}
			}
		};
		const stroke = (x0: number, y0: number, x1: number, y1: number, thick: number, color: RGB) => {
			const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
			for (let i = 0; i <= steps; i++) disc(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps, thick / 2, color);
		};
		/**
		 * The close-up kill, `since` seconds in. The person stands in the foreground; the demon
		 * charges in from the distance, growing as it comes, strikes in the way of its tool, stands
		 * over what is left, then lunges out past the camera. Figures are drawn in model units
		 * (feet at 0, up is positive) and placed by `place`.
		 */
		const kill = (demon: (typeof demons)[number], since: number, stageX: number, ground: number, unit: number) => {
			const ease = (v: number) => {
				const c = Math.max(0, Math.min(1, v));
				return c * c * (3 - 2 * c);
			};
			const place = (ox: number, oy: number, scale: number) => (x: number, y: number): [number, number] => [ox + x * scale, oy - y * scale];
			const swing = Math.max(0, Math.min(1, (since - CHARGE_S) / SWING_S)); // 0..1 through the blow
			const after = since - CHARGE_S - SWING_S; // seconds since it landed
			const lunge = ease((since - (CLOSEUP_S - LUNGE_S)) / LUNGE_S);
			const seed = demon.roof * 97;

			// The demon: far off and small at first, then over the person, then past the camera.
			const near = ease(since / CHARGE_S);
			const size = unit * (0.12 + 0.88 * near ** 1.4) * (1 + 1.4 * lunge);
			const demonX = stageX + 13 * unit + (1 - near) * Math.min(60 * unit, width - stageX - 13 * unit - 6);
			const d = place(demonX, ground + lunge * 22 * unit, size);
			const hide: RGB = [62, 9, 17];
			const beat = Math.sin(now * 7 + seed) * 3;
			for (const side of [-1, 1]) {
				poly([d(side * 8, 30), d(side * 34, 44 + beat), d(side * 30, 26 + beat * 0.5), d(side * 22, 24), d(side * 18, 14), d(side * 9, 20)], [34, 5, 11]);
			}
			for (const side of [-1, 1]) poly([d(side * 7, 0), d(side * 2, 0), d(side * 1, 14), d(side * 8, 14)], hide);
			poly([d(-9, 13), d(9, 13), d(12, 30), d(-12, 30)], hide);
			disc(...d(0, 35), 5.5 * size, hide);
			for (const side of [-1, 1]) poly([d(side * 5, 38), d(side * 2, 39), d(side * 9, 46)], [104, 16, 26]);
			stroke(...d(12, 29), ...d(16, 16), 3 * size, hide);
			// The striking arm: raised on the way in, brought down and across with the blow.
			const hand: [number, number] = [-12 + (1 - swing) * 2 - swing * 12, 29 + (1 - swing) * 14 - swing * 9];
			stroke(...d(-12, 29), ...d(hand[0], hand[1]), 3 * size, hide);
			stroke(...d(hand[0], hand[1]), ...d(hand[0] - 9, hand[1] + 6 - swing * 10), Math.max(1, size), [214, 204, 196]);
			const lit: RGB = after > 0 ? [255, 250, 200] : [255, 196, 60];
			for (const side of [-1, 1]) disc(...d(side * 2.2, 36), Math.max(0.5, 0.9 * size), lit);

			// The person, in pieces that can come apart: head, upper body, lower body.
			const personX = stageX - 9 * unit;
			const fall = (time: number, vx: number, vy: number): [number, number] => [vx * time, vy * time - 60 * time * time];
			let head: [number, number] = [0, 0];
			let upper: [number, number] = [0, 0];
			let lower: [number, number] = [0, 0];
			let whole = true;
			const t = Math.max(0, after);
			if (demon.strike === "hook") {
				// Run through from below and hoisted off the ground.
				const lift = 7 * ease(t * 4) + Math.sin(now * 30) * (t < 0.5 ? 0.6 : 0);
				head = upper = lower = [0, lift];
			} else if (demon.strike === "sweep") {
				// The head comes off; the body stands a moment, then drops.
				head = fall(t, -26, 34);
				upper = lower = [0, -(Math.max(0, t - 0.3) ** 2) * 150];
			} else if (demon.strike === "slash") {
				// Cut through the chest: the top half slides off the bottom.
				head = upper = [-t * 12 - t * t * 10, -t * 9 - t * t * 46];
				lower = [0, -(Math.max(0, t - 0.45) ** 2) * 150];
			} else if (demon.strike === "cross") {
				// Quartered: each piece goes its own way.
				head = fall(t, -18, 30);
				upper = fall(t, 20, 16);
				lower = fall(t, -12, 4);
			} else {
				whole = after <= 0; // blown apart: nothing left to draw
			}
			const cloth: RGB = [162, 152, 142];
			const dark: RGB = [98, 90, 88];
			if (whole) {
				const low = place(personX + lower[0] * unit, ground - lower[1] * unit, unit);
				const up = place(personX + upper[0] * unit, ground - upper[1] * unit, unit);
				const top = place(personX + head[0] * unit, ground - head[1] * unit, unit);
				for (const side of [-1, 1]) poly([low(side * 4, 0), low(side * 1, 0), low(side * 1, 11), low(side * 4, 11)], dark);
				poly([low(-5, 10), low(5, 10), low(5, 16), low(-5, 16)], cloth);
				poly([up(-5, 16), up(5, 16), up(5, 21), up(-5, 21)], cloth);
				for (const side of [-1, 1]) stroke(...up(side * 5, 20), ...up(side * 8, 10), 2 * unit, cloth);
				disc(...top(0, 25), 3.2 * unit, [196, 180, 166]);
			}

			// The blow itself, drawn while it lands and for a moment after.
			const p = place(personX, ground, unit);
			const steel: RGB = [255, 236, 214];
			if (since >= CHARGE_S && after < 0.25) {
				if (demon.strike === "hook") stroke(...p(0, -2), ...p(0, -2 + 36 * swing), Math.max(1, unit), steel);
				else if (demon.strike === "sweep") stroke(...p(14, 22.5), ...p(14 - 28 * swing, 22.5), Math.max(1, unit), steel);
				else if (demon.strike === "slash" || demon.strike === "cross") {
					stroke(...p(9, 25), ...p(9 - 18 * swing, 25 - 14 * swing), Math.max(1, unit), steel);
					if (demon.strike === "cross") stroke(...p(-9, 25), ...p(-9 + 18 * swing, 25 - 14 * swing), Math.max(1, unit), steel);
				} else disc(...p(0, 16), 12 * unit * swing, after > 0.12 ? [255, 150, 40] : [255, 244, 210]);
			}
			// Blood (or, for a blast, fire and pieces) thrown from the wound, falling under gravity.
			if (after > 0 && after < 1) {
				const blast = demon.strike === "blast";
				const wound: [number, number] = demon.strike === "sweep" ? [0, 22] : [0, 17];
				for (let k = 0; k < (blast ? 60 : 38); k++) {
					const angle = noise(k * 3.3 + seed) * Math.PI * (blast ? 2 : 1.1) - (blast ? 0 : 0.05);
					const speed = (blast ? 30 : 16) + noise(k * 7.1 + seed) * (blast ? 60 : 44);
					const x = wound[0] + Math.cos(angle) * speed * after;
					const y = wound[1] + Math.sin(angle) * speed * after - 70 * after * after;
					if (y < 0) continue;
					const fade = 1 - after;
					const color: RGB = blast
						? mix([255, 230, 120], [200, 30, 20], Math.min(1, after * 1.6 + noise(k) * 0.3))
						: [70 + 160 * fade, 12, 18];
					dot(...p(x, y), color);
					if (noise(k * 1.3) > 0.5) dot(p(x, y)[0] + 1, p(x, y)[1], color);
				}
				// A pool spreading where they stood.
				if (!blast) for (let k = -8 * Math.min(1, after * 2); k <= 8 * Math.min(1, after * 2); k++) dot(...p(k, 0), [150, 12, 18]);
			}
			// The tool's name beside the demon's head, from the blow on.
			if (since >= CHARGE_S && lunge < 0.5) {
				const [labelX, labelY] = d(10, 44);
				const row = Math.floor(labelY / 2);
				[...`> ${demon.label}`].forEach((ch, i) => {
					const col = Math.round(labelX) + i;
					if (ch !== " " && row >= 0 && row < rows && col >= 0 && col < width) overlay.set(row * width + col, [ch, DAEMON_COLOR[demon.kind]]);
				});
			}
		};

		// The city's fate: the fuller the context, the worse things are there.
		const stage = CITY_STAGES.filter((at) => fillNow >= at).length;
		if (stage > 0 && scene.roofs.length > 1) {
			const xs = scene.roofs.map((roof) => roof[0]);
			const cityL = Math.min(...xs);
			const span = Math.max(1, Math.max(...xs) - cityL);
			const skyline = Math.min(...scene.roofs.map((roof) => roof[1]));
			const line = (x0: number, y0: number, x1: number, y1: number, color: RGB) => stroke(x0, y0, x1, y1, 0.6, color);
			// Stage 1 on: fires on the rooftops and smoke climbing from them, more with every stage.
			scene.roofs.forEach(([rx, ry], k) => {
				if (noise(k * 2.7 + 1) >= 0.14 * stage) return;
				for (let j = -1; j <= 1; j++) {
					const flick = noise(k * 3.7 + j + Math.floor(now * 14));
					dot(rx + j, ry - flick * 2.5, [255, 110 + 110 * flick, 30]);
				}
				const plume = Math.min(ry - 1, 6 + stage * 4);
				for (let h = 2; h < plume; h++) {
					if (noise(Math.floor(now * 3 - h * 0.6) + k * 7.7 + h * 0.31) < 0.38) continue;
					const x = rx + Math.sin(h * 0.35 + now * 1.3 + k) * (1 + h * 0.12) + h * 0.3;
					const grey = mix([70, 60, 66], [26, 20, 28], h / plume);
					dot(x, ry - h, grey);
					dot(x + 1, ry - h, grey);
				}
			});
			// Stage 2 on: bombs falling and going off.
			for (let slot = 0; slot < Math.min(5, stage - 1); slot++) {
				const period = 1.5 + noise(slot * 5.1) * 1.2;
				const turn = Math.floor((now + slot * 0.7) / period);
				const f = ((now + slot * 0.7) / period) % 1;
				const x = cityL + noise(turn * 3.1 + slot * 17) * span;
				const ground = skyline + 5;
				if (f < 0.7) {
					const y = (f / 0.7) * ground;
					dot(x, y, [220, 220, 230]);
					dot(x, y - 1, [120, 110, 120]);
					dot(x, y - 2, [70, 60, 70]);
				} else {
					const boom = (f - 0.7) / 0.3;
					disc(x, ground, 1 + boom * 4, boom < 0.35 ? [255, 250, 220] : mix([255, 170, 50], [120, 30, 24], boom));
				}
			}
			// Stage 3 on: machines of war overhead, cutting across the city with beams.
			for (let beam = 0; beam < Math.min(3, stage - 2); beam++) {
				const fromX = cityL + span * (0.2 + 0.3 * beam) + Math.sin(now * 0.3 + beam) * span * 0.2;
				const toX = cityL + (0.5 + 0.5 * Math.sin(now * (0.9 + beam * 0.4) + beam * 2)) * span;
				const toY = skyline + 4;
				line(fromX, 1, toX, toY, [120, 255, 236]);
				dot(fromX, 1, [255, 255, 255]);
				for (let k = 0; k < 4; k++) dot(toX + (noise(k + now * 30) - 0.5) * 5, toY - noise(k * 3 + now * 30) * 3, [255, 200, 90]);
			}
			// Stage 4 on: saucers over the rooftops, taking people up.
			for (let ship = 0; ship < Math.min(3, stage - 3); ship++) {
				const x = Math.round(cityL + span * (0.15 + 0.35 * ship) + Math.sin(now * 0.4 + ship * 2) * span * 0.12);
				const y = Math.round(Math.max(4, skyline - 9 - ship * 4 + Math.sin(now * 0.8 + ship) * 1.5));
				if (Math.sin(now * 0.7 + ship * 1.9) > 0.1) {
					for (let h = 2; h < skyline + 6 - y; h++) {
						const half = 1 + h * 0.22;
						for (let dx = -Math.floor(half); dx <= half; dx++) if ((dx + h) % 2 === 0) dot(x + dx, y + h, [120, 255, 170]);
					}
				}
				for (let dx = -4; dx <= 4; dx++) dot(x + dx, y, [150, 160, 172]);
				for (let dx = -2; dx <= 2; dx++) dot(x + dx, y - 1, [196, 255, 210]);
				dot(x, y - 2, [196, 255, 210]);
				for (let dx = -3; dx <= 3; dx += 3) dot(x + dx, y + 1, Math.floor(now * 4 + dx) % 2 === 0 ? [255, 80, 200] : [80, 255, 170]);
			}
			// Stage 5 on: meteors.
			for (let slot = 0; slot < (stage - 4) * 2 && stage >= 5; slot++) {
				const period = 1.0 + noise(slot * 2.9) * 0.9;
				const turn = Math.floor((now + slot * 0.43) / period);
				const f = ((now + slot * 0.43) / period) % 1;
				const x1 = cityL + noise(turn * 7.3 + slot * 5) * span;
				const y1 = skyline + 5;
				const x = x1 + (1 - f / 0.85) * 26;
				const y = (f / 0.85) * y1;
				if (f < 0.85) {
					for (let k = 0; k < 7; k++) dot(x + k * 1.4, y - k * 1.2, k === 0 ? [255, 252, 224] : mix([255, 190, 70], [110, 30, 20], k / 7));
				} else disc(x1, y1, 1 + ((f - 0.85) / 0.15) * 4, [255, 220, 150]);
			}
			// Stage 6: the bomb. A mushroom cloud stands over the city, and now and then the sky goes white.
			if (stage >= 6) {
				const cx = Math.round(cityL + span * 0.55);
				const base = sky - 1;
				const capY = Math.max(5, base - Math.min(sky * 0.7, 36));
				for (let y = capY; y < base; y++) {
					const half = 2 + Math.sin(y * 0.4 + now * 1.5) * 0.8 + (y > base - 5 ? (y - (base - 5)) * 1.2 : 0);
					for (let dx = -Math.round(half); dx <= half; dx++) dot(cx + dx, y, mix([196, 96, 48], [84, 38, 34], Math.abs(dx) / (half + 1)));
				}
				for (let dy = -6; dy <= 4; dy++) {
					const half = Math.sqrt(Math.max(0, 1 - (dy / 6.5) ** 2)) * (13 + Math.sin(now * 1.1 + dy) * 1.2);
					for (let dx = -Math.round(half); dx <= half; dx++) {
						const billow = noise(Math.floor((dx + 40) / 3) * 3.1 + Math.floor((dy + 9) / 2) * 7.7 + Math.floor(now * 2));
						const core = 1 - Math.hypot(dx / 13, dy / 6.5);
						dot(cx + dx, capY + dy, dy > 2 ? [92, 40, 36] : mix([150, 60, 40], [255, 214, 150], Math.max(0, core) * (0.6 + 0.4 * billow)));
					}
				}
				const flash = 1 - ((now % 9) / 0.4);
				if (flash > 0) {
					for (let i = 0; i < pixels.length; i += 3) {
						pixels[i] += (255 - pixels[i]) * flash * 0.6;
						pixels[i + 1] += (244 - pixels[i + 1]) * flash * 0.6;
						pixels[i + 2] += (224 - pixels[i + 2]) * flash * 0.6;
					}
				}
			}
		}

		/**
		 * A cutscene, `since` seconds in, on the `region` rows of painting above the editor. The
		 * caption types itself out; the demon's drawing fades in and takes those rows over; it
		 * kills the person in front of it; the drawing fades out. Returns where the body is, in
		 * pixels, so that it can be carried on from there.
		 */
		const cutscene = (demon: (typeof demons)[number], since: number, region: number): [number, number] => {
			const art = cutArt(demon.strike);
			const artWidth = Math.max(...art.lines.map((artLine) => artLine.length));
			const shown = Math.min(art.lines.length, region);
			const skip = art.lines.length - shown; // a drawing taller than the room keeps its feet
			const top = 0;
			const left = Math.max(22, Math.min(width - artWidth - 1, Math.round(width * 0.62 - artWidth / 2)));
			const fade = Math.max(0, Math.min(1, since / 0.35, (CUT_S - since) / 0.4));
			const attack = since - CUT_ATTACK_S; // seconds since the attack began
			const set = (col: number, row: number, ch: string, color: RGB) => {
				if (ch === " " || row < 0 || row >= region || col < 0 || col >= width) return;
				overlay.set(row * width + col, [ch, shade(color, fade)]);
				cover.add(row);
			};
			// The demon: a dark body with a hot edge, its eyes lighting when it attacks. Rows it takes
			// over are covered whole, so the caption, the body and the black card hold together.
			const ink = (ch: string): RGB => {
				if (ch === EYE) return attack > 0 ? [255, 246, 214] : [206, 92, 40];
				const bits = ch.charCodeAt(0) - 0x2800;
				if (bits <= 0 || bits > 0xff) return [255, 74, 52];
				let lit = 0;
				for (let b = bits; b > 0; b >>= 1) lit += b & 1;
				return lit >= 7 ? [74, 5, 9] : lit >= 4 ? [172, 16, 20] : [255, 116, 86];
			};
			for (let r = skip; r < art.lines.length; r++) {
				cover.add(top + r - skip);
				[...art.lines[r]].forEach((ch, c) => set(left + c, top + r - skip, ch, ink(ch)));
			}
			// The caption: what the tool is doing, typed out along the top.
			const caption = `▌${demon.label.toUpperCase()}▸ ${demon.detail}`.slice(0, Math.max(8, left - 4));
			[...caption.slice(0, Math.ceil((since / 0.5) * caption.length))].forEach((ch, i) => set(2 + i, 0, ch, DAEMON_COLOR[demon.kind]));
			cover.add(0);

			// The person, standing to the demon's left.
			const homeCol = Math.max(3, left - 15);
			const homeRow = region - HUMAN.length;
			let col = homeCol;
			let row = homeRow;
			const gone = new Set<string>(); // parts no longer on the body
			const px = (c: number, r: number): [number, number] => [c, r * 2 + 1];
			const anchors = (row: number, col: number): [number, number] | undefined =>
				row >= skip && row - skip < shown ? [left + col, top + row - skip] : undefined;
			if (art.act === "lasers") {
				// Beams from her eyes to his head: the demoness kills with a look.
				const from = art.eyes.map(([c, r]) => anchors(r, c)).filter((at): at is [number, number] => at !== undefined);
				const head = px(col + 2, row + 1);
				if (attack > 0 && attack < 0.9) {
					for (const [c, r] of from.slice(0, 2)) {
						const [x0, y0] = px(c, r);
						stroke(x0, y0, head[0], head[1], 1.6, [255, 40, 40]);
						stroke(x0, y0, head[0], head[1], 0.6, [255, 244, 232]);
					}
				}
				if (attack > 0.45) {
					gone.add("h"); // his head bursts
					const burst = attack - 0.45;
					if (burst < 1) {
						for (let k = 0; k < 46; k++) {
							const a = noise(k * 3.3 + demon.roof * 31) * Math.PI * 2;
							const v = 8 + noise(k * 7.1) * 30;
							dot(head[0] + Math.cos(a) * v * burst, head[1] + Math.sin(a) * v * burst + 30 * burst * burst, [90 + 150 * (1 - burst), 14, 20]);
						}
						for (let k = 0; k < 4; k++) dot(head[0] + (noise(k + now * 20) - 0.5) * 2, head[1] + 2 - noise(k * 5 + now * 20) * 6, [220, 18, 24]);
					}
				}
			} else {
				// Dragged to its mouth, eaten limb by limb, the limbs spat back out.
				const mouthCol = left + art.mouth[0] - 2;
				const mouthRow = Math.min(region - HUMAN.length, top + Math.max(0, art.mouth[1] - skip) - 2);
				const pull = Math.max(0, Math.min(1, attack / 0.5));
				const eased = pull * pull * (3 - 2 * pull);
				col = Math.round(homeCol + (mouthCol - homeCol) * eased);
				row = Math.round(homeRow + (mouthRow - homeRow) * eased);
				["a", "b", "c", "d"].forEach((part, n) => {
					const bitten = attack - 0.55 - n * 0.17;
					if (bitten < 0) return;
					gone.add(part);
					if (bitten < 0.12) for (let k = 0; k < 8; k++) dot(col + 2 + (noise(k + n * 9) - 0.5) * 6, row * 2 + 6 + (noise(k * 3 + n) - 0.5) * 6, [255, 40, 36]);
					if (bitten < 0.8) {
						// spat out: the limb tumbles away to the left
						const flyCol = Math.round(col - 2 - bitten * (10 + n * 4));
						const flyRow = Math.round(row + 2 - bitten * 6 + bitten * bitten * 14);
						set(flyCol, flyRow, "/\\|/"[n], [214, 196, 180]);
						dot(flyCol + 1, flyRow * 2 + 2, [200, 20, 26]);
					}
				});
				const done = attack - 1.35;
				if (done > 0) {
					if (art.float) {
						// Its eyes take hold of what is left and lift it away.
						row = Math.round(row - done * 3.5);
						col = Math.round(col - done * 6);
						for (const [c, r] of art.eyes
							.map(([ec, er]) => anchors(er, ec))
							.filter((at): at is [number, number] => at !== undefined)
							.slice(0, 2)) {
							const [x0, y0] = px(c, r);
							const [x1, y1] = px(col + 2, row + 2);
							for (let k = -1; k <= 1; k++) stroke(x0, y0, x1 + k * 2, y1, 0.6, [255, 232, 130]);
						}
					} else {
						row = Math.min(homeRow, Math.round(row + done * done * 14)); // dropped
					}
				}
			}
			HUMAN.forEach((humanLine, r) => {
				[...humanLine].forEach((ch, c) => {
					if (gone.has(HUMAN_PART[r][c])) return;
					set(col + c, row + r, ch, HUMAN_PART[r][c] === "h" ? [236, 222, 204] : [206, 196, 186]);
				});
			});
			for (let r = 0; r < HUMAN.length; r++) if (row + r >= 0 && row + r < region) cover.add(row + r);
			return px(col + 2, Math.max(0, Math.min(region - 1, row + 2)));
		};

		// One kill for each tool the model uses. As a cutscene when there is room and none is
		// already playing; otherwise up close in the foreground; in a short picture, as a distant
		// strike on a rooftop. Then a devil carries the body to the crater.
		closeUp = height >= CLOSEUP_MIN_PX;
		const unit = Math.min(48, sky * 0.6) / DEMON_UNITS;
		for (const demon of demons) {
			if (scene.roofs.length === 0) break;
			const cut = demon.cut && sceneRows >= CUT_MIN_ROWS;
			const lead = cut ? CUT_S : closeUp ? CLOSEUP_S : STRIKE_S;
			const stageX = Math.round(width * (0.4 + 0.3 * demon.roof));
			const since = now - demon.born;
			if (since < 0) continue;
			if (cut && since < CUT_S) {
				demon.from = cutscene(demon, since, sceneRows);
				// Cut to black for the cutscene, dark enough to read the demon against: in over a third
				// of a second, and back out at the end.
				const fade = Math.max(0, Math.min(1, since / 0.35, (CUT_S - since) / 0.4));
				cardNow = Math.min(1, fade * 1.8);
				continue;
			}
			const [roofX, roofY] = cut
				? (demon.from ?? [stageX, sky - 8])
				: closeUp
					? [stageX - 9 * unit, sky - 1 - Math.round(12 * unit)]
					: scene.roofs[Math.floor(demon.roof * scene.roofs.length) % scene.roofs.length];
			if (!cut && closeUp && since < CLOSEUP_S) {
				kill(demon, since, stageX, sky - 1, unit);
				continue;
			}
			if (!cut && since < STRIKE_S) {
				// The strike, drawn out over its third of a second; each tool kills its own way.
				const done = since / STRIKE_S;
				const red: RGB = [255, 44, 36];
				const reach = Math.ceil(1 + 5 * done);
				if (demon.strike === "hook") {
					for (let k = 0; k < reach; k++) dot(roofX, roofY - k, k === reach - 1 ? [255, 230, 200] : red);
				} else if (demon.strike === "sweep") {
					for (let k = -reach; k <= reach; k++) dot(roofX + k, roofY - 1, Math.abs(k) === reach ? [255, 230, 200] : red);
				} else if (demon.strike === "slash" || demon.strike === "cross") {
					for (let k = -reach + 2; k <= reach - 2; k++) {
						dot(roofX + k, roofY - 2 - k * 0.6, red);
						if (demon.strike === "cross") dot(roofX + k, roofY - 2 + k * 0.6, red);
					}
				} else {
					for (let k = 0; k < 22; k++) {
						const a = noise(k * 4.1 + demon.roof * 50) * Math.PI * 2;
						const d = noise(k * 9.3 + Math.floor(now * 30)) * (1 + 5 * done);
						dot(roofX + Math.cos(a) * d * 1.5, roofY - Math.abs(Math.sin(a)) * d, [255, 90 + 130 * noise(k * 2.2 + now * 20), 30]);
					}
				}
				continue;
			}
			// What a blast set alight keeps burning on the rooftop for a moment after.
			if (!cut && !closeUp && demon.strike === "blast" && since < STRIKE_S + 0.9) {
				for (let k = 0; k < 5; k++) {
					const flick = noise(k * 3.7 + Math.floor(now * 18));
					dot(roofX - 2 + k, roofY - flick * 3, [255, 110 + 110 * flick, 30]);
				}
			}
			const u = (since - lead) / demon.life;
			if (u >= 1) continue;
			const glide = u * u * (3 - 2 * u);
			const x = roofX + (scene.craterX - roofX) * glide;
			const room = Math.max(0, Math.min(roofY, scene.craterY) - 2); // sky above both ends
			const y = roofY + (scene.craterY - 1 - roofY) * u - Math.sin(Math.PI * u) * demon.arc * room;
			// Blood falls behind them.
			for (let k = 0; k < 3; k++) {
				const fall = (now * 16 + k * 2.3 + demon.roof * 9) % 5;
				dot(x + 1 + k * 0.7 * (roofX > scene.craterX ? 1 : -1), y + 2 + fall, [190 - fall * 18, 18, 24]);
			}
			// "ψi read": the devil leads, the person hangs behind it, then the tool's name.
			const row = Math.max(0, Math.min(rows - 1, Math.floor(y / 2)));
			const col = Math.round(x);
			const cells: Array<[string, RGB]> = [
				[DEVIL, [255, 70, 50]],
				[VICTIM, mix([232, 222, 206], [200, 28, 30], u)],
				[" ", [0, 0, 0]],
				...[...demon.label].map((ch): [string, RGB] => [ch, shade(DAEMON_COLOR[demon.kind], 0.55)]),
			];
			cells.forEach(([ch, color], i) => {
				if (ch !== " " && col + i >= 0 && col + i < width) overlay.set(row * width + col + i, [ch, color]);
			});
		}
		if (eclipseStart === undefined || height < ECLIPSE_SUN_PX * 2 + 4) return pixels;

		// The moon crosses the sun once per loop, slowly through the middle, on a slightly tilted path.
		const t = (((performance.now() - eclipseStart) / 1000 / ECLIPSE_LOOP_S) % 1) * 2 - 1; // -1 .. 1
		const R = ECLIPSE_SUN_PX;
		const travel = (0.25 * t + 0.75 * t ** 3) * 2.7 * R;
		const sunX = Math.round(width * 0.62);
		const sunY = R + 2;
		const moonX = sunX + travel * Math.cos(0.2);
		const moonY = sunY - travel * Math.sin(0.2);
		const moonR = R * 1.06;
		const apart = Math.abs(travel);
		const covered = Math.max(0, Math.min(1, (R + moonR - apart) / (2 * R))); // 0 clear .. 1 total
		const totality = Math.max(0, Math.min(1, (0.45 * R - apart) / (0.3 * R))); // corona strength
		const dark = 1 - 0.72 * covered ** 2;
		for (let y = 0; y < height; y++) {
			for (let x = 0; x < width; x++) {
				const i = (y * width + x) * 3;
				let color: RGB = [pixels[i] * dark, pixels[i + 1] * dark, pixels[i + 2] * dark]; // daylight fades
				const fromSun = Math.hypot(x - sunX, y - sunY);
				const fromMoon = Math.hypot(x - moonX, y - moonY);
				if (y < sky && fromSun < 3.4 * R) {
					if (fromMoon < moonR) {
						color = [6, 3, 8]; // the moon's disc
					} else if (fromSun < R) {
						color = mix([255, 244, 196], [255, 170, 70], (fromSun / R) ** 2); // limb darkening
					} else if (totality > 0) {
						// Corona: brightest at the limb, reaching further out along a few streamers.
						const angle = Math.atan2(y - sunY, x - sunX);
						const reach = R * (1.5 + 0.9 * Math.abs(Math.sin(angle * 3 + 0.6)));
						const glow = totality * Math.max(0, 1 - (fromSun - R) / reach) ** 1.6;
						color = mix(color, [255, 240, 224], Math.min(1, glow));
					}
				} else if (covered > 0.8 && y < sky - 14 && x > scene.skyFrom && noise(x * 5.3 + y * 9.7) > 0.992) {
					color = mix(color, [255, 240, 230], (covered - 0.8) * 4); // stars come out
				}
				pixels[i] = color[0];
				pixels[i + 1] = color[1];
				pixels[i + 2] = color[2];
			}
		}
		// The diamond ring: one last bead of sunlight on the limb, just before and after totality.
		if (apart > 0.1 * R && apart < 0.42 * R) {
			const side = travel > 0 ? -1 : 1;
			const beadX = Math.round(sunX + side * Math.cos(0.2) * (R - 0.5));
			const beadY = Math.round(sunY - side * Math.sin(0.2) * (R - 0.5));
			for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
				const x = beadX + dx;
				const y = beadY + dy;
				if (x >= 0 && x < width && y >= 0 && y < height) pixels.set([255, 252, 240], (y * width + x) * 3);
			}
		}
		return pixels;
	};
	/** Render the whole dock once per screen frame, so each part knows how far it is from the bottom. */
	const dockFrame = (width: number) => {
		if (frame && frame.width === width) return frame;
		const outputs = dock.map((part) => (original.get(part) as (width: number) => string[])(width));
		const rows = outputs.reduce((sum, lines) => sum + lines.length, 0);
		// One picture for the dock and the painted rows of transcript above it.
		dockRows = rows;
		const pixels = picture(width, rise + rows);
		latest = { width, rows: rise + rows, pixels, overlay, cover, card: cardNow };
		const letters = overlay;
		const painted = new Map<Renderable, string[]>();
		let above = rise;
		outputs.forEach((lines, i) => {
			painted.set(
				dock[i],
				lines.map((line, n) => paintBehind(line, width, pixels, above + n, DOCK_TINT, letters)),
			);
			above += lines.length;
		});
		frame = { width, rows, painted };
		queueMicrotask(() => {
			frame = undefined;
		});
		return frame;
	};

	const wrap = (part: Renderable, render: (width: number, plain: (width: number) => string[]) => string[]) => {
		// An instance property shadows the class method; deleting it restores pi's own render.
		if (Object.hasOwn(part, "render")) delete (part as { render?: unknown }).render;
		const plain = part.render.bind(part);
		original.set(part, plain);
		// Painted only while the transcript is at its end: scrolled up, the editor and footer are plain.
		part.render = (width: number) => (on && bandOpen && !dialogOpen() ? render(width, plain) : plain(width));
		wrapped.push(part);
	};
	for (const part of dock) wrap(part, (width) => dockFrame(width).painted.get(part) ?? []);

	// Fullscreen mode: fold the band away while the transcript is scrolled up. This step of pi's
	// renderer runs once per frame with the transcript's scroll view; it is wrapped to read the
	// scroll position, and its own work (the "jump to latest message" marker) is left alone -
	// except on the start page, where the marker is switched off for that one frame.
	interface ScrollState {
		isFollowingEnd?: boolean;
		scrollTop?: number;
		contentHeight?: number;
		currentViewportHeight?: number;
		scrollTo?(top: number): void;
		scrollToEnd?(): void;
	}
	let transcript: ScrollState | undefined;
	type Compose = (screen: string[], layout: { primaryScrollView?: ScrollState }, width: number) => string[];
	// `scrollToEndIndicator` is the option behind pi's "jump to latest message" marker.
	const renderer = tui as unknown as { compositeScrollToEndIndicator?: Compose; scrollToEndIndicator?: () => string };
	let composeWrapped = false;
	if (typeof renderer.compositeScrollToEndIndicator === "function") {
		if (Object.hasOwn(renderer, "compositeScrollToEndIndicator")) delete renderer.compositeScrollToEndIndicator;
		const compose = (renderer.compositeScrollToEndIndicator as Compose).bind(renderer);
		renderer.compositeScrollToEndIndicator = (screen, layout, width) => {
			const view = layout?.primaryScrollView;
			transcript = view;
			// A new session opens at the top of the header rather than at the end of the startup text.
			// This moves the view exactly once, the first time the text is taller than the window;
			// after that the scroll position is the user's alone.
			if (openAtTop.armed && view && (view.contentHeight ?? 0) > (view.currentViewportHeight ?? 0)) {
				openAtTop.armed = false;
				view.scrollTo?.(0);
			}
			if (on && view) {
				const fromEnd =
					Math.max(0, (view.contentHeight ?? 0) - (view.currentViewportHeight ?? 0)) - (view.scrollTop ?? 0);
				// Folding the band gives its rows back to the transcript, which would land a small scroll
				// right back at the end and reopen it. So it folds only once the scroll is past its own height.
				const open = bandOpen || eclipseStart !== undefined ? !(fromEnd > Math.max(2, bandRows)) : view.isFollowingEnd !== false && fromEnd <= 0;
				if (open !== bandOpen) {
					bandOpen = open;
					tui.requestRender();
				}
			}
			// The start page has no latest message to jump to: the marker would only sit on the header
			// art. It is an option of pi's renderer rather than a drawn string, so it is cleared for this
			// frame and put back. `tui` is a proxy around the renderer: reading gives the option, and
			// assigning is what reaches the renderer's own field. After the first prompt `page` is false
			// and the marker is pi's again.
			const marker = renderer.scrollToEndIndicator;
			let composed: string[];
			if (openAtTop.page && typeof marker === "function") {
				renderer.scrollToEndIndicator = undefined;
				try {
					composed = compose(screen, layout, width);
				} finally {
					renderer.scrollToEndIndicator = marker;
				}
			} else {
				composed = compose(screen, layout, width);
			}
			if (!on || !bandOpen || dockRows === 0 || dialogOpen()) {
				lastScrollTop = -1;
				return composed;
			}
			const dockTop = composed.length - dockRows;
			screenRows = composed.length;
			// Lines that have just scrolled off the top: hand a couple of fragments of each to a devil.
			const now = (performance.now() - started) / 1000;
			const scrollTop = view?.scrollTop ?? -1;
			const gone = lastScrollTop >= 0 ? scrollTop - lastScrollTop : 0;
			if (gone > 0 && gone <= topRows.length) {
				for (let n = 0; n < gone; n++) {
					const found = [...topRows[n].matchAll(/[^\s─│┌┐└┘╭╮╰╯]{3,}(?: [^\s─]{2,}){0,2}/g)];
					for (let k = 0; k < THROW_PER_LINE && found.length > 0 && thrown.length < THROW_MAX; k++) {
						const pick = found.splice(Math.floor(Math.random() * found.length), 1)[0];
						const col = pick.index ?? 0;
						thrown.push({ text: pick[0].slice(0, 22), col, row: n, born: now + n * 0.07 + k * 0.12 });
						devils.push({ col: Math.max(0, col - 2), born: now + n * 0.07 + k * 0.12 });
					}
				}
				tui.requestRender();
			}
			lastScrollTop = scrollTop;
			topRows = composed.slice(0, Math.min(8, dockTop)).map((line) => line.replace(/\x1b(?:\[[0-9;:<=>?]*[ -/]*[@-~]|[\]_PX^][^\x07\x1b]*(?:\x07|\x1b\\))/g, ""));
			// Fragments still above the painting are drawn straight onto the conversation.
			const paintedFrom = dockTop - Math.min(rise, dockTop);
			const air = flying(now, width);
			if (air.size > 0) {
				composed = [...composed];
				for (const [row, letters] of air) {
					if (row < paintedFrom && row < composed.length && !/\x1b_G|\x1b\]1337;/.test(composed[row])) {
						composed[row] = writeLetters(composed[row], width, letters);
					}
				}
			}
			// While the model is working (thinking, using tools) the painting fills the screen to the
			// top. Once the answer itself starts to arrive it sinks, and it is down when the run ends.
			const how = mode();
			const goal = how === "full" || (how === "rise" && working && !answering) ? dockTop : 0;
			riseGoal = Math.max(0, goal);
			if (rise === 0) return composed;
			const painted = Math.min(rise, dockTop);
			if (!(latest && latest.width === width && latest.rows === rise + dockRows)) {
				latest = { width, rows: rise + dockRows, pixels: picture(width, rise + dockRows), overlay, cover, card: cardNow };
			}
			const pixels = latest.pixels;
			const letters = latest.overlay;
			const result = [...composed];
			for (let n = 0; n < painted; n++) {
				const row = dockTop - painted + n;
				if (/\x1b_G|\x1b\]1337;/.test(result[row])) continue; // an inline image
				// Rows a cutscene has taken over show the cutscene alone, for as long as it lasts.
				const at = rise - painted + n;
				// Rows a cutscene has taken over show its black card, the demon and the person only.
				const covered = latest.cover.has(at);
				result[row] = paintBehind(covered ? "" : result[row], width, pixels, at, MESSAGE_TINT, letters, covered ? latest.card : 0);
			}
			return result;
		};
		composeWrapped = true;
	}

	const timer = setInterval(() => {
		if (bandRows !== bandGoal && ++bandTicks >= (bandGoal > bandRows ? BAND_RISE_TICKS : BAND_FALL_TICKS)) {
			bandTicks = 0;
			bandRows += bandGoal > bandRows ? 1 : -1;
			if (on) tui.requestRender();
		}
		if (!composeWrapped || !on || !bandOpen) riseGoal = 0;
		if (dialogOpen()) {
			riseGoal = 0;
			rise = 0;
		}
		if (rise < riseGoal) {
			rise = Math.min(riseGoal, rise + RISE_STEP);
			if (on) tui.requestRender();
		} else if (rise > riseGoal && ++riseTicks >= (working ? RISE_FALL_TICKS : RISE_DROP_TICKS)) {
			riseTicks = 0;
			rise -= 1;
			if (on) tui.requestRender();
		}
		slash?.();
		if (!on) return;
		count();
		const now = (performance.now() - started) / 1000;
		// A person reaching the crater makes it flare, like a thrown line does.
		const leadOf = (demon: (typeof demons)[number]) =>
			demon.cut && sceneRows >= CUT_MIN_ROWS ? CUT_S : closeUp ? CLOSEUP_S : STRIKE_S;
		if (demons.some((demon) => now - demon.born >= leadOf(demon) + demon.life)) craterHot = now;
		demons = demons.filter((demon) => now - demon.born < leadOf(demon) + demon.life);
		if (thrown.some((piece) => now - piece.born >= THROW_S)) craterHot = now;
		thrown = thrown.filter((piece) => now - piece.born < THROW_S);
		devils = devils.filter((devil) => now - devil.born < DEVIL_S);
		if (
			eclipseStart !== undefined ||
			wanted > 0 ||
			demons.length > 0 ||
			CITY_STAGES[0] <= fillNow ||
			thrown.length > 0 ||
			devils.length > 0 ||
			now - craterHot < 0.7 ||
			bats.some((bat) => !Number.isNaN(bat.born))
		)
			tui.requestRender();
	}, SCENE_FRAME_MS);

	return {
		show(next: boolean, nextBand: boolean) {
			if (next === on && nextBand === band) return;
			on = next;
			band = nextBand;
			frame = undefined;
			tui.requestRender();
		},
		followEnd() {
			openAtTop.armed = false;
			openAtTop.page = false; // the start page is over: pi's marker is needed again
			transcript?.scrollToEnd?.();
		},
		bandLines() {
			return on && band && bandOpen && !dialogOpen() ? new Array<string>(bandRows).fill(" ") : [];
		},
		work(active: boolean) {
			if (active && !working) answering = false;
			working = active;
			if (!active) riseGoal = 0;
			if (on) tui.requestRender();
		},
		answer(active: boolean) {
			if (answering === active) return;
			answering = active;
			if (on) tui.requestRender();
		},
		refresh() {
			// A smaller size applies at once rather than sinking down from wherever it was.
			if (mode() === "minimal") rise = 0;
			frame = undefined;
			backdrops.clear();
			if (on) tui.requestRender();
		},
		demon(label: string, kind: DemonKind, strike: Strike, detail = "") {
			if (demons.length >= DAEMON_MAX) return;
			const now = (performance.now() - started) / 1000;
			// Each strikes a moment after the one before, on a rooftop of its own, and takes its own
			// arc over to the crater: some low across the plain, some high through the sky.
			const last = demons.length > 0 ? demons[demons.length - 1].born : 0;
			demons.push({
				label,
				detail,
				kind,
				strike,
				// One cutscene at a time: a tool called while one is playing or waiting gets the quick kill.
				cut: sceneRows >= CUT_MIN_ROWS && !demons.some((other) => other.cut && now - other.born < CUT_S),
				// Up close they take turns, closing up the gap only when many are waiting.
				born: Math.max(now, last + (closeUp ? (last - now > 3 ? 0.4 : 0.9) : 0.22)),
				life: DAEMON_MIN_S + Math.random() * (DAEMON_MAX_S - DAEMON_MIN_S),
				arc: 0.15 + Math.random() ** 1.5 * 0.8,
				roof: Math.random(),
			});
			if (on) tui.requestRender();
		},
		eclipse(active: boolean) {
			if (active === (eclipseStart !== undefined)) return;
			eclipseStart = active ? performance.now() : undefined;
			bandGoal = active ? ECLIPSE_ROWS : 0;
			frame = undefined;
			if (on) tui.requestRender();
		},
		dispose() {
			clearInterval(timer);
			on = false;
			for (const part of wrapped) delete (part as { render?: unknown }).render;
			if (composeWrapped) delete renderer.compositeScrollToEndIndicator;
		},
	};
}

// ── Extension ────────────────────────────────────────────────────────────────
interface HeaderControl {
	busy(): void;
	flip(): void;
	refresh(): void;
	/** What the model is doing with its mind: thinking, answering, or neither. */
	mind(phase: "think" | "answer" | "idle"): void;
	/** The model used a tool: a spark from that tool's sefirah down to Malkuth. */
	act(tool: string): void;
	/** A run is over: the turn is counted, and the tree keeps its light. */
	settle(): void;
}

interface MouseEvent {
	type: "press" | "release" | "move" | "drag" | "click" | "wheel";
	button: "left" | "middle" | "right" | "none";
	x: number;
	y: number;
}

type Motion = "rest" | "landing" | "free" | "drag";

export default function (pi: ExtensionAPI) {
	const machine = readMachine();
	let control: HeaderControl | undefined;
	let enabled = true;
	let backgroundSet = false;
	let scene: Scene | undefined;
	// The tree face's own life, kept across header reinstalls and reset with a new session. The
	// header draws it; the events below feed it (see TreeLife and the tree's section of the docs).
	const life = {
		phase: "idle" as "idle" | "think" | "answer",
		fill: 0, // share of the context window in use
		turns: 0, // finished runs this session
		sparks: [] as Array<{ route: number[]; at: number; ms: number; color: RGB }>,
		seals: [] as number[], // when each tool's spark reached Malkuth
		nextThought: 0,
		sampled: 0,
		tick: 0, // bumped whenever the picture changes, so the drawn tree can be cached
	};
	// The painting's size is a choice that outlives the session; it is kept in its own small file.
	const modeFile = join(getAgentDir(), "sefirot-header.json");
	let sceneMode: SceneMode = "rise";
	try {
		const saved = JSON.parse(readFileSync(modeFile, "utf8")).scene;
		if (SCENE_MODES.includes(saved)) sceneMode = saved;
	} catch {
		// no file yet: the default stands
	}
	// `armed`: open at the top of the header once (set per new session, cleared the moment it is used).
	// `page`: that start page is still showing, so nothing has been sent yet.
	const openAtTop = { armed: false, page: false };
	let spawning = false; // pi has just started: the coin shows the tree whatever theme was saved

	execFile("lspci", { timeout: 3000 }, (error, stdout) => {
		if (error) return;
		machine.gpu = parseGpu(stdout);
		control?.refresh();
	});

	const install = (ctx: ExtensionContext) => {
		if (ctx.mode !== "tui" || !enabled) return;
		ctx.ui.setHeader((tui, theme) => {
			scene?.dispose();
			scene = createScene(tui as unknown as Parameters<typeof createScene>[0], () => {
				try {
					const used = ctx.getContextUsage();
					const tokens = used?.tokens ?? 0;
					const window = used?.contextWindow ?? 0;
					return { tokens, fill: window > 0 ? Math.min(1, tokens / window) : 0 };
				} catch {
					return { tokens: 0, fill: 0 };
				}
			}, openAtTop, () => {
				// "/" followed by the start of a command name, nothing chosen yet.
				let text = "";
				try {
					text = ctx.ui.getEditorText();
				} catch {
					// no editor to ask (a dialog is open): treat as no command
				}
				scene?.eclipse(/^\/[^\s]*$/.test(text));
			}, () => sceneMode);
			ctx.ui.setWidget(SCENE_KEY, () => ({ render: () => scene?.bandLines() ?? [], invalidate() {} }));
			const fullscreen = (tui as unknown as Record<symbol, unknown>)[VIEWPORT_TUI] === true;
			const themeName = () => ctx.ui.theme.name;
			const hasTheme = (name: string) => ctx.ui.getAllThemes().some((t) => t.name === name);
			const startedInHell = themeName() === HELL_THEME;
			// A fresh pi always shows the tree. Later installs in the same run (a new or resumed
			// session, a reload) keep the face the coin was left on.
			const forcedTree = startedInHell && spawning;
			spawning = false;
			// The tree face keeps whatever theme pi was started with.
			const treeTheme = startedInHell ? (hasTheme(TREE_THEME) ? TREE_THEME : "dark") : (themeName() ?? "dark");

			let palette = readPalette(theme);
			const cache = new Map<string, string[]>();
			let info = collectInfo(pi, ctx);

			// angle 0 shows the tree, π the figures; in between the coin is seen partly edge-on.
			let face: 0 | 1 = startedInHell && !forcedTree ? 1 : 0; // the face that is showing
			let angle = face * Math.PI;
			let velocity = 0;
			let target = angle;
			let motion: Motion = "rest";
			let busy = false; // a prompt has been sent: the header has probably scrolled out of view
			let tickTimer: ReturnType<typeof setTimeout> | undefined;
			let lastTick = 0;
			let lastHeight = H;
			let artLeft = -1; // column of the art in the last render, -1 when it is not shown
			let drag: { x: number; angle: number; moved: boolean; samples: Array<[number, number]> } | undefined;

			const sample = createSampler();
			sample(); // first call only records counters; rates need two
			let reading: Reading | undefined;
			let shown: number[] | undefined; // radar shape as drawn, easing toward the reading
			let radarTimer: ReturnType<typeof setTimeout> | undefined;
			let lastSample = 0;

			const art = (): string[] => {
				const cosine = Math.cos(angle);
				const step = Math.round(Math.abs(cosine) * TURN_DETAIL);
				const tree = cosine >= 0;
				// The tree carries the conversation, so its drawing changes with `life.tick`; the figures
				// only turn with the coin.
				const key = tree ? `t${step}:${life.tick}` : `f${step}`;
				let lines = cache.get(key);
				if (!lines) {
					const c = step / TURN_DETAIL;
					lines = gridToLines(
						tree
							? treeGrid(c, { fill: life.fill, turns: life.turns, sparks: life.sparks, seal: sealHeat() })
							: figuresGrid(c, palette),
					);
					if (cache.size > 240) cache.clear();
					cache.set(key, lines);
				}
				return lines;
			};

			// Fullscreen mode draws only the visible rows, so the header may change at any time.
			// Regular mode writes into the terminal's scrollback: there the header may change only
			// while everything rendered still fits on screen.
			const onScreen = () => {
				if (tui.terminal.columns < W + 1) return false;
				if (fullscreen) return true;
				const rendered = (tui as unknown as { previousLines?: string[] }).previousLines?.length;
				return (rendered ?? lastHeight + 12) <= tui.terminal.rows;
			};
			const nearestFace = (a: number) => Math.round(a / Math.PI) * Math.PI;
			const stopTick = () => {
				if (tickTimer) clearTimeout(tickTimer);
				tickTimer = undefined;
			};

			const takeReading = () => {
				const next = sample();
				if (!next) return;
				lastSample = performance.now();
				reading = next;
				shown ??= SPOKES.map(() => 0);
			};
			const stopRadar = () => {
				if (radarTimer) clearTimeout(radarTimer);
				radarTimer = undefined;
			};
			const radarTick = () => {
				radarTimer = undefined;
				if (face !== 1) return;
				// Once a prompt has been sent the header is usually out of view: one plain update a second.
				const frame = busy ? RADAR_SAMPLE_MS : RADAR_FRAME_MS;
				if (onScreen()) {
					if (performance.now() - lastSample >= RADAR_SAMPLE_MS - 20) takeReading();
					if (reading && shown) {
						const goal = SPOKES.map((spoke) => spoke.scale(reading as Reading));
						shown = shown.map((v, i) => (busy ? goal[i] : v + (goal[i] - v) * 0.4));
						tui.requestRender();
					}
				}
				radarTimer = setTimeout(radarTick, frame);
			};

			// The tree's pulse. The timer runs only while the tree is showing, on screen, and
			// something is actually moving, so an idle session costs nothing.
			let lifeTimer: ReturnType<typeof setInterval> | undefined;
			const stopLife = () => {
				if (lifeTimer) clearInterval(lifeTimer);
				lifeTimer = undefined;
			};
			const sampleFill = () => {
				life.sampled = performance.now();
				try {
					const used = ctx.getContextUsage();
					const share = used && used.contextWindow > 0 ? used.tokens / used.contextWindow : 0;
					if (Math.abs(share - life.fill) > 0.004) {
						life.fill = Math.max(0, Math.min(1, share));
						life.tick++;
						publish();
					}
				} catch {
					// no session to ask (shutting down, or a dialog): keep the last reading
				}
			};
			const sealHeat = () => {
				const now = performance.now();
				let heat = 0;
				for (const born of life.seals) heat = Math.max(heat, 1 - (now - born) / (SEAL_S * 1000));
				return heat;
			};
			function lifeTick() {
				// Sparks keep their timing whether or not the tree is on screen (a header that has scrolled
				// away must not pile them up); only the drawing waits for it.
				const awake = face === 0 && onScreen();
				const now = performance.now();
				if (awake && now - life.sampled > FILL_SAMPLE_MS) sampleFill();
				let moving = false;
				// A thought every so often while the model is thinking or answering.
				if (awake && life.phase !== "idle" && now >= life.nextThought) {
					const routes = THOUGHT_ROUTES[life.phase];
					const route = routes[Math.floor(Math.random() * routes.length)];
					life.sparks.push({ route, at: 0, ms: THOUGHT_S * 1000, color: life.phase === "think" ? THOUGHT_INK : ANSWER_INK });
					if (life.sparks.length > 16) life.sparks.shift();
					life.nextThought = now + THOUGHT_EVERY * (0.6 + Math.random() * 0.9);
					moving = true;
				}
				if (life.sparks.length > 0) moving = true;
				for (const spark of life.sparks) spark.at += TREE_FRAME_MS / Math.max(1, spark.ms);
				const flying = life.sparks.filter((spark) => spark.at < 1);
				if (flying.length !== life.sparks.length) moving = true;
				life.sparks = flying;
				const warm = life.seals.filter((born) => now - born < SEAL_S * 1000);
				if (warm.length > 0) moving = true;
				life.seals = warm;
				if (moving && awake) {
					life.tick++;
					tui.requestRender();
				}
				if (life.phase === "idle" && life.sparks.length === 0 && life.seals.length === 0) stopLife();
			}
			const wake = () => {
				if (!lifeTimer) lifeTimer = setInterval(lifeTick, TREE_FRAME_MS);
			};

			const setBackground = (on: boolean) => {
				if (!HELL_BACKGROUND || on === backgroundSet) return;
				tui.terminal.write(on ? `\x1b]11;${HELL_BACKGROUND}\x07` : "\x1b]111\x07");
				backgroundSet = on;
			};
			// The figures theme, and any theme while the coin turns, is applied as a loaded object,
			// which pi does not save. Only the tree's theme is written to the settings, so the next
			// pi starts on the tree.
			const loaded = new Map<string, Theme | undefined>();
			const loadTheme = (name: string) => {
				if (!loaded.has(name)) loaded.set(name, ctx.ui.getTheme(name));
				return loaded.get(name);
			};
			let saved = themeName();
			/** Make the theme, the panel and the background follow the face that is showing. */
			const applyFace = (atRest: boolean) => {
				const wanted = face === 1 ? HELL_THEME : treeTheme;
				if (atRest && face === 0) {
					if ((saved !== wanted || themeName() !== wanted) && hasTheme(wanted)) {
						ctx.ui.setTheme(wanted);
						saved = wanted;
					}
				} else if (themeName() !== wanted) {
					const next = loadTheme(wanted);
					if (next) ctx.ui.setTheme(next);
				}
				setBackground(face === 1);
				// The band changes the layout, so it opens and closes only when the coin has come to rest.
				scene?.show(face === 1, face === 1 && atRest);
				if (face !== 1) {
					stopRadar();
					wake(); // the tree face keeps its own light moving
					return;
				}
				stopLife();
				if (!radarTimer) {
					takeReading();
					radarTimer = setTimeout(radarTick, RADAR_FRAME_MS);
				}
			};
			/** Called whenever the angle changes: switch sides the moment the coin passes edge-on. */
			const follow = () => {
				const showing = Math.cos(angle) >= 0 ? 0 : 1;
				if (showing === face) return;
				face = showing;
				applyFace(false);
			};
			/** Come to rest exactly on a face. */
			const land = (at: number) => {
				face = (((Math.round(at / Math.PI) % 2) + 2) % 2) as 0 | 1;
				angle = face * Math.PI;
				velocity = 0;
				motion = "rest";
				drag = undefined;
				stopTick();
				applyFace(true);
				tui.requestRender();
			};
			const tick = () => {
				tickTimer = undefined;
				const now = performance.now();
				const dt = Math.min(0.1, (now - lastTick) / 1000);
				lastTick = now;
				if (!onScreen()) return land(motion === "landing" ? target : nearestFace(angle));
				if (motion === "free") {
					angle += velocity * dt;
					velocity *= Math.exp(-FRICTION * dt);
					if (Math.abs(velocity) < LAND_SPEED) {
						const forward = velocity >= 0;
						target = (forward ? Math.ceil(angle / Math.PI) : Math.floor(angle / Math.PI)) * Math.PI;
						velocity = LAND_SPEED;
						motion = "landing";
					}
				} else if (motion === "landing") {
					const direction = target >= angle ? 1 : -1;
					angle += direction * velocity * dt;
					if ((target - angle) * direction <= 0) return land(target);
				} else {
					return;
				}
				follow();
				tui.requestRender();
				tickTimer = setTimeout(tick, FRAME_MS);
			};
			const startTick = () => {
				if (tickTimer) return;
				lastTick = performance.now();
				tickTimer = setTimeout(tick, FRAME_MS);
			};
			const flip = (direction: number) => {
				target = nearestFace(angle) + direction * Math.PI;
				if (!onScreen()) return land(target);
				velocity = FLIP_SPEED;
				motion = "landing";
				startTick();
			};
			if (face === 1 || forcedTree) applyFace(true);

			const radarColors = (): RadarColors => {
				const read = (name: "text" | "muted", fallback: RGB) => {
					try {
						return ansiToRgb(ctx.ui.theme.getFgAnsi(name)) ?? fallback;
					} catch {
						return fallback;
					}
				};
				return {
					core: [140, 22, 34],
					body: [255, 64, 48],
					rim: [255, 206, 96],
					name: read("muted", palette.dim),
					value: read("text", IVORY),
					hint: palette.dim,
				};
			};

			// The version line: the logo and version on the left, the selected model filling the
			// right, so on this face the model is still there to be seen.
			const titleLine = (width: number): PanelLine => {
				const head: PanelLine = [["title", "π  pi"], ["dim", `  v${VERSION}`]];
				const used = head.reduce((n, [, text]) => n + [...text].length, 0);
				const room = width - used - 2;
				if (!info.model || room < 6) return head;
				const model = fitSegments([["accent", info.model]], room);
				const taken = model.reduce((n, [, text]) => n + [...text].length, 0);
				return [...head, ["dim", " ".repeat(width - used - taken)], ...model];
			};
			const radar = (width: number): string[] | undefined => {
				if (face !== 1 || !reading || !shown) return undefined;
				const labels = SPOKES.map((spoke) => ({ name: spoke.name, value: spoke.value(reading as Reading) }));
				const chart = radarLines(width, shown, labels, radarColors(), fullscreen);
				if (chart) {
					// The same title and rule as the tree face, on the same rows.
					chart[TITLE_ROW] = styled(ctx.ui.theme, titleLine(width));
					chart[TITLE_ROW + 1] = styled(ctx.ui.theme, [["dim", "─".repeat(width)]]);
				}
				return chart;
			};
			const readingLines = (width: number): PanelLine[] => {
				if (face !== 1 || !reading) return compactLines(info, machine, width);
				const r = reading;
				const cell = (i: number): Segment[] => [
					["dim", `${SPOKES[i].name} `],
					["text", SPOKES[i].value(r).padEnd(14)],
				];
				return [
					[...cell(0), ...cell(1), ...cell(5)],
					[...cell(3), ...cell(2), ...cell(4)],
				].map((line) => fitSegments(line, width));
			};

			// The tree lives at the top of the transcript, which scrolls away as soon as the reply grows.
			// So its state is echoed once in the footer, where the user is: scroll up (ctrl+home) to watch
			// the tree itself.
			const publish = () => {
				try {
					const phase = life.phase === "think" ? "thinking" : life.phase === "answer" ? "answering" : "";
					const pct = life.fill < 0.1 ? (life.fill * 100).toFixed(1) : String(Math.round(life.fill * 100));
					const text = phase ? `⣿ ${phase} · ${pct}%` : "";
					ctx.ui.setStatus("sefirot-life", text || undefined);
				} catch {
					// no footer to write to
				}
			};
			const self: HeaderControl = {
				busy() {
					busy = true;
					if (!fullscreen && motion !== "rest") land(motion === "landing" ? target : nearestFace(angle));
				},
				flip() {
					if (motion === "drag") return;
					flip(1);
				},
				refresh() {
					if (!onScreen()) return;
					info = collectInfo(pi, ctx);
					tui.requestRender();
				},
				mind(phase) {
					if (life.phase === phase) return;
					life.phase = phase;
					life.nextThought = 0;
					if (phase !== "idle") wake();
					publish();
					life.tick++;
					tui.requestRender();
				},
				act(tool) {
					const { strike, kind } = demonFor(tool);
					life.sparks.push({ route: TOOL_ROUTES[strike], at: 0, ms: TOOL_S * 1000, color: DAEMON_COLOR[kind] });
					life.seals.push(performance.now());
					life.tick++;
					wake();
					tui.requestRender();
				},
				settle() {
					life.phase = "idle";
					life.turns++;
					// One last, slower thought down the middle pillar: the turn is over and the tree keeps it.
					life.sparks.push({ route: THOUGHT_ROUTES.answer[0], at: 0, ms: SETTLE_S * 1000, color: SETTLE_INK });
					publish();
					life.tick++;
					wake();
					tui.requestRender();
				},
			};
			control = self;

			// A resumed session already has light in it: read the context once, and start the pulse if
			// there is anything to show. (A fresh one is dark and still.)
			sampleFill();
			if (life.turns > 0 || life.sparks.length > 0 || life.seals.length > 0 || life.fill > 0) wake();

			return {
				render(width: number): string[] {
					const out: string[] = [];
					artLeft = -1;
					if (width < W + 1) {
						for (const line of readingLines(Math.max(1, width - 1))) out.push(` ${styled(ctx.ui.theme, line)}`);
					} else {
						const lines = art();
						const panelWidth = Math.min(PANEL_MAX, width - W - GAP - 2);
						if (panelWidth >= PANEL_MIN) {
							artLeft = 1;
							const chart = radar(panelWidth);
							if (chart) {
								for (let row = 0; row < H; row++) {
									out.push(` ${lines[row]}${chart[row] ? " ".repeat(GAP) + chart[row] : ""}`);
								}
							} else {
								const panel =
									face === 1 && reading
										? readingLines(panelWidth)
										: panelLines(info, machine, panelWidth, fullscreen);
								const top = face === 1 ? Math.max(0, Math.floor((H - panel.length) / 2)) : TITLE_ROW;
								for (let row = 0; row < H; row++) {
									const line: PanelLine | undefined =
										face === 0 && fullscreen && row === HINT_ROW ? [["dim", HINT]] : panel[row - top];
									out.push(
										` ${lines[row]}${line && line.length > 0 ? " ".repeat(GAP) + styled(ctx.ui.theme, line) : ""}`,
									);
								}
							}
						} else {
							artLeft = Math.max(1, Math.floor((width - W) / 2));
							const pad = " ".repeat(artLeft);
							for (const line of lines) out.push(pad + line);
							out.push("");
							for (const line of readingLines(width - 2)) out.push(` ${styled(ctx.ui.theme, line)}`);
						}
					}
					lastHeight = out.length;
					return out;
				},
				/** Fullscreen mode only: click to flip the coin, drag to turn it by hand and throw it. */
				handleMouse(event: MouseEvent) {
					if (event.type === "press") {
						const onArt = artLeft >= 0 && event.y < H && event.x >= artLeft && event.x < artLeft + W;
						if (!onArt || event.button !== "left") return undefined;
						stopTick();
						motion = "drag";
						drag = { x: event.x, angle, moved: false, samples: [[performance.now(), angle]] };
						return { capture: true, render: false };
					}
					if (!drag) return undefined;
					if (event.type === "drag") {
						if (event.x !== drag.x) drag.moved = true;
						angle = drag.angle + (event.x - drag.x) * DRAG_RADIANS;
						follow();
						drag.samples.push([performance.now(), angle]);
						if (drag.samples.length > 8) drag.samples.shift();
						return { handled: true, render: true };
					}
					if (event.type === "release") {
						const moved = drag.moved;
						const samples = drag.samples;
						drag = undefined;
						if (!moved) {
							// A plain click turns it over once, away from the side that was pressed.
							flip(event.x - artLeft >= AXIS ? 1 : -1);
							return { handled: true, render: true };
						}
						// Throw it with the speed of the last tenth of a second of the drag.
						const now = performance.now();
						const from = samples.find(([time]) => now - time <= 120) ?? [now, angle];
						const seconds = (now - from[0]) / 1000;
						velocity = seconds > 0.01 ? (angle - from[1]) / seconds : 0;
						velocity = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, velocity));
						if (Math.abs(velocity) < LAND_SPEED) {
							target = nearestFace(angle);
							velocity = LAND_SPEED;
							motion = "landing";
						} else {
							motion = "free";
						}
						startTick();
						return { handled: true, render: true };
					}
					return undefined;
				},
				invalidate() {
					palette = readPalette(ctx.ui.theme);
					cache.clear();
				},
				dispose() {
					stopTick();
					stopRadar();
					stopLife();
					try {
						ctx.ui.setStatus("sefirot-life", undefined);
					} catch {
						// nothing to clear
					}
					if (control === self) control = undefined;
				},
			};
		});
	};

	pi.on("session_start", async (event, ctx) => {
		openAtTop.armed = (event.reason === "startup" || event.reason === "new") && !((ctx.getContextUsage()?.tokens ?? 0) > 0);
		openAtTop.page = openAtTop.armed;
		// A new session starts with a dark, still tree; the context is read again by the header.
		life.phase = "idle";
		life.fill = 0;
		life.turns = 0;
		life.sparks = [];
		life.seals = [];
		life.nextThought = 0;
		life.sampled = 0;
		life.tick++;
		spawning = event.reason === "startup";
		install(ctx);
	});

	// From here on the header scrolls away: the radar slows to one update a second.
	pi.on("before_agent_start", async (event) => {
		control?.busy();
		control?.mind("think");
		scene?.followEnd();
		scene?.work(true);
	});
	pi.on("agent_start", async () => {
		control?.busy();
		control?.mind("think");
		scene?.followEnd();
		scene?.work(true);
	});
	pi.on("message_update", async (event) => {
		const kind = event.assistantMessageEvent?.type;
		// The painting starts to sink when the answer's own text arrives, and rises again if the
		// model goes back to thinking. The tree's thoughts follow the same two phases.
		if (kind === "text_start" || kind === "text_delta") {
			scene?.answer(true);
			control?.mind("answer");
		} else if (kind === "thinking_start" || kind === "thinking_delta") {
			scene?.answer(false);
			control?.mind("think");
		}
	});
	// For each tool the model uses, a devil takes someone from the city, tagged with the tool's name.
	pi.on("tool_execution_start", async (event) => {
		const { label, kind, strike } = demonFor(event.toolName);
		// What it is working on, for the cutscene's caption: a file, a command, a pattern.
		const args = (event.args ?? {}) as Record<string, unknown>;
		const what = [args.path, args.file_path, args.command, args.pattern, args.query, args.url].find((v) => typeof v === "string");
		const detail = String(what ?? "").replace(/\s+/g, " ").trim();
		scene?.demon(label, kind, strike, detail.length > 60 ? `${detail.slice(0, 59)}…` : detail);
		scene?.answer(false); // using a tool is work: back up to the top
		control?.act(event.toolName); // and a spark runs down the tree to the world
	});
	pi.on("agent_end", async () => {
		scene?.work(false);
		control?.settle();
	});
	pi.on("user_bash", async () => {
		control?.busy();
		control?.mind("think");
		scene?.followEnd();
	});

	pi.on("model_select", async () => control?.refresh());
	pi.on("thinking_level_select", async () => control?.refresh());

	pi.on("session_shutdown", async () => {
		if (backgroundSet) process.stdout.write("\x1b]111\x07");
		backgroundSet = false;
		scene?.dispose();
		scene = undefined;
	});

	pi.registerCommand("sefirot", {
		description: "Flip the header coin: Tree of Life and its theme, or the figures and the hell theme",
		handler: async (_args, ctx) => {
			if (!control) {
				enabled = true;
				install(ctx);
				return;
			}
			control.flip();
		},
	});

	pi.registerCommand("hell", {
		description: "Size of the figures-face painting: minimal, rise or full (no argument: next one)",
		handler: async (args, ctx) => {
			const wanted = String(args ?? "").trim().toLowerCase();
			if (wanted && !SCENE_MODES.includes(wanted as SceneMode)) {
				ctx.ui.notify(`Unknown size "${wanted}". Use minimal, rise or full.`, "warning");
				return;
			}
			sceneMode = wanted ? (wanted as SceneMode) : SCENE_MODES[(SCENE_MODES.indexOf(sceneMode) + 1) % SCENE_MODES.length];
			try {
				writeFileSync(modeFile, `${JSON.stringify({ scene: sceneMode }, null, 2)}\n`);
			} catch {
				// the choice still holds for this session
			}
			scene?.refresh();
			const what = {
				minimal: "only behind the chat bar",
				rise: "rises while a prompt is answered",
				full: "fills the whole conversation",
			}[sceneMode];
			ctx.ui.notify(`Painting: ${sceneMode} (${what}). It shows on the figures face.`, "info");
		},
	});

	pi.registerCommand("builtin-header", {
		description: "Restore the built-in header",
		handler: async (_args, ctx) => {
			enabled = false;
			ctx.ui.setHeader(undefined);
			ctx.ui.setWidget(SCENE_KEY, undefined);
			scene?.dispose();
			scene = undefined;
		},
	});
}

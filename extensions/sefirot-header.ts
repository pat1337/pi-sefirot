/**
 * Sefirot header
 *
 * Replaces the startup logo with a coin: the Tree of Life on one face, two horned
 * figures on the other.
 *
 *   Tree face     info panel (model, hardware, tools, extensions), the theme you chose
 *   Figures face  live six-point shape of the machine's load (CPU, memory, network, disk),
 *                 the "hell" theme
 *
 * On the figures face a painting of a volcano at dusk sits behind the editor and the footer.
 * When a prompt is sent it rises behind the conversation up to the prompt's own line, stays
 * there through the thinking and the answer, then sinks back (`/hell` changes this). Bats
 * follow the conversation: a steady stream that grows with the tokens used, none before the
 * first prompt, and groups as the model thinks. Daemons follow its actions: a tagged streak
 * of text is fired out of the cave for every tool it uses. Lines that scroll off the top of
 * the screen are hurled into the crater by devils (nothing is lost: the transcript has only
 * scrolled). While a slash command is being typed the sky rises and a solar eclipse plays.
 *
 * A new session opens scrolled to the top of the header (fullscreen mode), and goes back to
 * following the newest message when the first prompt is sent.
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
import { cpus, homedir, release, totalmem, type } from "node:os";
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
function treeGrid(c: number): Grid {
	const grid = newGrid();
	const light = 0.4 + 0.6 * c;
	const x = (s: Sefirah) => AXIS + s.dx * c;

	// Each path runs from the color of one sefirah to the color of the other.
	const dots = new Uint8Array(DW * DH);
	const tint = new Float32Array(W * H * 4); // summed r, g, b and sample count per cell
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
			if (px < 0 || px >= DW || py < 0 || py >= DH) continue;
			dots[py * DW + px] = 1;
			const color = mix(from.color, to.color, i / steps);
			const cell = ((py >> 2) * W + (px >> 1)) * 4;
			tint[cell] += color[0];
			tint[cell + 1] += color[1];
			tint[cell + 2] += color[2];
			tint[cell + 3] += 1;
		}
	}
	dotsToGrid(dots, grid, (row, col) => {
		const cell = (row * W + col) * 4;
		const n = tint[cell + 3] || 1;
		return shade([tint[cell] / n, tint[cell + 1] / n, tint[cell + 2] / n], light * PATH_LIGHT);
	});

	const dim = shade(ASH, light);
	const ivory = shade(IVORY, light);
	for (const s of SEFIROT) {
		const center = x(s) + 0.5;
		const bright = shade(s.color, light);
		const soft = shade(s.second ?? mix(s.color, ASH, 0.35), light);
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
	down: number; // bytes/s
	up: number;
	read: number;
	write: number;
}

/** Returns a function that reads /proc and reports rates since its previous call (Linux only). */
function createSampler(): () => Reading | undefined {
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
const SPOKES: Spoke[] = [
	{ name: "CPU", value: (r) => `${Math.round(r.cpu * 100)}%`, scale: (r) => r.cpu },
	{ name: "NET ↓", value: (r) => `${formatBytes(r.down)}/s`, scale: (r) => rateScale(r.down, NET_CEILING) },
	{ name: "NET ↑", value: (r) => `${formatBytes(r.up)}/s`, scale: (r) => rateScale(r.up, NET_CEILING) },
	{
		name: "MEM",
		value: (r) => `${(r.memUsed / 2 ** 30).toFixed(1)} / ${Math.round(r.memTotal / 2 ** 30)} GB`,
		scale: (r) => (r.memTotal > 0 ? r.memUsed / r.memTotal : 0),
	},
	{ name: "DISK W", value: (r) => `${formatBytes(r.write)}/s`, scale: (r) => rateScale(r.write, DISK_CEILING) },
	{ name: "DISK R", value: (r) => `${formatBytes(r.read)}/s`, scale: (r) => rateScale(r.read, DISK_CEILING) },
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
// behind the editor and the footer, which keep their own text and layout. When a prompt is
// sent it rises behind the conversation, up to the line of the prompt itself, and stays behind
// the thinking and the answer as they arrive; when the answer is complete it sinks back down
// to the editor, the bats with it. Bats also leave the cave in groups as the model thinks.
// The mountain is a volcano that always fits the picture: a low cone at rest, full height
// when risen. Lines that scroll off the top of the screen are thrown into its crater by
// devils, and each tool the model uses fires a tagged daemon out of the cave. A cliff with a cave, a dusk sky and a moon, drawn as half-block pixels, two per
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
const RISE_MAX = 18; // rows the painting may climb above the editor, if the prompt is further up than that
const RISE_STEP = 2; // rows per frame on the way up
const RISE_FALL_TICKS = 3; // frames per row on the way down: about a third of a second each
const FLOCK_EVERY = 500; // characters of thinking per group of bats
const FLOCK_SIZE: Record<string, number> = { off: 0, minimal: 2, low: 3, medium: 5, high: 7, xhigh: 9, max: 12 };
const FLOCK_MAX = 90; // bats in the air from groups at once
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
const BAT_MAX = 60;
const BAT_CYCLE_S = 9; // seconds from the cave mouth to the right edge
const TOKENS_PER_BAT_SQUARED = 400; // bats = sqrt(tokens / this): 2 at 1.6k, 16 at 100k, 50 at 1M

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
function paintBackdrop(width: number, height: number, withMoon: boolean, maxPeak = MOUNTAIN_PX): Backdrop {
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
	const moonUp = Math.max(4, Math.min(17, horizon - 4));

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
): string {
	const y = Math.max(0, row) * 2;
	let tint: RGB | undefined; // a background color the line set itself: the painting is seen through it
	const at = (x: number, py: number): RGB => {
		const i = (py * width + Math.min(width - 1, x)) * 3;
		const pixel: RGB = [pixels[i], pixels[i + 1], pixels[i + 2]];
		return tint && blockTint > 0 ? mix(pixel, tint, blockTint) : pixel;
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

// Tool daemons: for every tool the model uses, a tagged streak of text is fired out of the
// cave and across the picture, trailing a few flickering hex bytes.
type DemonKind = "read" | "write" | "act";
const DAEMON_COLOR: Record<DemonKind, RGB> = {
	read: [255, 170, 60],
	write: [255, 236, 120],
	act: [255, 250, 235],
};
const DAEMON_MIN_S = 1.3; // seconds from the cave to the right edge, fastest and slowest
const DAEMON_MAX_S = 2.4;
const DAEMON_MAX = 30;

function demonFor(tool: string): { label: string; kind: DemonKind } {
	const name = tool.toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 10) || "tool";
	if (/^(read|grep|find|ls|glob|search)/.test(name)) return { label: name, kind: "read" };
	if (/^(write|edit|patch)/.test(name)) return { label: name, kind: "write" };
	return { label: name === "bash" ? "exec" : name, kind: "act" };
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
	/** A prompt was sent (the painting rises to it) or its answer is complete (it sinks back). */
	work(active: boolean, prompt?: string): void;
	/** Send a group of bats out of the cave together. */
	flock(size: number): void;
	/** The size setting changed: redraw. */
	refresh(): void;
	/** Fire a tool daemon out of the cave (the model used a tool). */
	demon(label: string, kind: DemonKind): void;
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
	tokens: () => number,
	openAtTop: { armed: boolean },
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
	let promptKey = ""; // how its first line starts, to find it on screen
	let rise = 0; // rows of transcript above the dock that are painted now
	let riseGoal = 0;
	let riseTicks = 0;
	let dockRows = 0; // height of the dock in the last frame
	let latest: { width: number; rows: number; pixels: Uint8Array; overlay: Overlay } | undefined; // the picture last drawn
	let overlay: Overlay = new Map(); // the flying words of the picture being drawn
	let flocks: Bat[] = []; // bats sent out in groups; each crosses once
	let demons: Array<{ label: string; kind: DemonKind; born: number; life: number; arc: number; wave: number }> = [];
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
		const used = tokens();
		wanted = used > 0 ? Math.max(1, Math.min(BAT_MAX, Math.round(Math.sqrt(used / TOKENS_PER_BAT_SQUARED)))) : 0;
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
		const key = `${width}x${rows}${moon ? "m" : ""}${full ? "f" : ""}`;
		let backdrop = backdrops.get(key);
		if (!backdrop) {
			if (backdrops.size > 40) backdrops.clear();
			// Filling the screen, the volcano may stand taller: up to two fifths of the picture.
			backdrop = paintBackdrop(width, rows * 2, moon, full ? Math.max(MOUNTAIN_PX, Math.round(rows * 2 * 0.4)) : MOUNTAIN_PX);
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
		[...bats, ...flocks].forEach((bat, i) => {
			if (Number.isNaN(bat.born) || now < bat.born) return;
			const p = i < bats.length ? ((now - bat.born) * bat.speed) % 1 : (now - bat.born) * bat.speed;
			if (p >= 1) return; // a group's bat has left the picture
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
		// Tool daemons: tagged streaks fired from the cave, each on its own arc.
		for (const demon of demons) {
			const u = (now - demon.born) / demon.life;
			if (u < 0 || u >= 1) continue;
			const x = scene.mouthX + u ** 0.85 * (width - scene.mouthX + 16);
			const room = Math.max(0, scene.mouthY - 2); // sky above the cave mouth
			const y = scene.mouthY - Math.sin(Math.PI * u) * demon.arc * room + Math.sin(u * 9 + demon.wave) * 1.2;
			const row = Math.max(0, Math.min(rows - 1, Math.floor(y / 2)));
			// "3f a9 c0 read▸": the bytes flicker, darkest furthest back.
			const bytes = [0, 1, 2].map((i) => Math.floor(noise(Math.floor(now * 14) + i * 7.3 + demon.wave) * 256).toString(16).padStart(2, "0"));
			const trail = `${bytes.join(" ")} `;
			const text = `${trail}${demon.label}▸`;
			const start = Math.round(x) - text.length;
			[...text].forEach((ch, i) => {
				const col = start + i;
				if (ch === " " || col < 0 || col >= width) return;
				const color = i < trail.length ? mix([70, 16, 22], [214, 64, 40], i / trail.length) : DAEMON_COLOR[demon.kind];
				overlay.set(row * width + col, [ch, color]);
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
		latest = { width, rows: rise + rows, pixels, overlay };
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
	// renderer runs once per frame with the transcript's scroll view; it is wrapped only to read
	// the scroll position, and its own work (the "jump to latest message" marker) is untouched.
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
	const renderer = tui as unknown as { compositeScrollToEndIndicator?: Compose };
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
			let composed = compose(screen, layout, width);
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
			// While a prompt is being answered, climb to the line it sits on (and the blank line above it).
			let goal = 0;
			const how = mode();
			if (how === "full") {
				goal = dockTop; // the whole conversation, always
			} else if (how === "rise" && working) {
				goal = RISE_MAX;
				if (promptKey) {
					for (let row = dockTop - 1; row >= Math.max(0, dockTop - RISE_MAX); row--) {
						const text = composed[row].replace(/\x1b\[[0-9;]*m/g, "").trim();
						if (text.startsWith(promptKey)) {
							goal = dockTop - row + 1;
							break;
						}
					}
				}
			}
			riseGoal = Math.max(0, Math.min(goal, how === "full" ? dockTop : RISE_MAX, dockTop));
			if (rise === 0) return composed;
			const painted = Math.min(rise, dockTop);
			if (!(latest && latest.width === width && latest.rows === rise + dockRows)) {
				latest = { width, rows: rise + dockRows, pixels: picture(width, rise + dockRows), overlay };
			}
			const pixels = latest.pixels;
			const letters = latest.overlay;
			const result = [...composed];
			for (let n = 0; n < painted; n++) {
				const row = dockTop - painted + n;
				if (/\x1b_G|\x1b\]1337;/.test(result[row])) continue; // an inline image
				result[row] = paintBehind(result[row], width, pixels, rise - painted + n, MESSAGE_TINT, letters);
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
		} else if (rise > riseGoal && ++riseTicks >= RISE_FALL_TICKS) {
			riseTicks = 0;
			rise -= 1;
			if (on) tui.requestRender();
		}
		slash?.();
		if (!on) return;
		count();
		const now = (performance.now() - started) / 1000;
		flocks = flocks.filter((bat) => (now - bat.born) * bat.speed < 1);
		demons = demons.filter((demon) => now - demon.born < demon.life);
		if (thrown.some((piece) => now - piece.born >= THROW_S)) craterHot = now;
		thrown = thrown.filter((piece) => now - piece.born < THROW_S);
		devils = devils.filter((devil) => now - devil.born < DEVIL_S);
		if (
			eclipseStart !== undefined ||
			wanted > 0 ||
			flocks.length > 0 ||
			demons.length > 0 ||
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
			transcript?.scrollToEnd?.();
		},
		bandLines() {
			return on && band && bandOpen && !dialogOpen() ? new Array<string>(bandRows).fill(" ") : [];
		},
		work(active: boolean, prompt?: string) {
			working = active;
			if (prompt !== undefined) promptKey = (prompt.trim().split("\n")[0] ?? "").trim().slice(0, 24);
			if (!active) riseGoal = 0;
			if (on) tui.requestRender();
		},
		refresh() {
			// A smaller size applies at once rather than sinking down from wherever it was.
			if (mode() === "minimal") rise = 0;
			else if (mode() === "rise") rise = Math.min(rise, RISE_MAX);
			frame = undefined;
			backdrops.clear();
			if (on) tui.requestRender();
		},
		demon(label: string, kind: DemonKind) {
			if (demons.length >= DAEMON_MAX) return;
			const now = (performance.now() - started) / 1000;
			// Each sets out a moment after the one before, on its own arc: some skim the ground, some go high.
			const last = demons.length > 0 ? demons[demons.length - 1].born : 0;
			demons.push({
				label,
				kind,
				born: Math.max(now, last + 0.18),
				life: DAEMON_MIN_S + Math.random() * (DAEMON_MAX_S - DAEMON_MIN_S),
				arc: Math.random() ** 1.5 * 0.95,
				wave: Math.random() * 100,
			});
			if (on) tui.requestRender();
		},
		flock(size: number) {
			// A group flies together: one speed and height for all, a little scatter in each.
			const now = (performance.now() - started) / 1000;
			const speed = (0.9 + Math.random() * 0.5) / BAT_CYCLE_S;
			const lift = 0.3 + Math.random() * 0.7;
			const phase = Math.random() * Math.PI * 2;
			for (let i = 0; i < size && flocks.length < FLOCK_MAX; i++) {
				flocks.push({
					speed: speed * (0.97 + Math.random() * 0.06),
					phase: phase + Math.random() * 0.8,
					lift: Math.min(1, lift + (Math.random() - 0.5) * 0.18),
					big: i % 3 === 0,
					born: now + Math.random() * 0.5,
				});
			}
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
	// The painting's size is a choice that outlives the session; it is kept in its own small file.
	const modeFile = join(getAgentDir(), "sefirot-header.json");
	let sceneMode: SceneMode = "rise";
	try {
		const saved = JSON.parse(readFileSync(modeFile, "utf8")).scene;
		if (SCENE_MODES.includes(saved)) sceneMode = saved;
	} catch {
		// no file yet: the default stands
	}
	const openAtTop = { armed: false }; // set once per new session, cleared the moment it is used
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
					return ctx.getContextUsage()?.tokens ?? 0;
				} catch {
					return 0;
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
				const key = `${tree ? "t" : "f"}${step}`;
				let lines = cache.get(key);
				if (!lines) {
					const c = step / TURN_DETAIL;
					lines = gridToLines(tree ? treeGrid(c) : figuresGrid(c, palette));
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
				if (face !== 1) return stopRadar();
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
			const radar = (width: number): string[] | undefined => {
				if (face !== 1 || !reading || !shown) return undefined;
				const labels = SPOKES.map((spoke) => ({ name: spoke.name, value: spoke.value(reading as Reading) }));
				const chart = radarLines(width, shown, labels, radarColors(), fullscreen);
				if (chart) {
					// The same title and rule as the tree face, on the same rows.
					chart[TITLE_ROW] = styled(ctx.ui.theme, [["title", "π  pi"], ["dim", `  v${VERSION}`]]);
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
			};
			control = self;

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
					if (control === self) control = undefined;
				},
			};
		});
	};

	pi.on("session_start", async (event, ctx) => {
		openAtTop.armed = (event.reason === "startup" || event.reason === "new") && !((ctx.getContextUsage()?.tokens ?? 0) > 0);
		spawning = event.reason === "startup";
		install(ctx);
	});

	// From here on the header scrolls away: the radar slows to one update a second.
	pi.on("before_agent_start", async (event) => {
		control?.busy();
		scene?.followEnd();
		scene?.work(true, "prompt" in event ? event.prompt : "");
	});
	pi.on("agent_start", async () => {
		control?.busy();
		scene?.followEnd();
		scene?.work(true);
	});
	// Bats leave in groups as the model thinks: one group when a stretch of thinking starts and
	// another for every FLOCK_EVERY characters of it, each sized by the thinking level.
	let thought = 0;
	pi.on("message_update", async (event) => {
		const update = event.assistantMessageEvent;
		if (update?.type !== "thinking_start" && update?.type !== "thinking_delta") return;
		const size = FLOCK_SIZE[String(pi.getThinkingLevel())] ?? 5;
		if (update.type === "thinking_start") {
			thought = 0;
			scene?.flock(size);
			return;
		}
		thought += update.delta?.length ?? 0;
		if (thought >= FLOCK_EVERY) {
			thought -= FLOCK_EVERY;
			scene?.flock(size);
		}
	});
	// A daemon is fired from the cave for each tool the model uses, tagged with the tool's name.
	pi.on("tool_execution_start", async (event) => {
		const { label, kind } = demonFor(event.toolName);
		scene?.demon(label, kind);
	});
	pi.on("agent_end", async () => scene?.work(false));
	pi.on("user_bash", async () => {
		control?.busy();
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

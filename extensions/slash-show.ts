/**
 * Slash show
 *
 * While the list of slash commands is open, an animation plays to the right of it: a total
 * solar eclipse; a beating heart while the `model` command is highlighted or `/model` has
 * been typed; a fractal tree that grows and sways for `tree`; and for `thinking` a small show
 * that shuffles through its set every few seconds, and whenever the highlight moves from one
 * thinking level to another — bouncing balls (more of them and faster the higher the
 * thinking level in use or highlighted), a flight over a gridded landscape and a puzzle cube
 * in ASCII, a Klein bottle in dense ASCII and a double helix in ASCII. (Choosing `/thinking`
 * opens its dialog, where thinking-show.ts plays a coloured set.) The pictures are exactly
 * as tall as the list, row for row, and drawn in the
 * list's own tones: the theme's dim, muted and text colours. Where the terminal is too
 * narrow to fit it beside the list it plays under the list instead, or is left out if there
 * is no room there.
 *
 * It plays on every theme except the figures face's "hell" theme, which has a show of its own.
 *
 * Commands:
 *   /slash-show   turn the animations off or back on
 *
 * The eclipse and the heart are adapted from ascii.rest (https://ascii.rest/eclipse/ and
 * https://ascii.rest/heart/), used under the MIT License:
 *
 *   Copyright (c) 2026 bas3line (https://github.com/bas3line)
 *
 *   Permission is hereby granted, free of charge, to any person obtaining a copy
 *   of this software and associated documentation files (the "Software"), to deal
 *   in the Software without restriction, including without limitation the rights
 *   to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 *   copies of the Software, and to permit persons to whom the Software is
 *   furnished to do so, subject to the following conditions:
 *
 *   The above copyright notice and this permission notice shall be included in all
 *   copies or substantial portions of the Software.
 *
 *   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 *   IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 *   FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 *   AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 *   LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 *   OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 *   SOFTWARE.
 */
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { truncateToWidth } from "@earendil-works/pi-tui";
import { SHOW_BY_NAME, brightness, shuffler, type Frame, type Show } from "./shows/shows.ts";

const WIDGET_KEY = "slash-show";
const FRAME_MS = 60;
const SKIP_THEME = "hell";
const HEART_COMMAND = "model";
const INDENT = 2; // the art lines up with the command names above it
const ROWS_KEPT = 7; // rows left besides the command list: the editor, the footer and a little transcript
const MIN_SCALE = 0.4; // below this the pictures stop reading as what they are
const GAP = 3; // columns kept clear between the command list and the picture beside it
const LIST_KEPT = 46; // columns the list always keeps: the picture goes beside it only if this much is left
const SIDE_MIN_ROWS = 4; // beside a list shorter than this there is no eclipse or heart
const BOX_MIN_ROWS = 6; // the tree gets at least this many rows, even beside a shorter list
const BOX_MAX_ROWS = 10; // ... and at most this many when it has to go under the list
const THINK_MIN_ROWS = 13; // the thinking show is taller than a short list: these drawings need the room
const SHUFFLE_MS = 5000; // how long each of the thinking shows plays before the next one
const SUN_ROWS = 12; // rows of the eclipse drawing the sun itself spans, at full size
const ECLIPSE_SIZE = { cols: 64, rows: 27 };
const HEART_SIZE = { cols: 52, rows: 24 };

type Piece = (t: number) => string[];

// ── Colour ───────────────────────────────────────────────────────────────────
const RESET = "\x1b[39m";
const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));

/** One colour code per character of `ramp`, running along the stops from faint to bright. */
function tint(ramp: string, stops: string[]): Map<string, string> {
	const points = stops.map(rgb);
	const codes = new Map<string, string>();
	[...ramp].forEach((ch, i) => {
		const p = (i / (ramp.length - 1)) * (points.length - 1);
		const a = Math.min(points.length - 2, Math.floor(p));
		const mixed = points[a].map((c, k) => Math.round(c + (points[a + 1][k] - c) * (p - a)));
		codes.set(ch, `\x1b[38;2;${mixed.join(";")}m`);
	});
	return codes;
}

/** Colour a frame's lines by character, changing colour only where it differs from the cell before. */
function paint(lines: string[], codes: Map<string, string>, fallback: string): string[] {
	return lines.map((line) => {
		let out = " ".repeat(INDENT);
		let current = "";
		for (const ch of line) {
			if (ch !== " ") {
				const code = codes.get(ch) ?? fallback;
				if (code !== current) {
					out += code;
					current = code;
				}
			}
			out += ch;
		}
		return current ? out + RESET : out;
	});
}

// ── Eclipse ──────────────────────────────────────────────────────────────────
// A total solar eclipse. The new moon slides across the sun; the last bead of sunlight
// flares into a diamond ring, the corona opens round the black disk for totality, and the
// ring flashes again on the far side.
const ECLIPSE_RAMP = " .:-=+*#%@";
const MOON = 1.06; // the moon's radius, in suns
const LOOP = 18; // seconds from one crossing to the next
const MID = 5.3; // the middle of totality, in seconds from t = 0
const TILT = 0.2; // the moon's path, radians below level
const MISS = 0.005; // how far off centre it passes, in suns
const SS = 3; // samples per cell each way for the sun's edge
// Streamers: angle, width at the limb in radians, how fast they fade outward in suns, and
// strength. They narrow as they go, so each ends in a point.
const STREAMERS = [
	[0.1, 0.42, 0.44, 0.85],
	[3.28, 0.45, 0.44, 0.8],
	[0.85, 0.15, 0.5, 0.6],
	[2.35, 0.16, 0.48, 0.6],
	[-0.6, 0.15, 0.45, 0.55],
	[3.9, 0.14, 0.42, 0.5],
];
// Prominences: angle and size, small loops of gas just off the limb.
const PROMS = [
	[2.9, 0.06],
	[-0.9, 0.05],
	[0.5, 0.04],
];

function mulberry32(seed: number) {
	let a = seed;
	return () => {
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
const smooth = (a: number, b: number, x: number) => {
	const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
	return u * u * (3 - 2 * u);
};
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** The eclipse at `scale` times its drawn size (64 by 27 cells at 1). */
function eclipse(scale: number): Piece {
	const cols = Math.round(ECLIPSE_SIZE.cols * scale);
	const rows = Math.round(ECLIPSE_SIZE.rows * scale);
	const R = 6 * scale; // the sun's radius in rows; it spans twice as many columns
	const n = ECLIPSE_RAMP.length - 1;
	const rand = mulberry32(11);
	const X = (c: number) => (c - cols / 2) / (2 * R);
	const Y = (r: number) => (rows / 2 - r) / R;
	// The moon's limb is ragged with valleys and peaks: Baily's beads.
	const limb = Array.from({ length: 5 }, (_, k) => [3 + 4 * k + Math.floor(rand() * 3), rand() * 6.283, 0.006 / (1 + k * 0.4)]);
	const moonR = (a: number) => MOON + limb.reduce((s, [k, p, h]) => s + h * Math.sin(k * a + p), 0);

	// The corona's shape never changes, only how much of it shows: a bright inner ring, a
	// soft halo, the streamers and fine plumes at the poles.
	const corona = new Float32Array(cols * rows);
	const ring = new Float32Array(cols * rows); // the inner ring, which shimmers
	const angle = new Float32Array(cols * rows);
	const stars = new Uint8Array(cols * rows);
	for (let r = 0; r < rows; r++) {
		for (let c = 0; c < cols; c++) {
			const k = r * cols + c;
			const x = X(c + 0.5);
			const y = Y(r + 0.5);
			const d = Math.hypot(x, y);
			const a = Math.atan2(y, x);
			angle[k] = a;
			if (d < 1) continue;
			let s = 0;
			for (const [at, w, fall, amp] of STREAMERS) {
				const off = wrapAngle(a - at) / (w / d ** 1.7);
				s += amp * Math.exp(-off * off) * Math.exp(-(d - 1) / fall);
			}
			const pole = Math.exp(-(((Math.abs(a) - Math.PI / 2) / 0.4) ** 2)) * (0.5 + 0.5 * Math.cos(26 * a));
			ring[k] = Math.exp(-(d - 1) / 0.07);
			for (const [at, size] of PROMS) {
				const px = Math.cos(at) * (1 + size);
				const py = Math.sin(at) * (1 + size);
				ring[k] += 1.4 * Math.exp(-(((x - px) / size) ** 2 + ((y - py) / (size * 0.8)) ** 2));
			}
			corona[k] = 0.25 * Math.exp(-(d - 1) / 0.16) + s + 0.3 * pole * Math.exp(-(d - 1) / 0.2);
			if (d > 1.7 && corona[k] < 0.02 && rand() < 0.014) stars[k] = 1;
		}
	}
	const planet = 2 * cols + Math.round(cols / 2 - 2.4 * 2 * R);
	if (planet >= 0 && planet < stars.length) stars[planet] = 2;

	return (t) => {
		const tau = ((((t - MID + LOOP / 2) % LOOP) + LOOP) % LOOP) - LOOP / 2;
		const d = 0.035 * tau + 0.00515 * tau ** 3; // slow near the middle, fast at the ends
		const mx = d * Math.cos(TILT) + MISS * Math.sin(TILT);
		const my = -d * Math.sin(TILT) + MISS * Math.cos(TILT);
		const off = Math.hypot(mx, my);
		const gap = off + 1 - MOON; // the widest sliver of sun left, in suns; below 0 is totality
		const show = 1 - smooth(0, 0.07, gap); // the corona shows as the sunlight goes
		const flare = smooth(0, -0.03, gap);
		const bead = smooth(-0.004, 0.01, gap) * (1 - smooth(0.04, 0.09, gap));
		// The corona brightens as the eyes adapt through totality.
		const glow = 0.75 + 0.45 * smooth(0, -0.055, gap);
		const out = new Array<string>(cols * rows);
		for (let r = 0; r < rows; r++) {
			for (let c = 0; c < cols; c++) {
				const k = r * cols + c;
				let lit = 0;
				let moon = 0;
				for (let j = 0; j < SS; j++) {
					for (let i = 0; i < SS; i++) {
						const x = X(c + (i + 0.5) / SS);
						const y = Y(r + (j + 0.5) / SS);
						const dx = x - mx;
						const dy = y - my;
						const dm = Math.hypot(dx, dy);
						if (dm < MOON + 0.02 && (dm < MOON - 0.02 || dm < moonR(Math.atan2(dy, dx)))) moon++;
						else {
							const q = 1 - x * x - y * y;
							if (q > 0) lit += 0.72 + 0.28 * Math.sqrt(q);
						}
					}
				}
				lit /= SS * SS;
				let i = lit > 0 ? Math.round(Math.max(lit ** 0.7, 0.2) * n) : 0;
				if (moon < SS * SS && corona[k] + ring[k] > 0) {
					const a = angle[k];
					const shimmer = 1 + 0.25 * Math.sin(9 * a + 1.9 * t) * Math.sin(5 * a - 1.2 * t);
					const cv = (corona[k] + 1.3 * ring[k] * shimmer) * glow;
					i = Math.max(i, Math.min(n, Math.floor(Math.min(1, cv * show) ** 0.8 * (1 - moon / (SS * SS)) * n + 0.1)));
				}
				if (i === 0 && stars[k] && flare > 0.4) out[k] = stars[k] === 2 ? "*" : ".";
				// Before totality the moon's rim shows faintly against the sky.
				else if (i === 0 && moon > 0 && moon < SS * SS && show < 0.5) out[k] = ".";
				else out[k] = ECLIPSE_RAMP[i];
			}
		}
		// The diamond: one bead of sun on the limb, too bright for its cell, with a short flare
		// either side and above and below.
		if (bead > 0.05) {
			const bx = cols / 2 - (mx / off) * 2 * R;
			const by = rows / 2 + (my / off) * R;
			const put = (dc: number, dr: number, ch: string) => {
				const c = Math.floor(bx + dc);
				const r = Math.floor(by + dr);
				if (c >= 0 && c < cols && r >= 0 && r < rows) out[r * cols + c] = ch;
			};
			const arm = bead > 0.5 ? 2 : 1;
			for (let s = 1; s <= arm; s++) {
				const ch = s === arm ? "-" : "=";
				put(s, 0, ch);
				put(-s, 0, ch);
			}
			if (bead > 0.4) {
				put(0, -1, bead > 0.75 ? "|" : ":");
				put(0, 1, bead > 0.75 ? "|" : ":");
			}
			put(0, 0, "@");
		}
		const lines: string[] = [];
		for (let r = 0; r < rows; r++) lines.push(out.slice(r * cols, (r + 1) * cols).join(""));
		return lines;
	};
}

// ── Heart ────────────────────────────────────────────────────────────────────
// The implicit heart surface (x² + 9/4 y² + z² - 1)³ = x²z³ + 9/80 y²z³, ray-marched per
// cell, swaying from side to side and beating lub-dub.
const HEART_RAMP = ".,-~:;=+*#%@";
// The same surface with the cube root taken, which keeps the gradient sane along the
// waist. Inside is negative; z is up and y is the thin axis.
const field = (x: number, y: number, z: number) =>
	x * x + 2.25 * y * y + z * z - 1 - z * Math.cbrt(x * x + 0.1125 * y * y);

/** The heart at `scale` times its drawn size (52 by 24 cells at 1). */
function heart(scale: number): Piece {
	const cols = Math.round(HEART_SIZE.cols * scale);
	const rows = Math.round(HEART_SIZE.rows * scale);
	const K = 18 * scale; // cells per unit across
	const cx = cols / 2;
	const cy = rows / 2 + 1.3 * scale;
	const out = new Array<string>(cols * rows);
	const m = Math.hypot(-0.4, -1, 0.65);
	const light = [-0.4 / m, -1 / m, 0.65 / m]; // upper left, in front (front is -y)
	return (t) => {
		// Lub, then a softer dub, once a second.
		const p = t % 1;
		const s = 1 + 0.075 * Math.exp(-(((p - 0.1) / 0.055) ** 2)) + 0.045 * Math.exp(-(((p - 0.32) / 0.06) ** 2));
		const yaw = 0.62 * Math.sin((t / 8) * Math.PI * 2);
		const tilt = 0.18;
		const cyw = Math.cos(yaw);
		const syw = Math.sin(yaw);
		const ct = Math.cos(tilt);
		const st = Math.sin(tilt);
		// Light and eye moved into the heart's own frame.
		const toObj = (x: number, y: number, z: number) => {
			const y1 = ct * y - st * z;
			const z1 = st * y + ct * z;
			return [cyw * x + syw * y1, -syw * x + cyw * y1, z1];
		};
		const [lx, ly, lz] = toObj(light[0], light[1], light[2]);
		const [dx, dy, dz] = toObj(0, 1, 0); // the view ray
		let hx = lx - dx;
		let hy = ly - dy;
		let hz = lz - dz;
		const hm = Math.hypot(hx, hy, hz);
		hx /= hm;
		hy /= hm;
		hz /= hm;
		out.fill(" ");
		for (let r = 0; r < rows; r++) {
			const v = ((cy - r - 0.5) * 2) / K / s;
			if (v < -1.15 || v > 1.4) continue;
			for (let c = 0; c < cols; c++) {
				const u = (c + 0.5 - cx) / K / s;
				if (u < -1.3 || u > 1.3) continue;
				// March the ray (u, d, v) from in front; ox + d * dx is the point in object space.
				const [ox, oy, oz] = toObj(u, -1.6, v);
				let d0 = 0;
				let hit = -1;
				for (let d = 0.04; d <= 3.2; d += 0.04) {
					if (field(ox + d * dx, oy + d * dy, oz + d * dz) < 0) {
						let a = d0;
						let b = d;
						for (let k = 0; k < 10; k++) {
							const mid = (a + b) / 2;
							if (field(ox + mid * dx, oy + mid * dy, oz + mid * dz) < 0) b = mid;
							else a = mid;
						}
						hit = b;
						break;
					}
					d0 = d;
				}
				if (hit < 0) continue;
				const x = ox + hit * dx;
				const y = oy + hit * dy;
				const z = oz + hit * dz;
				const q = x * x + 0.1125 * y * y + 1e-9;
				const w = z / (3 * Math.cbrt(q * q));
				let nx = 2 * x - w * 2 * x;
				let ny = 4.5 * y - w * 0.225 * y;
				let nz = 2 * z - Math.cbrt(q);
				const nm = Math.hypot(nx, ny, nz) || 1;
				nx /= nm;
				ny /= nm;
				nz /= nm;
				const diff = Math.max(0, nx * lx + ny * ly + nz * lz);
				const spec = Math.max(0, nx * hx + ny * hy + nz * hz) ** 40;
				const b = Math.min(1, 0.1 + 0.62 * diff + 0.4 * spec);
				out[c + r * cols] = HEART_RAMP[Math.round(b * (HEART_RAMP.length - 1))];
			}
		}
		const lines: string[] = [];
		for (let r = 0; r < rows; r++) lines.push(out.slice(r * cols, (r + 1) * cols).join(""));
		return lines;
	};
}

// ── Bouncing balls ───────────────────────────────────────────────────────────
// Balls bouncing in a box, for the `thinking` command: the harder the model is set to think,
// the more balls there are and the faster time runs. Off is a single ball at rest.
const BALL_RAMP = " _.:oO@"; // floor, two steps of trail, three sizes of ball
const BALL_COMMAND = "thinking";
const BALL_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
const BALL_COUNT = [0, 1, 2, 4, 6, 9, 13];

/** One frame, `rows` by `cols` cells, at `t` seconds. Each ball's path is a pure function of time. */
function balls(rows: number, cols: number, level: string, t: number): string[] {
	const step = Math.max(0, BALL_LEVELS.indexOf(level));
	const count = BALL_COUNT[step];
	const clock = t * (0.65 + 0.13 * step);
	const grid = Array.from({ length: rows }, (_, r) => new Array<string>(cols).fill(r === rows - 1 ? "_" : " "));
	const put = (r: number, c: number, ch: string, over: boolean) => {
		if (r < 0 || r >= rows - 1 || c < 0 || c >= cols) return;
		if (over || grid[r][c] === " ") grid[r][c] = ch;
	};
	if (count === 0) {
		put(rows - 2, Math.floor(cols / 2), "o", true);
		return grid.map((row) => row.join(""));
	}
	const rand = mulberry32(7);
	const span = cols - 1;
	const paths = Array.from({ length: count }, (_, b) => ({
		period: 0.9 + rand() * 0.9, // seconds between bounces
		phase: rand(),
		height: (0.45 + rand() * 0.55) * (rows - 2),
		speed: (4 + rand() * 10) * (rand() < 0.5 ? -1 : 1), // cells per second sideways
		start: rand() * span,
		glyph: "oO@"[b % 3],
	}));
	// Where a ball is at time `at`: a parabola between bounces, back and forth between the walls.
	const where = (path: (typeof paths)[number], at: number): [number, number] => {
		const f = (((at / path.period + path.phase) % 1) + 1) % 1;
		const up = path.height * (1 - (2 * f - 1) ** 2);
		let x = (((path.start + path.speed * at) % (2 * span)) + 2 * span) % (2 * span);
		if (x > span) x = 2 * span - x;
		return [rows - 2 - Math.round(up), Math.round(x)];
	};
	// Trails first, so that no trail covers a ball.
	for (const path of paths) {
		put(...where(path, clock - 0.14), ".", false);
		put(...where(path, clock - 0.07), ":", false);
	}
	for (const path of paths) put(...where(path, clock), path.glyph, true);
	return grid.map((row) => row.join(""));
}

// ── Fractal tree ─────────────────────────────────────────────────────────────
// A tree for the `tree` command: a trunk that forks and forks again, growing out from the
// ground over a few seconds, then swaying. Each branch is drawn with the stroke that best
// matches its direction; brightness falls from the trunk to the twigs, with bright leaves.
const TREE_COMMAND = "tree";
const TREE_DEPTH = 6;
const TREE_GROW_S = 3.5; // seconds from seed to full size
const TREE_SHADES = 8;

/** One frame as cells of [character, shade 0..TREE_SHADES-1], `t` seconds after it was planted. */
function fractalTree(rows: number, cols: number, t: number): Array<Array<[string, number]>> {
	const grid = Array.from({ length: rows }, () => Array.from({ length: cols }, (): [string, number] => [" ", 0]));
	const put = (x: number, y: number, ch: string, shade: number) => {
		const c = Math.round(x);
		const r = Math.round(y);
		if (r < 0 || r >= rows || c < 0 || c >= cols) return;
		if (grid[r][c][0] === " " || shade >= grid[r][c][1]) grid[r][c] = [ch, shade];
	};
	const grown = Math.min(1, t / TREE_GROW_S) * TREE_DEPTH; // how many generations are out, fractions included
	const trunk = (rows - 1) * 0.3; // rows tall; each generation is shorter, so the crown stays inside the box
	// Cells are twice as tall as they are wide, so sideways distances are doubled.
	const branch = (x: number, y: number, angle: number, length: number, depth: number) => {
		const out = Math.max(0, Math.min(1, grown - depth)); // this generation's own growth
		if (out <= 0) return;
		const sway = 0.07 * Math.sin(t * 1.2 + depth * 0.9) * depth;
		const a = angle + sway;
		const reach = length * out;
		const x1 = x + Math.cos(a) * reach * 2;
		const y1 = y - Math.sin(a) * reach;
		const lean = Math.cos(a);
		const stroke = Math.abs(lean) < 0.3 ? "|" : Math.abs(lean) > 0.92 ? "_" : lean > 0 ? "/" : "\\";
		const shade = Math.round((1 - (depth / TREE_DEPTH) * 0.6) * (TREE_SHADES - 1));
		const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x), Math.abs(y1 - y))));
		for (let i = 0; i <= steps; i++) put(x + ((x1 - x) * i) / steps, y + ((y1 - y) * i) / steps, stroke, shade);
		if (depth === TREE_DEPTH - 1) {
			if (out > 0.6) put(x1, y1, depth % 2 ? "*" : "o", TREE_SHADES - 1);
			return;
		}
		const spread = 0.5 + 0.06 * Math.sin(depth * 2.1);
		branch(x1, y1, a + spread, length * 0.7, depth + 1);
		branch(x1, y1, a - spread * 0.92, length * 0.68, depth + 1);
	};
	branch((cols - 1) / 2, rows - 1, Math.PI / 2, trunk, 0);
	return grid;
}

// The pictures are drawn in the tones of the command list beside them: from the theme's dim
// text, through the grey of the descriptions, to the white of the command names.
const FALLBACK_TONES = ["#6f7684", "#a6abb8", "#e3e3e8"];
const toneCache = new Map<
	string,
	{ eclipse: Map<string, string>; heart: Map<string, string>; balls: Map<string, string>; shades: string[]; flare: string }
>();

function tones(theme: { name?: string; getFgAnsi(color: "dim" | "muted" | "text"): string }) {
	const key = theme.name ?? "";
	let found = toneCache.get(key);
	if (!found) {
		const stops = (["dim", "muted", "text"] as const).map((name, i) => {
			try {
				const m = theme.getFgAnsi(name).match(/38;2;(\d+);(\d+);(\d+)/);
				if (m) return `#${[m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, "0")).join("")}`;
			} catch {
				// the theme does not say: the fallback stands
			}
			return FALLBACK_TONES[i];
		});
		const bright = stops[2];
		found = {
			eclipse: tint(ECLIPSE_RAMP, stops),
			heart: tint(HEART_RAMP, stops),
			balls: tint(BALL_RAMP, stops),
			// Evenly spaced shades from the dimmest tone to the brightest, for pictures shaded by cell.
			shades: [...tint("x".repeat(TREE_SHADES).replace(/x/g, (_m, i: number) => String.fromCharCode(97 + i)), stops).values()],
			flare: `\x1b[38;2;${rgb(bright).join(";")}m`, // the diamond ring's rays, which are not on the ramp
		};
		if (toneCache.size > 8) toneCache.clear();
		toneCache.set(key, found);
	}
	return found;
}

// ── Extension ────────────────────────────────────────────────────────────────
/** The parts of pi's editor this reads: whether the completion list is open, and what is highlighted. */
interface Editor {
	render(width: number): string[];
	isShowingAutocomplete(): boolean;
	getText?(): string;
	autocompleteList?: { getSelectedItem?(): { value?: string } | null; render?(width: number): readonly string[] };
}
const isEditor = (c: unknown): c is Editor =>
	typeof c === "object" && c !== null && typeof (c as Editor).isShowingAutocomplete === "function";

function findEditor(node: unknown, depth: number): Editor | undefined {
	if (isEditor(node)) return node;
	if (depth === 0) return undefined;
	const children = (node as { children?: unknown[] } | undefined)?.children;
	if (!Array.isArray(children)) return undefined;
	for (const child of children) {
		const found = findEditor(child, depth - 1);
		if (found) return found;
	}
	return undefined;
}

export default function (pi: ExtensionAPI) {
	let enabled = true;
	let timer: ReturnType<typeof setInterval> | undefined;
	let playing: "eclipse" | "heart" | "thinking" | "tree" | undefined;
	let ballLevel = "medium"; // the thinking level the balls are showing
	// The thinking picture is a shuffle: the bouncing balls, and four of the shows from
	// shows.ts. The ascii-magic balls and the Chladni figures are kept for the coloured
	// `/thinking` dialog (thinking-show.ts).
	const PHYSICS = "physics";
	const THINK_SHOWS = [PHYSICS, "terrain", "cube", "klein", "helix"];
	// All of them in turn, in a new order each time round.
	const nextThinking = shuffler(THINK_SHOWS.filter((name) => name === PHYSICS || SHOW_BY_NAME[name]));
	let thinkShow = PHYSICS; // which of them is playing
	let thinkHighlight: string | undefined; // the item highlighted when it started
	let thinkAt = 0; // when it started, so each one plays from its beginning
	const thinkPieces = new Map<string, (t: number) => Frame>(); // one per show and size
	let changedAt = 0; // when the picture last changed: the tree grows from then
	let openedAt = 0; // when the command list opened: the eclipse starts from its beginning each time
	let listRows = 0; // the tallest the command list has been since it opened
	let beside = false; // the last frame fitted the picture to the right of the list
	const wrapped = new Set<Editor>(); // editors whose render() draws the picture beside the list
	const started = performance.now();
	const pieces = new Map<string, Piece>(); // one per piece and size

	const install = (ctx: ExtensionContext) => {
		if (ctx.mode !== "tui") return;
		ctx.ui.setWidget(
			WIDGET_KEY,
			(tui) => {
				const root = tui as unknown as { children?: unknown[]; requestRender(): void; terminal: { rows: number } };
				/** This moment's frame of the picture that is playing, at `scale`. */
				const frame = (scale: number): string[] => {
					const key = `${playing}@${scale.toFixed(3)}`;
					let piece = pieces.get(key);
					if (!piece) {
						if (pieces.size > 8) pieces.clear(); // the terminal was resized through many sizes
						piece = playing === "heart" ? heart(scale) : eclipse(scale);
						pieces.set(key, piece);
					}
					const now = performance.now();
					return playing === "heart" ? piece((now - started) / 1000) : piece((now - openedAt) / 1000);
				};
				/** Those lines in the list's tones. */
				const toned = (lines: string[]): string[] => {
					const tone = tones(ctx.ui.theme);
					if (playing === "thinking") return paint(lines, tone.balls, RESET);
					return playing === "heart" ? paint(lines, tone.heart, RESET) : paint(lines, tone.eclipse, tone.flare);
				};
				/** A show's frame as lines in the list's tones, its own colours read for brightness. */
				const shown = (frame: Frame, show: Show): string[] => {
					const shades = tones(ctx.ui.theme).shades;
					const out: string[] = [];
					for (let r = 0; r < frame.rows; r++) {
						let line = " ".repeat(INDENT);
						let current = "";
						for (let c = 0; c < frame.cols; c++) {
							const i = r * frame.cols + c;
							const ch = frame.ch[i];
							if (ch !== " ") {
								const step = Math.min(shades.length - 1, Math.round(brightness(show, frame.key[i]) * (shades.length - 1)));
								if (shades[step] !== current) {
									current = shades[step];
									line += current;
								}
							}
							line += ch;
						}
						out.push(current ? line + RESET : line);
					}
					return out;
				};
				/** The next of the thinking shows. */
				const shuffleThinking = (now: number) => {
					thinkShow = nextThinking();
					thinkAt = now;
				};
				/** The thinking picture this moment: the bouncing balls at the level in use, or a show. */
				const thinkFrame = (rows: number, cols: number): string[] => {
					const now = performance.now();
					if (thinkShow === PHYSICS) return toned(balls(rows, cols, ballLevel, (now - started) / 1000));
					const show = SHOW_BY_NAME[thinkShow] ?? SHOW_BY_NAME.balls;
					const key = `${show.name}@${cols}x${rows}`;
					let piece = thinkPieces.get(key);
					if (!piece) {
						if (thinkPieces.size > 8) thinkPieces.clear(); // the terminal was resized through many sizes
						piece = show.make(cols, rows);
						thinkPieces.set(key, piece);
					}
					return shown(piece((now - thinkAt) / 1000), show);
				};
				/**
				 * The picture for the side of a list `rows` tall: exactly that many rows, no wider than
				 * `room`. The heart is scaled to that height. The eclipse is scaled so the sun fills it
				 * with a row of sky above and below, and the rest of its sky is cropped away.
				 */
				/** The tree in a box of that size, in the list's tones. */
				const boxed = (rows: number, cols: number): string[] => {
					const now = performance.now();
					if (playing === "thinking") return thinkFrame(rows, cols);
					const shades = tones(ctx.ui.theme).shades;
					return fractalTree(rows, cols, (now - changedAt) / 1000).map((cells) => {
						let out = " ".repeat(INDENT);
						let current = "";
						for (const [ch, shade] of cells) {
							if (ch !== " " && shades[shade] !== current) {
								current = shades[shade];
								out += current;
							}
							out += ch;
						}
						return current ? out + RESET : out;
					});
				};
				const sideFrame = (rows: number, room: number): { lines: string[]; cols: number } | undefined => {
					// Every picture plays on the same stage: one width for all of them at this list height,
					// each centred in it. So the heart, the tree and the eclipse share one middle column,
					// and nothing shifts sideways when the highlight moves from one command to the next.
					const boxed_ = playing === "thinking" || playing === "tree";
					// A short list still gets a box tall enough for these drawings to read in.
					const tall = boxed_ ? Math.max(rows, playing === "thinking" ? THINK_MIN_ROWS : BOX_MIN_ROWS) : rows;
					const eclipseScale = Math.min(1, (tall - 2) / SUN_ROWS);
					const stage = Math.min(room, Math.max(24, tall * (playing === "thinking" ? 3 : 4), Math.round(ECLIPSE_SIZE.cols * eclipseScale)));
					if (stage < 16) return undefined;
					if (boxed_) return { lines: boxed(tall, stage), cols: stage };
					if (rows < SIDE_MIN_ROWS) return undefined;
					const size = playing === "heart" ? HEART_SIZE : ECLIPSE_SIZE;
					const scale = playing === "heart" ? Math.min(1, rows / HEART_SIZE.rows) : eclipseScale;
					const cols = Math.round(size.cols * scale);
					if (cols > stage || cols < 8) return undefined;
					const all = frame(scale);
					const skip = Math.max(0, Math.floor((all.length - rows) / 2));
					const margin = " ".repeat(Math.floor((stage - cols) / 2));
					const lines = all.slice(skip, skip + rows).map((line) => margin + line);
					while (lines.length < rows) lines.push("");
					return { lines: toned(lines), cols: stage };
				};
				/**
				 * The editor's own lines with the picture set to the right of the command list, which is
				 * the last thing the editor draws. Pi has no slot beside the list, so the editor's render()
				 * is wrapped; rows the picture needs beyond the list are added below it.
				 */
				const withPicture = (lines: string[], width: number, editor: Editor): string[] => {
					beside = false;
					if (!playing) return lines;
					let list = 0;
					try {
						list = editor.autocompleteList?.render?.(width).length ?? 0;
					} catch {
						// the list could not be measured: no picture beside it this frame
					}
					if (list === 0 || list > lines.length) return lines;
					const first = lines.length - list;
					// The picture's place depends only on the terminal's width, never on which commands are
					// in view: scrolling to a long description must not move it. It keeps LIST_KEPT columns
					// for the list; a description that runs further is cut short with an ellipsis.
					const room = width - LIST_KEPT - GAP - INDENT - 1;
					// Wide enough for a picture beside the list: then it goes there or nowhere. Only a
					// terminal too narrow for that sends it under the list.
					beside = room >= 16;
					// Row for row with the list: its first row beside the first command, its last beside the count.
					const picture = sideFrame(list, room);
					if (!picture) return lines;
					const left = width - picture.cols - INDENT - 1;
					const out = [...lines];
					picture.lines.forEach((row, r) => {
						// A box taller than a short list runs on below it.
						const line = r < list ? lines[first + r] : "";
						// The editor pads its lines with spaces: only real text past the edge earns an ellipsis.
						const text = line.replace(/\x1b\[[0-9;]*m/g, "").trimEnd().length;
						const cut = truncateToWidth(line, left - GAP + 1, text > left - GAP + 1 ? "…" : "", true);
						out[first + r] = `${cut}\x1b[0m${" ".repeat(GAP - 1)}${row}`;
					});
					return out;
				};
				let seen: string | undefined; // the item highlighted in the list, as wanted() last read it
				/** Which animation the editor calls for right now, if any. */
				const wanted = (): typeof playing => {
					if (!enabled || ctx.ui.theme.name === SKIP_THEME) return undefined;
					let editor: Editor | undefined;
					// Skip the first child, the transcript: the editor is in the dock below it.
					for (const part of (root.children ?? []).slice(1)) {
						editor = findEditor(part, 4);
						if (editor) break;
					}
					if (editor && !wrapped.has(editor) && typeof editor.render === "function") {
						const own = editor.render.bind(editor);
						const target = editor;
						target.render = (width: number) => withPicture(own(width), width, target);
						wrapped.add(target);
					}
					seen = undefined;
					if (!editor?.isShowingAutocomplete()) return undefined;
					const text = editor.getText?.() ?? "";
					if (!text.startsWith("/")) return undefined;
					// The list shrinks as a name is typed. The picture is sized for the list at its tallest,
					// so it does not grow with every letter.
					let rows = 0;
					try {
						rows = editor.autocompleteList?.render?.(80).length ?? 0;
					} catch {
						// the list could not be measured: the last known height stands
					}
					listRows = playing ? Math.max(listRows, rows) : rows;
					const highlighted = editor.autocompleteList?.getSelectedItem?.()?.value;
					seen = highlighted;
					const typedIt = text === `/${HEART_COMMAND}` || text.startsWith(`/${HEART_COMMAND} `);
					if (typedIt || highlighted === HEART_COMMAND) return "heart";
					// `thinking` highlighted, or its levels being chosen from: the thinking show, whose balls
					// take the level that is highlighted if one is, and otherwise the level in use.
					if (highlighted === BALL_COMMAND || text === `/${BALL_COMMAND}` || text.startsWith(`/${BALL_COMMAND} `)) {
						const current = String(pi.getThinkingLevel());
						ballLevel = highlighted && BALL_LEVELS.includes(highlighted) ? highlighted : current;
						return "thinking";
					}
					if (highlighted === TREE_COMMAND || text === `/${TREE_COMMAND}` || text.startsWith(`/${TREE_COMMAND} `)) return "tree";
					return "eclipse";
				};
				clearInterval(timer);
				timer = setInterval(() => {
					const now = performance.now();
					const next = wanted();
					if (next && !playing) openedAt = now;
					const changed = next !== playing;
					// The thinking picture moves on every few seconds, and whenever the highlight moves
					// between its levels, as the `/thinking` dialog's does.
					const highlight = next === "thinking" ? seen : undefined;
					if (changed) {
						changedAt = now;
						if (next === "thinking") shuffleThinking(now);
					} else if (next === "thinking" && (now - thinkAt > SHUFFLE_MS || highlight !== thinkHighlight)) {
						shuffleThinking(now);
					}
					thinkHighlight = highlight;
					playing = next;
					if (playing || changed) root.requestRender();
				}, FRAME_MS);
				timer.unref?.();
				return {
					render: (width: number) => {
						// The editor is drawn before this widget: if the picture went beside the list, that is all.
						if (!playing || beside) return [];
						// Too narrow for that: under the list, as much as the rows left allow.
						// Both pictures share one scale, so switching between them does not resize the eclipse.
						const scale = Math.min(1, (root.terminal.rows - ROWS_KEPT - listRows) / ECLIPSE_SIZE.rows, (width - INDENT) / ECLIPSE_SIZE.cols);
						if (scale < MIN_SCALE) return [];
						if (playing === "thinking" || playing === "tree") {
							const rows = Math.min(BOX_MAX_ROWS, Math.round(ECLIPSE_SIZE.rows * scale));
							return boxed(rows, Math.min(width - INDENT - 1, rows * 4));
						}
						// The heart is the shorter picture: pad it so the dock keeps its height when the two swap.
						const lines = toned(frame(scale));
						const rows = Math.round(ECLIPSE_SIZE.rows * scale);
						while (lines.length < rows) lines.push("");
						return lines;
					},
					invalidate() {},
				};
			},
			{ placement: "belowEditor" },
		);
	};

	pi.on("session_start", async (_event, ctx) => install(ctx));
	pi.on("session_shutdown", async () => {
		clearInterval(timer);
		timer = undefined;
		playing = undefined;
		thinkPieces.clear();
		// Give the editors their own render() back (the instance property shadowed the class method).
		for (const editor of wrapped) delete (editor as { render?: unknown }).render;
		wrapped.clear();
	});

	pi.registerCommand("slash-show", {
		description: "Turn the animations beside the slash command list off or on",
		handler: async (_args, ctx) => {
			enabled = !enabled;
			ctx.ui.notify(enabled ? "Slash show: on" : "Slash show: off", "info");
		},
	});
}

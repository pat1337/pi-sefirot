/**
 * Thinking shows
 *
 * The animations the `thinking` pictures shuffle through, each drawn from scratch every
 * frame into a grid of characters and colour keys:
 *
 *   balls    six coloured balls dropped into a box, bouncing and settling        (80 x 30)
 *   terrain  a low flight over a gridded landscape, dusk sky and snowy ridges    (100 x 36)  ASCII
 *   cube     a three-by-three puzzle cube turning its layers                     (64 x 32)   ASCII
 *   klein    a Klein bottle turning, its neck passing through its own side       (72 x 36)   Dense ASCII
 *   helix    two glossy strands twisting round each other, joined by base pairs  (52 x 36)   ASCII
 *   chladni  sand on a vibrating plate gathering on the nodal lines              (84 x 36)
 *
 * The last column is the look a show is drawn in, ascii-magic's "ASCII" or "Dense ASCII"
 * character set in place of its own shading blocks (see Looks). The others keep theirs.
 *
 * Beside the slash command list, `thinking` shuffles the physics balls of slash-show.ts with
 * terrain, cube, klein and helix. The `/thinking` dialog shuffles all six of these instead,
 * the ascii-magic balls in the physics balls' place and the Chladni figures added.
 *
 * Every show is resolution independent: it takes the box it has to fill and scales its
 * world to it. The parenthesised sizes are the ones the drawings were made for, and the
 * ones they look best at.
 *
 * The caller gives the colours. `pal` holds each drawing's own hex colours, which is what
 * brightness is read from when the picture is drawn in one flat tone (beside the command
 * list); `tokens` names the theme colour each key stands for when it is drawn in colour
 * (in the thinking dialog).
 *
 * Adapted from ASCII Magic's pieces (https://www.ascii-magic.com/ascii/bouncing-balls,
 * terrain-flyover, puzzle-cube-turns, klein-bottle, double-helix, chladni-figures), used
 * under the MIT License:
 *
 *   Copyright (c) 2026 ASCII Magic (ascii-magic.com)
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
import type { ThemeColor } from "@earendil-works/pi-coding-agent";

/** A drawn frame: `cols` by `rows` characters, and a colour key for each (`" "` is none). */
export interface Frame {
	cols: number;
	rows: number;
	ch: string[];
	key: string[];
}

/** One animation: its own colours, the theme colours those stand for, and its drawing loop. */
export interface Show {
	name: string;
	pal: Record<string, string>;
	tokens: Record<string, ThemeColor>;
	/** The character set its shading is redrawn in, if not its own blocks (see Looks). */
	look?: Look;
	make(cols: number, rows: number): (t: number) => Frame;
}

// ── Kit ──────────────────────────────────────────────────────────────────────
const TAU = Math.PI * 2;
export const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => t * t * (3 - 2 * t);
const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));

/** Deterministic PRNG (mulberry32): the same seed gives the same art on every run. */
function rng(seed = 1) {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function hash2(x: number, y: number, s: number) {
	let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
	h = Math.imul(h ^ (h >>> 13), 1274126177);
	return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function noise2(x: number, y: number, seed = 0) {
	const xi = Math.floor(x);
	const yi = Math.floor(y);
	const xf = smooth(x - xi);
	const yf = smooth(y - yi);
	const a = hash2(xi, yi, seed);
	const b = hash2(xi + 1, yi, seed);
	const c = hash2(xi, yi + 1, seed);
	const d = hash2(xi + 1, yi + 1, seed);
	return lerp(lerp(a, b, xf), lerp(c, d, xf), yf);
}

/** Fractal noise, a few octaves of noise2, in 0..1. */
function fbm(x: number, y: number, octaves = 4, seed = 0) {
	let v = 0;
	let amp = 0.5;
	let f = 1;
	let norm = 0;
	for (let i = 0; i < octaves; i++) {
		v += amp * noise2(x * f, y * f, seed + i * 17);
		norm += amp;
		amp *= 0.5;
		f *= 2;
	}
	return v / norm;
}

/** A gradient palette of `n` steps between colour stops, for shading by value. */
function gradient(stops: string[], n = 10): string[] {
	const points = stops.map(rgb);
	const out: string[] = [];
	for (let i = 0; i < n; i++) {
		const t = (i / (n - 1)) * (points.length - 1);
		const j = Math.min(points.length - 2, Math.floor(t));
		const f = t - j;
		const c = points[j].map((v, k) => Math.round(lerp(v, points[j + 1][k], f)));
		out.push(`#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`);
	}
	return out;
}

const KEYS = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
const at = (start: number, i: number) => KEYS[start + i];

/** Fill `pal` and `tokens` for one family of colours, laid out from `start` in KEYS. */
function family(
	pal: Record<string, string>,
	tokens: Record<string, ThemeColor>,
	start: number,
	colors: string[],
	token: ThemeColor | ThemeColor[],
) {
	colors.forEach((c, i) => {
		const key = at(start, i);
		pal[key] = c;
		tokens[key] = Array.isArray(token) ? token[Math.min(token.length - 1, Math.floor((i / colors.length) * token.length))] : token;
	});
}

/** Build a show's own colours and theme tokens once, at load. */
function palettes(paint: (pal: Record<string, string>, tokens: Record<string, ThemeColor>) => void) {
	const pal: Record<string, string> = {};
	const tokens: Record<string, ThemeColor> = {};
	paint(pal, tokens);
	return [pal, tokens] as const;
}

/** A grid of characters and colour keys, with a depth buffer for the 3D drawings. */
class Grid {
	readonly ch: string[];
	readonly key: string[];
	readonly z: Float32Array;
	constructor(
		readonly cols: number,
		readonly rows: number,
	) {
		this.ch = new Array(cols * rows).fill(" ");
		this.key = new Array(cols * rows).fill(" ");
		this.z = new Float32Array(cols * rows);
	}
	clear() {
		this.ch.fill(" ");
		this.key.fill(" ");
		this.z.fill(-Infinity);
		return this;
	}
	set(x: number, y: number, ch: string, k?: string) {
		x = Math.floor(x);
		y = Math.floor(y);
		if (x < 0 || y < 0 || x >= this.cols || y >= this.rows) return;
		const i = x + y * this.cols;
		this.ch[i] = ch;
		if (k !== undefined) this.key[i] = k;
	}
	/** Depth-tested put: only draws when `z` is nearer than whatever is already there. */
	setZ(x: number, y: number, z: number, ch: string, k?: string) {
		x = Math.floor(x);
		y = Math.floor(y);
		if (x < 0 || y < 0 || x >= this.cols || y >= this.rows) return;
		const i = x + y * this.cols;
		if (z <= this.z[i]) return;
		this.z[i] = z;
		this.ch[i] = ch;
		if (k !== undefined) this.key[i] = k;
	}
	get(x: number, y: number) {
		return x >= 0 && y >= 0 && x < this.cols && y < this.rows ? this.ch[Math.floor(x) + Math.floor(y) * this.cols] : " ";
	}
	text(x: number, y: number, s: string, k?: string) {
		for (let i = 0; i < s.length; i++) this.set(x + i, y, s[i], k);
	}
	box(x: number, y: number, w: number, h: number, style: string, k: string) {
		const S = { light: "┌┐└┘─│", heavy: "┏┓┗┛━┃" }[style] ?? "┌┐└┘─│";
		for (let i = x + 1; i < x + w - 1; i++) {
			this.set(i, y, S[4], k);
			this.set(i, y + h - 1, S[4], k);
		}
		for (let j = y + 1; j < y + h - 1; j++) {
			this.set(x, j, S[5], k);
			this.set(x + w - 1, j, S[5], k);
		}
		this.set(x, y, S[0], k);
		this.set(x + w - 1, y, S[1], k);
		this.set(x, y + h - 1, S[2], k);
		this.set(x + w - 1, y + h - 1, S[3], k);
	}
	frame(): Frame {
		return { cols: this.cols, rows: this.rows, ch: this.ch, key: this.key };
	}
}

// ── 3D ───────────────────────────────────────────────────────────────────────
type Vec = [number, number, number];
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v: Vec): Vec => {
	const l = Math.hypot(v[0], v[1], v[2]) || 1;
	return [v[0] / l, v[1] / l, v[2] / l];
};
/** Rotation matrix from Euler angles (x, then y, then z). */
function mat(ax: number, ay: number, az: number): number[] {
	const a = Math.cos(ax);
	const b = Math.sin(ax);
	const c = Math.cos(ay);
	const d = Math.sin(ay);
	const e = Math.cos(az);
	const f = Math.sin(az);
	return [e * c, e * d * b - f * a, e * d * a + f * b, f * c, f * d * b + e * a, f * d * a - e * b, -d, c * b, c * a];
}
const mul = (m: number[], n: number[]) => [
	m[0] * n[0] + m[1] * n[3] + m[2] * n[6], m[0] * n[1] + m[1] * n[4] + m[2] * n[7], m[0] * n[2] + m[1] * n[5] + m[2] * n[8],
	m[3] * n[0] + m[4] * n[3] + m[5] * n[6], m[3] * n[1] + m[4] * n[4] + m[5] * n[7], m[3] * n[2] + m[4] * n[5] + m[5] * n[8],
	m[6] * n[0] + m[7] * n[3] + m[8] * n[6], m[6] * n[1] + m[7] * n[4] + m[8] * n[7], m[6] * n[2] + m[7] * n[5] + m[8] * n[8],
];
const app = (m: number[], v: Vec): Vec => [
	m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
	m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
	m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];
const rotX = (v: Vec, a: number): Vec => {
	const c = Math.cos(a);
	const s = Math.sin(a);
	return [v[0], v[1] * c - v[2] * s, v[1] * s + v[2] * c];
};
const rotY = (v: Vec, a: number): Vec => {
	const c = Math.cos(a);
	const s = Math.sin(a);
	return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
};

/**
 * Lambert plus a specular glint, 0..1, for a unit view-space normal. The helix was lit with a
 * softer diffuse and glint (0.78, 0.6) than the cube and the bottle (0.88, 1).
 */
function lightOf(n: Vec, light: Vec, amb: number, spec: number, pw: number, diffuse = 0.88, glint = 1) {
	const d = n[0] * light[0] + n[1] * light[1] + n[2] * light[2];
	const rz = 2 * d * n[2] - light[2];
	const s = d > 0 && rz < 0 ? (-rz) ** pw : 0;
	return Math.min(1, amb + Math.max(0, d) * (1 - amb) * diffuse + s * spec * glint);
}
const LIGHT_HELIX: Vec = (() => {
	const v: Vec = [-0.72, 0.55, -0.42];
	const l = Math.hypot(v[0], v[1], v[2]);
	return [v[0] / l, v[1] / l, v[2] / l];
})();
const LIGHT_SHAPE: Vec = (() => {
	const v: Vec = [-0.55, 0.62, -0.56];
	const l = Math.hypot(v[0], v[1], v[2]);
	return [v[0] / l, v[1] / l, v[2] / l];
})();

type Screen = [number, number, number];
/** Filled triangle in screen cells with a depth test; larger depth is nearer. */
function tri(g: Grid, a: Screen, b: Screen, c: Screen, ch: string, k: string) {
	const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
	if (Math.abs(area) < 1e-6) return;
	const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
	const x1 = Math.min(g.cols - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
	const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
	const y1 = Math.min(g.rows - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
	for (let y = y0; y <= y1; y++) {
		for (let x = x0; x <= x1; x++) {
			const px = x + 0.5;
			const py = y + 0.5;
			const w0 = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area;
			const w1 = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area;
			const w2 = 1 - w0 - w1;
			if (w0 < -0.02 || w1 < -0.02 || w2 < -0.02) continue;
			g.setZ(x, y, w0 * a[2] + w1 * b[2] + w2 * c[2], ch, k);
		}
	}
}
/** A depth-tested line between projected points, nudged toward the viewer by `bias`. */
function seg(g: Grid, a: Screen, b: Screen, ch: string, k: string, bias = 0) {
	const n = Math.max(1, Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])) * 1.5));
	for (let i = 0; i <= n; i++) {
		const f = i / n;
		g.setZ(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f + bias, ch, k);
	}
}
/** Character for a line drawn in screen direction dx, dy (cells are twice as tall as wide). */
function slopeChar(dx: number, dy: number) {
	const a = Math.atan2(dy * 2, dx);
	const s = Math.abs(Math.sin(a));
	const c = Math.abs(Math.cos(a));
	if (s < 0.38) return "─";
	if (c < 0.38) return "│";
	return (dx > 0) === (dy > 0) ? "╲" : "╱";
}
const BLK = "░▒▓█";
const blk = (l: number) => BLK[l < 0.2 ? 0 : l < 0.42 ? 1 : l < 0.68 ? 2 : 3];

// ── Balls ────────────────────────────────────────────────────────────────────
// Six coloured balls fall under gravity, bounce off the floor and walls, lose energy with
// every hit and settle before the next drop. Trails behind them, a shadow under each.
const BALL_HUES = [
	["#5a0e14", "#b8202e", "#ff4a5a", "#ffb0b8"],
	["#5a3404", "#c87a0a", "#ffb02a", "#ffe4a8"],
	["#0e4a1e", "#1e9a3e", "#5ae07a", "#c8ffd4"],
	["#0a2a6a", "#1a5ad0", "#4a9aff", "#c0e0ff"],
	["#3a1a6a", "#7a3ad0", "#b07aff", "#e8d8ff"],
	["#0a4a4a", "#14a0a0", "#3ae0d8", "#c8fff8"],
];
const BALL_TOKENS: ThemeColor[] = ["error", "warning", "success", "accent", "text", "borderAccent"];

const [BALLS_PAL, BALLS_TOKENS] = palettes((pal, tokens) => {
	family(pal, tokens, 0, gradient(["#0a0c18", "#101830", "#182444", "#22325a"], 6), "dim");
	family(pal, tokens, 6, gradient(["#1a1e2a", "#2a3042", "#3a4258"], 3), "muted");
	family(pal, tokens, 9, ["#05060a"], "dim");
	BALL_HUES.forEach((hues, i) => family(pal, tokens, 10 + i * 4, hues, BALL_TOKENS[i]));
});

function ballsShow(cols: number, rows: number) {
	const g = new Grid(cols, rows);
	const FLOOR = Math.max(2, rows - Math.max(2, Math.round(rows * 0.1)));
	const RB = Math.max(1.2, Math.min(rows * 0.15, cols * 0.055));
	// Drawn for a floor 27 rows down in a box 80 wide: the drop, the speeds and gravity are
	// scaled to this box, so the balls bounce the same share of its height at any size.
	const SY = FLOOR / 27;
	const SX = cols / 80;
	const GRAV = 48 * SY;
	const PER = 10;
	const DT = 1 / 120;
	type Ball = { x: number; y: number; vx: number; vy: number; e: number; sq: number; trail: [number, number][] };
	let balls: Ball[] = [];
	let n = 0;
	const reset = () => {
		const r = rng(101); // the same drop every time
		balls = BALL_HUES.map((_, i) => ({
			x: (8 + i * 12 + r() * 4) * SX,
			y: (3 + r() * 8) * SY,
			vx: (r() - 0.5) * 55 * SX,
			vy: (-8 - r() * 22) * SY,
			e: 0.9 + r() * 0.06,
			sq: 0,
			trail: [],
		}));
		n = 0;
	};
	const step = () => {
		for (const b of balls) {
			b.vy += GRAV * DT;
			b.x += b.vx * DT;
			b.y += b.vy * DT;
			b.sq *= 0.9;
			const floorY = FLOOR - RB / 2;
			if (b.y > floorY) {
				b.y = floorY;
				if (b.vy > 0) {
					b.sq = Math.min(1, b.vy / (50 * SY));
					b.vy = -b.vy * b.e;
					b.vx *= 0.985;
				}
			}
			if (b.x < RB + 1) {
				b.x = RB + 1;
				b.vx = Math.abs(b.vx) * b.e;
			}
			if (b.x > cols - RB - 2) {
				b.x = cols - RB - 2;
				b.vx = -Math.abs(b.vx) * b.e;
			}
			if (Math.abs(b.vy) < 2 * SY && b.y > floorY - 0.05) b.vy = 0;
		}
		for (let i = 0; i < balls.length; i++) {
			for (let j = i + 1; j < balls.length; j++) {
				const a = balls[i];
				const b = balls[j];
				const dx = b.x - a.x;
				const dy = (b.y - a.y) * 2;
				const d = Math.hypot(dx, dy);
				if (d <= 0 || d >= RB * 2) continue;
				const nx = dx / d;
				const ny = dy / d;
				const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * 2 * ny;
				if (rel < 0) {
					const imp = -rel * 0.95;
					a.vx -= imp * nx;
					a.vy -= (imp * ny) / 2;
					b.vx += imp * nx;
					b.vy += (imp * ny) / 2;
				}
				const push = (RB * 2 - d) / 2;
				a.x -= nx * push;
				a.y -= (ny * push) / 2;
				b.x += nx * push;
				b.y += (ny * push) / 2;
			}
		}
		n++;
		if (n % 3 === 0) {
			for (const b of balls) {
				b.trail.push([b.x, b.y]);
				if (b.trail.length > Math.max(4, Math.round(14 * Math.min(1, rows / 30)))) b.trail.shift();
			}
		}
	};
	reset();
	return (t: number) => {
		const lt = t % PER;
		const want = Math.floor(lt / DT);
		if (want < n) reset();
		while (n < want) step();
		g.clear();
		for (let y = 0; y < rows; y++) {
			for (let x = 0; x < cols; x++) {
				if (y >= FLOOR) {
					g.set(x, y, y === FLOOR ? "▀" : (x + y) % 4 === 0 ? "▚" : "█", at(6, y === FLOOR ? 2 : 0));
					continue;
				}
				const v = clamp(0.2 + (y / FLOOR) * 0.5);
				g.set(x, y, (x + y * 3) % 7 === 0 ? "·" : "░", at(0, Math.min(5, Math.floor(v * 6))));
			}
		}
		g.box(0, 0, cols, FLOOR + 1, "light", at(6, 1));
		balls.forEach((b, i) => {
			b.trail.forEach(([tx, ty], k) => {
				if (k < b.trail.length - 2) g.set(tx, ty, k > b.trail.length - 5 ? "•" : "·", at(10 + i * 4, k > b.trail.length - 5 ? 1 : 0));
			});
			const h = clamp((FLOOR - b.y) / FLOOR);
			const sw = Math.round(RB * (1.4 - h * 0.8));
			for (let k = -sw; k <= sw; k++) {
				const sx = Math.round(b.x + k);
				if (sx > 0 && sx < cols - 1) g.set(sx, FLOOR - 1, "▄", at(9, 0));
			}
		});
		balls.forEach((b, i) => {
			const sq = b.sq;
			const rx = RB * (1 + sq * 0.35);
			const ry = (RB / 2) * (1 - sq * 0.35);
			const cy = b.y + (RB / 2 - ry);
			for (let y = Math.floor(cy - ry - 1); y <= cy + ry + 1; y++) {
				for (let x = Math.floor(b.x - rx - 1); x <= b.x + rx + 1; x++) {
					const nx = (x + 0.5 - b.x) / rx;
					const ny = (y + 0.5 - cy) / Math.max(0.7, ry);
					const q = nx * nx + ny * ny;
					if (q > 1) continue;
					const lum = clamp(-nx * 0.5 - ny * 0.5 + Math.sqrt(1 - q) * 0.7);
					g.set(x, y, "█", at(10 + i * 4, lum > 0.85 ? 3 : lum > 0.45 ? 2 : lum > 0.15 ? 1 : 0));
				}
			}
		});
		return g.frame();
	};
}

// ── Terrain ──────────────────────────────────────────────────────────────────
// A low flight over an endless gridded landscape: green valleys rising to rocky ridges and
// snowy peaks that sweep toward the camera under a dusk sky, with a low sun ahead. The world
// is the original's (heights up to TERRAIN_PEAK, the camera never below TERRAIN_CAM); only
// the projection is fitted to the box, so the view is the same at every size.
const TERRAIN_W = 256; // the height map tiles every this many units
const TERRAIN_PEAK = 46;
const TERRAIN_CAM = 24;
let terrainMap: Float32Array | undefined; // built the first time the flight is shown, not at load

function terrainHeight(x: number, z: number) {
	let HM = terrainMap;
	if (!HM) {
		// A tileable height map: four shifted noise samples blended across the tile.
		HM = new Float32Array(TERRAIN_W * TERRAIN_W);
		const f = (x: number, y: number) => {
			const r = 1 - Math.abs(fbm(x * 0.018, y * 0.018, 5, 4) * 2 - 1);
			return r * r * 0.7 + fbm(x * 0.05, y * 0.05, 3, 9) * 0.3;
		};
		let lo = 1;
		let hi = 0;
		for (let y = 0; y < TERRAIN_W; y++) {
			for (let x = 0; x < TERRAIN_W; x++) {
				const u = x / TERRAIN_W;
				const v = y / TERRAIN_W;
				const h =
					f(x, y) * (1 - u) * (1 - v) +
					f(x + TERRAIN_W, y) * u * (1 - v) +
					f(x, y + TERRAIN_W) * (1 - u) * v +
					f(x + TERRAIN_W, y + TERRAIN_W) * u * v;
				HM[x + y * TERRAIN_W] = h;
				lo = Math.min(lo, h);
				hi = Math.max(hi, h);
			}
		}
		for (let i = 0; i < HM.length; i++) HM[i] = Math.pow((HM[i] - lo) / (hi - lo), 1.35) * TERRAIN_PEAK;
		terrainMap = HM;
	}
	const m = TERRAIN_W - 1;
	const xi = Math.floor(x);
	const zi = Math.floor(z);
	const fx = x - xi;
	const fz = z - zi;
	const a = HM[(xi & m) + (zi & m) * TERRAIN_W];
	const b = HM[((xi + 1) & m) + (zi & m) * TERRAIN_W];
	const c = HM[(xi & m) + ((zi + 1) & m) * TERRAIN_W];
	const d = HM[((xi + 1) & m) + ((zi + 1) & m) * TERRAIN_W];
	return a + (b - a) * fx + (c - a) * fz * (1 - fx) + (d - b) * fz * fx;
}

const [TERRAIN_PAL, TERRAIN_TOKENS] = palettes((pal, tokens) => {
	family(pal, tokens, 0, gradient(["#0c1030", "#24306a", "#5a4a8a", "#c06a78", "#f4a070"], 10), "accent");
	family(pal, tokens, 10, gradient(["#0a1e14", "#14402a", "#2a6a34", "#5a8a3a", "#8a7a4a", "#8a6a54", "#b0a49a", "#e8eef4", "#ffffff"], 18), [
	"success",
	"success",
	"success",
	"success",
	"warning",
	"warning",
	"text",
	"text",
	]);
	family(pal, tokens, 28, gradient(["#3a2e5a", "#7a5a80"], 2), "accent");
	family(pal, tokens, 30, ["#ffd8a0", "#fff4e0"], "warning");
});

function terrainShow(cols: number, rows: number) {
	const g = new Grid(cols, rows);
	// Drawn at 100 by 36: horizon on row 13, focal length 46 columns, half that in rows.
	const HOR = (13 / 36) * rows;
	const FOC = (46 / 100) * cols;
	const FOC_Y = (23 / 36) * rows;
	const SKY = HOR + (6 / 36) * rows; // the sky's gradient runs down to here
	const SUN_X = 0.72 * cols;
	const SUN_Y = HOR - 1;
	const SUN_RX = Math.max(2, 0.06 * cols);
	const SUN_RY = Math.max(1, rows / 12);
	const yb = new Float32Array(cols);
	return (t: number) => {
		g.clear();
		for (let y = 0; y < rows; y++) {
			for (let x = 0; x < cols; x++) {
				const v = clamp(y / SKY);
				g.set(x, y, v > 0.55 ? "▒" : "░", at(0, Math.min(9, Math.floor(v * 10))));
			}
		}
		for (let y = Math.floor(SUN_Y - SUN_RY - 1); y < SUN_Y + SUN_RY + 1; y++) {
			for (let x = Math.floor(SUN_X - SUN_RX - 1); x < SUN_X + SUN_RX + 1; x++) {
				const d = Math.hypot((x - SUN_X) / SUN_RX, (y + 0.5 - SUN_Y) / SUN_RY);
				if (d < 1) g.set(x, y, d < 0.6 ? "█" : "▓", at(30, d < 0.6 ? 1 : 0));
			}
		}
		const camZ = t * 9;
		const camX = 40 * Math.sin(t * 0.05) + 128;
		const yaw = 0.25 * Math.sin(t * 0.07);
		const H = terrainHeight;
		const camH = Math.max(H(camX, camZ), H(camX, camZ + 5), H(camX, camZ + 12) - 3, TERRAIN_CAM) + 5;
		const cy = Math.cos(yaw);
		const sy = Math.sin(yaw);
		yb.fill(rows);
		for (let x = 0; x < cols; x++) {
			const rx = (x + 0.5 - cols / 2) / FOC;
			const dx = rx * cy + sy;
			const dz = cy - rx * sy;
			let d = 1.2;
			let pz = Math.floor((camZ + dz * d) / 5);
			while (d < 150 && yb[x] > 0) {
				const wx = camX + dx * d;
				const wz = camZ + dz * d;
				const h = H(wx, wz);
				const sY = Math.floor(HOR + ((camH - h) / d) * FOC_Y);
				if (sY < yb[x]) {
					const fog = clamp((d - 30) / 110);
					const hv = clamp(h / TERRAIN_PEAK);
					// Slope shading: compared with a sample toward the light.
					const slope = clamp(0.55 + (H(wx - 1, wz - 1) - h) * 0.12);
					const gx = d < 55 && Math.abs(wx / 5 - Math.round(wx / 5)) < (d / FOC / 5) * 0.55;
					const cz = Math.floor(wz / 5);
					const gz = d < 55 && cz !== pz;
					let li = Math.floor(hv * 13 + slope * 5);
					li = Math.max(0, Math.min(17, Math.round(li * (1 - fog * 0.55))));
					const v = slope * (1 - fog * 0.6);
					for (let y = Math.max(0, sY); y < yb[x]; y++) {
						let ch = v > 0.62 ? "█" : v > 0.45 ? "▓" : v > 0.3 ? "▒" : "░";
						let k = at(10, li);
						if (fog > 0.75) k = at(28, fog > 0.9 ? 1 : 0);
						if ((gz && y === Math.max(0, sY)) || gx) {
							ch = "▓";
							k = at(10, Math.min(17, li + 2));
						}
						g.set(x, y, ch, k);
					}
					yb[x] = Math.max(0, sY);
				}
				pz = Math.floor(wz / 5);
				d += 0.12 + d * 0.012;
			}
		}
		return g.frame();
	};
}

// ── Puzzle cube ──────────────────────────────────────────────────────────────
// A three by three colour puzzle cube turning while its layers twist one quarter turn at a
// time, scrambling and then solving itself.
const CUBE_DIRS: Vec[] = [
	[1, 0, 0],
	[-1, 0, 0],
	[0, 1, 0],
	[0, -1, 0],
	[0, 0, 1],
	[0, 0, -1],
];
const CUBE_MOVES: Vec[] = [
	[1, 1, 1],
	[0, -1, 1],
	[2, 1, -1],
	[1, -1, -1],
	[0, 1, 1],
	[2, -1, 1],
	[1, 1, -1],
	[0, -1, -1],
];
const CUBE_FACES = [
	["#3a0606", "#e02a2a", "#ffb0a8"],
	["#3a1a00", "#ff8a1a", "#ffd8a8"],
	["#0a2a0a", "#2ab04a", "#b8f8c0"],
	["#06143a", "#2a6ae8", "#b8d4ff"],
	["#3a3200", "#f2d020", "#fff6b0"],
	["#2a2a2e", "#e8e8ec", "#ffffff"],
];
const CUBE_FACE_TOKENS: ThemeColor[] = ["error", "warning", "success", "accent", "warning", "text"];
const axisRot = (ax: number, a: number) => mat(ax === 0 ? a : 0, ax === 1 ? a : 0, ax === 2 ? a : 0);

const [CUBE_PAL, CUBE_TOKENS] = palettes((pal, tokens) => {
	CUBE_FACES.forEach((st, i) => family(pal, tokens, i * 7, gradient(st, 7), CUBE_FACE_TOKENS[i]));
	family(pal, tokens, 42, gradient(["#060608", "#141418", "#26262c", "#3a3a42"], 4), "dim");
	family(pal, tokens, 46, ["#0c0c12"], "dim");
});

function cubeShow(cols: number, rows: number) {
	const g = new Grid(cols, rows);
	const home: Vec[] = [];
	for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) home.push([x, y, z]);
	const SEQ = [...CUBE_MOVES, ...CUBE_MOVES.slice().reverse().map(([a, l, d]): Vec => [a, l, -d])];
	const DUR = 0.75;
	const ID = [1, 0, 0, 0, 1, 0, 0, 0, 1];
	const quadF = (c: Vec, d: Vec, s: [number, number]): Vec[] => {
		const u: Vec = d[1] || d[2] ? [1, 0, 0] : [0, 1, 0];
		const w: Vec = d[1] ? [0, 0, 1] : d[0] ? [0, 0, 1] : [0, 1, 0];
		return (
			[
				[-1, -1],
				[1, -1],
				[1, 1],
				[-1, 1],
			] as const
		).map(([a, b]): Vec => [
			c[0] + d[0] * s[0] + (u[0] * a + w[0] * b) * s[1],
			c[1] + d[1] * s[0] + (u[1] * a + w[1] * b) * s[1],
			c[2] + d[2] * s[0] + (u[2] * a + w[2] * b) * s[1],
		]);
	};
	const D = 9;
	const SC = Math.min(rows * 0.34, cols * 0.2);
	const P = (v: Vec): Screen => {
		const k = D / (v[2] + D);
		return [cols / 2 + v[0] * k * SC, rows / 2 + 0.5 - v[1] * k * SC * 0.5, k];
	};
	return (t: number) => {
		g.clear();
		for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if ((x + y * 2) % 5 === 0) g.set(x, y, "·", at(46, 0));
		const step = Math.floor(t / DUR);
		const fr = smooth(Math.min(1, ((t % DUR) / DUR) * 1.25));
		const done = step % SEQ.length;
		const R = home.map(() => ID);
		const inLayer = (i: number, ax: number, l: number) => Math.round(app(R[i], home[i])[ax]) === l;
		for (let s = 0; s < done; s++) {
			const [ax, l, d] = SEQ[s];
			const q = axisRot(ax, (d * Math.PI) / 2).map(Math.round);
			for (let i = 0; i < home.length; i++) if (inLayer(i, ax, l)) R[i] = mul(q, R[i]);
		}
		const [cax, cl, cd] = SEQ[done];
		const part = axisRot(cax, ((cd * Math.PI) / 2) * fr);
		const view = mul(mat(-0.52, 0, 0), mat(0, t * 0.35 + 0.6, 0));
		for (let i = 0; i < home.length; i++) {
			const M = mul(view, inLayer(i, cax, cl) ? mul(part, R[i]) : R[i]);
			const h = home[i];
			CUBE_DIRS.forEach((d, di) => {
				const n = app(M, d);
				if (n[2] > 0.02) return;
				const l = lightOf(n, LIGHT_SHAPE, 0.25, 0.5, 20);
				const body = quadF(h, d, [0.5, 0.5]).map((v) => P(app(M, v)));
				const bc = at(42, Math.min(3, Math.floor(l * 4)));
				tri(g, body[0], body[1], body[2], "█", bc);
				tri(g, body[0], body[2], body[3], "█", bc);
				const outer = (d[0] && h[0] === d[0]) || (d[1] && h[1] === d[1]) || (d[2] && h[2] === d[2]);
				if (!outer) return;
				const st = quadF(h, d, [0.505, 0.4]).map((v) => P(app(M, v)));
				const co = at(di * 7, Math.min(6, Math.floor((0.1 + l * 0.9) * 7)));
				const ch = blk(0.15 + l);
				tri(g, st[0], st[1], st[2], ch, co);
				tri(g, st[0], st[2], st[3], ch, co);
			});
		}
		return g.frame();
	};
}

// ── Klein bottle ─────────────────────────────────────────────────────────────
// The classic bottle-shaped Klein bottle, its neck curling back through its own side, turning
// slowly, the two sides of the one surface lit violet and teal.
function bottle(u: number, v: number): Vec {
	const cu = Math.cos(u);
	const su = Math.sin(u);
	const cv = Math.cos(v);
	const sv = Math.sin(v);
	const c2 = cu * cu;
	const c3 = c2 * cu;
	const c4 = c2 * c2;
	const c5 = c4 * cu;
	const c6 = c4 * c2;
	const c7 = c6 * cu;
	return [
		-(2 / 15) * cu * (3 * cv - 30 * su + 90 * c4 * su - 60 * c6 * su + 5 * cu * cv * su),
		-(1 / 15) *
			su *
			(3 * cv - 3 * c2 * cv - 48 * c4 * cv + 48 * c6 * cv - 60 * su + 5 * cu * cv * su - 5 * c3 * cv * su - 80 * c5 * cv * su + 80 * c7 * cv * su),
		(2 / 15) * (3 + 5 * cu * su) * sv,
	];
}

const [KLEIN_PAL, KLEIN_TOKENS] = palettes((pal, tokens) => {
	family(pal, tokens, 0, gradient(["#140620", "#3c1260", "#7a2aa8", "#c46ae0", "#f4c8ff", "#ffffff"], 12), ["accent", "accent", "accent", "text", "text", "text"]);
	family(pal, tokens, 12, gradient(["#04161a", "#0c3e48", "#1a7a84", "#4cc4c4", "#b8f4ee", "#ffffff"], 12), [
	"success",
	"success",
	"success",
	"success",
	"text",
	"text",
	]);
	family(pal, tokens, 24, ["#0a0612", "#120a1e"], "dim");
});

function kleinShow(cols: number, rows: number) {
	const g = new Grid(cols, rows);
	const NU = Math.max(40, Math.min(200, Math.round(rows * 6)));
	const NV = Math.max(16, Math.min(56, Math.round(cols * 0.7)));
	const pts: Vec[] = [];
	const nrm: Vec[] = [];
	const par: number[] = [];
	for (let i = 0; i < NU; i++) {
		for (let j = 0; j < NV; j++) {
			const u = ((i + 0.5) / NU) * Math.PI;
			const v = (j / NV) * TAU;
			const p = bottle(u, v);
			const e = 1e-3;
			const du = sub(bottle(u + e, v), bottle(u - e, v));
			const dv = sub(bottle(u, v + e), bottle(u, v - e));
			pts.push(p);
			nrm.push(unit(cross(du, dv)));
			par.push(u / Math.PI);
		}
	}
	const mn: Vec = [1e9, 1e9, 1e9];
	const mx: Vec = [-1e9, -1e9, -1e9];
	for (const p of pts) for (let k = 0; k < 3; k++) {
		mn[k] = Math.min(mn[k], p[k]);
		mx[k] = Math.max(mx[k], p[k]);
	}
	const c: Vec = [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2];
	const sc = 2 / Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]);
	for (const p of pts) for (let k = 0; k < 3; k++) p[k] = (p[k] - c[k]) * sc;
	const D = 6;
	const SC = Math.min(rows * 0.86, cols * 0.42);
	return (t: number) => {
		g.clear();
		for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if ((x + y * 3) % 7 === 0) g.set(x, y, "·", at(24, 0));
		const m = mul(mat(0.22 + 0.1 * Math.sin(t * 0.4), 0, 0.08 * Math.sin(t * 0.31)), mat(0, t * 0.6, 0));
		for (let i = 0; i < pts.length; i++) {
			const p = app(m, pts[i]);
			let n = app(m, nrm[i]);
			let side = 0;
			if (n[2] > 0) {
				n = [-n[0], -n[1], -n[2]];
				side = 1;
			}
			const k = D / (p[2] + D);
			const sx = cols / 2 + p[0] * k * SC;
			const sy = rows / 2 - p[1] * k * SC * 0.5;
			const l = lightOf(n, LIGHT_SHAPE, 0.2, 0.6, 24);
			const band = (Math.floor(par[i] * 18) & 1) ? 0.9 : 1;
			g.setZ(sx, sy, k, blk(l * band), at(side * 12, Math.min(11, Math.floor((0.06 + l * band * 0.94) * 12))));
		}
		return g.frame();
	};
}

// ── Double helix ─────────────────────────────────────────────────────────────
// Two glossy strands twisting around each other like DNA, joined by coloured base pairs and
// depth-sorted as they turn.
const HELIX_RAMP = ".:-=+*#%@";
const [HELIX_PAL, HELIX_TOKENS] = palettes((pal, tokens) => {
	family(pal, tokens, 0, gradient(["#071a33", "#174f8f", "#3d9bff", "#bfe2ff"], 10), ["accent", "accent", "accent", "text"]);
	family(pal, tokens, 10, gradient(["#331407", "#8f3f17", "#ff8a3d", "#ffe0bf"], 10), ["warning", "warning", "warning", "text"]);
	family(pal, tokens, 20, ["#7ee787", "#ff7b72", "#ffd166", "#d2a8ff"], ["success", "error", "warning", "accent"]);
});

function helixShow(cols: number, rows: number) {
	const g = new Grid(cols, rows);
	const R = 0.85;
	const TR = 0.17;
	const TW = 1.75;
	const Y0 = -2.05;
	const Y1 = 2.05;
	const OFF = Math.PI * 0.82;
	const NS = Math.max(80, Math.min(520, Math.round(rows * 16)));
	const NR = 12;
	const D = 6;
	const SC = Math.min(rows * 0.44, cols * 0.3);
	const P = (v: Vec): Screen => {
		const k = D / (v[2] + D);
		return [cols / 2 + v[0] * k * SC, rows / 2 - v[1] * k * SC * 0.5, k];
	};
	return (t: number) => {
		g.clear();
		const spin = t * 0.9;
		const tilt = 0.12;
		const ct = Math.cos(tilt);
		const st = Math.sin(tilt);
		const view = (v: Vec): Vec => [v[0] * ct - v[1] * st, v[0] * st + v[1] * ct, v[2]];
		for (let strand = 0; strand < 2; strand++) {
			const base = strand ? 10 : 0;
			for (let i = 0; i <= NS; i++) {
				const y = Y0 + ((Y1 - Y0) * i) / NS;
				const a = y * TW + spin + strand * OFF;
				const c: Vec = [Math.cos(a) * R, y, Math.sin(a) * R];
				const rad: Vec = [Math.cos(a), 0, Math.sin(a)];
				const tan = unit([-Math.sin(a) * R * TW, 1, Math.cos(a) * R * TW]);
				const bin = cross(tan, rad);
				for (let j = 0; j < NR; j++) {
					const b = (j / NR) * TAU;
					const cb = Math.cos(b);
					const sb = Math.sin(b);
					const n = view([rad[0] * cb + bin[0] * sb, rad[1] * cb + bin[1] * sb, rad[2] * cb + bin[2] * sb]);
					if (n[2] > 0.3) continue;
					const p = view([
						c[0] + (rad[0] * cb + bin[0] * sb) * TR,
						c[1] + (rad[1] * cb + bin[1] * sb) * TR,
						c[2] + (rad[2] * cb + bin[2] * sb) * TR,
					]);
					const s = P(p);
					const l = lightOf(n, LIGHT_HELIX, 0.22, 0.8, 20, 0.78, 0.6);
					g.setZ(s[0], s[1], s[2], HELIX_RAMP[Math.min(8, Math.floor((0.1 + l * 0.9) * 9))], at(base, Math.min(9, Math.floor((0.1 + l * 0.9) * 10))));
				}
			}
		}
		for (let r = 0; r < 18; r++) {
			const y = Y0 + 0.11 + r * 0.225;
			const a = y * TW + spin;
			const A = view([Math.cos(a) * R, y, Math.sin(a) * R]);
			const B = view([Math.cos(a + OFF) * R, y, Math.sin(a + OFF) * R]);
			const sa = P(A);
			const sb = P(B);
			const kind = (r * 7 + 3) % 4;
			const k1 = at(20, kind);
			const k2 = at(20, kind ^ 1);
			const n = Math.max(2, Math.ceil(Math.abs(sb[0] - sa[0]) * 1.5));
			for (let s = 1; s < n; s++) {
				const f = s / n;
				g.setZ(sa[0] + (sb[0] - sa[0]) * f, sa[1] + (sb[1] - sa[1]) * f, sa[2] + (sb[2] - sa[2]) * f - 0.004, "=", f < 0.5 ? k1 : k2);
			}
		}
		return g.frame();
	};
}

// ── Chladni figures ──────────────────────────────────────────────────────────
// Sand on a vibrating plate: the grains jump off the moving regions and gather on the still
// nodal lines, redrawing a new figure each time the frequency changes.
const CHLADNI_MODES = [
	[1, 2],
	[1, 3],
	[2, 3],
	[1, 4],
	[2, 5],
	[3, 4],
	[1, 5],
	[3, 5],
];
const CHLADNI_HOLD = 6;
const chladniCache = new Map<number, { start: [Float32Array, Float32Array][]; target: [Float32Array, Float32Array][] }>();

function chladniGrains(count: number) {
	let found = chladniCache.get(count);
	if (found) return found;
	const r = rng(7);
	const f = (n: number, m: number, x: number, y: number) =>
		Math.cos(n * Math.PI * x) * Math.cos(m * Math.PI * y) - Math.cos(m * Math.PI * x) * Math.cos(n * Math.PI * y);
	const start: [Float32Array, Float32Array][] = [];
	const target: [Float32Array, Float32Array][] = [];
	for (const [n, m] of CHLADNI_MODES) {
		const sx = new Float32Array(count);
		const sy = new Float32Array(count);
		const tx = new Float32Array(count);
		const ty = new Float32Array(count);
		for (let i = 0; i < count; i++) {
			let x = r() * 2 - 1;
			let y = r() * 2 - 1;
			sx[i] = x;
			sy[i] = y;
			for (let k = 0; k < 26; k++) {
				const v = f(n, m, x, y);
				const e = 1e-3;
				const gx = (f(n, m, x + e, y) - v) / e;
				const gy = (f(n, m, x, y + e) - v) / e;
				const gg = gx * gx + gy * gy + 1e-6;
				let dx = (v * gx) / gg;
				let dy = (v * gy) / gg;
				const l = Math.hypot(dx, dy);
				if (l > 0.05) {
					dx *= 0.05 / l;
					dy *= 0.05 / l;
				}
				x = clamp(x - dx * 0.8, -1, 1);
				y = clamp(y - dy * 0.8, -1, 1);
			}
			tx[i] = x + (r() - 0.5) * 0.012;
			ty[i] = y + (r() - 0.5) * 0.012;
		}
		start.push([sx, sy]);
		target.push([tx, ty]);
	}
	found = { start, target };
	if (chladniCache.size > 6) chladniCache.clear();
	chladniCache.set(count, found);
	return found;
}

const [CHLADNI_PAL, CHLADNI_TOKENS] = palettes((pal, tokens) => {
	family(pal, tokens, 0, gradient(["#06070c", "#0c0e18", "#121624"], 3), "dim");
	family(pal, tokens, 3, gradient(["#141a26", "#1c2434", "#263044", "#303c54"], 4), "border");
	family(pal, tokens, 7, ["#4a5468", "#8a96ac"], "muted");
	family(pal, tokens, 9, gradient(["#6a5a3a", "#a8925e", "#d8c08a", "#f2e2b4", "#fff8e4"], 8), ["warning", "warning", "warning", "warning", "text"]);
	family(pal, tokens, 17, ["#5a6478", "#c8d0e0", "#7ee787"], ["muted", "text", "success"]);
});

function chladniShow(cols: number, rows: number) {
	const g = new Grid(cols, rows);
	// A square plate (cells are twice as tall as wide) inside a heavy frame, as tall as the box
	// allows, with the readout beside it when there is room for one, and centred when not.
	let PH = Math.max(2, rows - 2);
	const PW = Math.max(4, Math.min(cols - 2, PH * 2));
	PH = Math.min(PH, Math.ceil(PW / 2));
	const READOUT = 14; // columns the readout takes beside the frame, its gap included
	const readout = cols - PW - 2 >= READOUT;
	// The plate and its readout are centred together.
	const PX = 1 + Math.floor((cols - PW - 2 - (readout ? READOUT : 0)) / 2);
	const PY = Math.floor((rows - PH) / 2);
	const count = Math.max(160, Math.round(PW * PH * 0.6));
	const { start, target } = chladniGrains(count);
	const cnt = new Uint8Array(cols * rows);
	const ease = (u: number) => 1 - (1 - u) ** 3;
	const f = (n: number, m: number, x: number, y: number) =>
		Math.cos(n * Math.PI * x) * Math.cos(m * Math.PI * y) - Math.cos(m * Math.PI * x) * Math.cos(n * Math.PI * y);
	return (t: number) => {
		g.clear();
		const k = Math.floor(t / CHLADNI_HOLD) % CHLADNI_MODES.length;
		const prev = (k + CHLADNI_MODES.length - 1) % CHLADNI_MODES.length;
		const p = (t % CHLADNI_HOLD) / CHLADNI_HOLD;
		const [n, m] = CHLADNI_MODES[k];
		// The plate, darker where it vibrates hardest.
		for (let y = 0; y < rows; y++) {
			for (let x = 0; x < cols; x++) {
				if (x < PX || x >= PX + PW || y < PY || y >= PY + PH) {
					g.set(x, y, "░", at(0, (x + y) % 3 === 0 ? 1 : 0));
					continue;
				}
				const u = ((x + 0.5 - PX) / PW) * 2 - 1;
				const v = ((y + 0.5 - PY) / PH) * 2 - 1;
				const amp = Math.abs(f(n, m, u, v)) / 2;
				const shimmer = p < 0.75 ? Math.abs(Math.sin(t * 40 + u * 3)) * amp * 0.6 : 0;
				g.set(x, y, "░", at(3, Math.min(3, Math.floor(1 + (amp * 0.5 + shimmer) * 3))));
			}
		}
		g.box(PX - 1, PY - 1, PW + 2, PH + 2, "heavy", at(7, 1));
		// The grains hop from the old figure into a scatter, then settle on the new nodal lines.
		cnt.fill(0);
		const [ox, oy] = target[prev];
		const [sx, sy] = start[k];
		const [tx, ty] = target[k];
		const jit = p < 0.1 ? 0.04 : 0.02 * (1 - clamp((p - 0.1) / 0.5));
		for (let i = 0; i < count; i++) {
			let x: number;
			let y: number;
			if (p < 0.1) {
				const u = ease(p / 0.1);
				x = ox[i] + (sx[i] - ox[i]) * u;
				y = oy[i] + (sy[i] - oy[i]) * u;
			} else {
				const u = ease(clamp((p - 0.1) / 0.5));
				x = sx[i] + (tx[i] - sx[i]) * u;
				y = sy[i] + (ty[i] - sy[i]) * u;
			}
			x += Math.sin(t * 31 + i * 1.7) * jit;
			y += Math.cos(t * 27 + i * 2.3) * jit;
			const cx = Math.floor(PX + ((x + 1) / 2) * PW);
			const cy = Math.floor(PY + ((y + 1) / 2) * PH);
			if (cx < PX || cy < PY || cx >= PX + PW || cy >= PY + PH) continue;
			const j = cx + cy * cols;
			if (cnt[j] < 255) cnt[j]++;
		}
		for (let i = 0; i < cols * rows; i++) {
			const c = cnt[i];
			if (!c) continue;
			g.ch[i] = c > 3 ? "█" : c > 1 ? "▓" : "▒";
			g.key[i] = at(9, Math.min(7, 2 + c));
		}
		if (!readout) return g.frame();
		// The readout: the mode, its frequency, the drive's strength, which of the figures this
		// is, and a trace of the drive signal, as many of them as the box has rows for.
		const x0 = PX + PW + 3;
		const hz = Math.round((110 * (n * n + m * m)) / 8);
		const bars = Math.round((p < 0.75 ? 0.6 + 0.4 * Math.abs(Math.sin(t * 9)) : 0.15) * 10);
		const lines: ((y: number) => void)[] = [
			(y) => g.text(x0, y, "MODE", at(17, 0)),
			(y) => g.text(x0, y, `${n},${m}`, at(17, 1)),
			(y) => g.text(x0, y, "FREQ", at(17, 0)),
			(y) => g.text(x0, y, `${hz} Hz`, at(17, 1)),
			(y) => g.text(x0, y, "AMP", at(17, 0)),
			(y) => {
				for (let b = 0; b < 10; b++) g.set(x0 + b, y, b < bars ? "█" : "░", at(17, b < bars ? 2 : 0));
			},
			(y) => {
				for (let s = 0; s < CHLADNI_MODES.length; s++) g.set(x0 + s, y, s === k ? "●" : "○", at(17, s === k ? 1 : 0));
			},
		];
		// A blank row between the pairs when there is room for them.
		const roomy = PH >= lines.length + 3;
		let y = PY + (roomy ? 1 : 0);
		lines.forEach((draw, i) => {
			if (y >= PY + PH) return;
			draw(y);
			y += roomy && (i % 2 === 1 || i >= 5) ? 2 : 1;
		});
		// The trace swings two rows either side of its middle.
		if (y + 4 < PY + PH) {
			for (let x = 0; x < 12; x++) {
				const ty = y + 2 + Math.round(Math.sin(x * (n + m) * 0.25 + t * 12) * (p < 0.75 ? 2 : 0.5));
				g.set(x0 + x, ty, "•", at(17, 2));
			}
		}
		return g.frame();
	};
}

// ── Looks ────────────────────────────────────────────────────────────────────
// A look redraws a show's shading in other characters, the way ascii-magic's "look" switch
// does: each shaded cell's darkness is the ink its glyph covers times the luminance of its
// own colour, stretched to the frame's own range, and the character of the look's ramp
// nearest that darkness takes its place. Line work and the background dots stay as they
// are. As the glyphs now carry the shading, the colours are lifted to stay visible.
/** ascii-magic's "ASCII" and "Dense ASCII" sets, sorted by ink from light to dark. */
export const LOOKS = {
	ascii: " .,-:!~;=*$#@",
	dense: " `.',_-:!^\";~r+)(/l><?[|ci]tvzL}{1fjxYJ*nuCIowkhaXZUmq%pdb$O&#Q8B0WM@",
} as const;
export type Look = keyof typeof LOOKS;
const LOOK_GAMMA = 0.35; // ascii-magic's default contrast
// Ink each shading character covers, 0..100: the shade blocks at their nominal density, the
// helix's ramp as ascii-magic measured it.
const INK: Record<string, number> = {
	"░": 25,
	"▒": 50,
	"▓": 75,
	"█": 100,
	".": 6.8,
	":": 10.8,
	"-": 9.5,
	"=": 17.6,
	"+": 16.2,
	"*": 21.6,
	"#": 33.8,
	"%": 29.7,
	"@": 40.5,
};

/** A colour with its lightness raised as ascii-magic raises it under a look, hue and saturation kept. */
function lifted(hex: string): string {
	const [r, g, b] = rgb(hex).map((v) => v / 255);
	const mx = Math.max(r, g, b);
	const mn = Math.min(r, g, b);
	const l = (mx + mn) / 2;
	const d = mx - mn;
	const sat = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
	let h = 0;
	if (d) h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
	const L = Math.max(l, 0.2 + 0.5 * Math.sqrt(l));
	const C = (1 - Math.abs(2 * L - 1)) * sat;
	const X = C * (1 - Math.abs((h % 2) - 1));
	const m = L - C / 2;
	const [R, G, B] = h < 1 ? [C, X, 0] : h < 2 ? [X, C, 0] : h < 3 ? [0, C, X] : h < 4 ? [0, X, C] : h < 5 ? [X, 0, C] : [C, 0, X];
	return `#${[R, G, B].map((v) => Math.round(clamp(v + m) * 255).toString(16).padStart(2, "0")).join("")}`;
}

/** The show drawn in a look: its frames redrawn in the look's characters, its colours lifted. */
function looked(show: Show, look: Look): Show {
	const ramp = LOOKS[look];
	const n = ramp.length - 1;
	// Darkness is read from the drawing's own colours, before they are lifted.
	const lum: Record<string, number> = {};
	for (const [k, hex] of Object.entries(show.pal)) {
		const [r, g, b] = rgb(hex);
		lum[k] = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
	}
	const make = (cols: number, rows: number) => {
		const draw = show.make(cols, rows);
		const dark = new Float32Array(cols * rows);
		const ch = new Array<string>(cols * rows);
		return (t: number): Frame => {
			const f = draw(t);
			let max = 0;
			let min = Number.POSITIVE_INFINITY;
			for (let i = 0; i < ch.length; i++) {
				const ink = INK[f.ch[i]];
				if (ink === undefined) {
					dark[i] = -1;
					continue;
				}
				const d = (ink / 100) * (lum[f.key[i]] ?? 0.88);
				dark[i] = d;
				if (d > max) max = d;
				if (d >= 0.004 && d < min) min = d;
			}
			const wide = max - min > 0.05;
			const span = wide ? max - min : max;
			const lo = wide ? min : 0;
			for (let i = 0; i < ch.length; i++) {
				const d = dark[i];
				if (d < 0) ch[i] = f.ch[i];
				else if (d < 0.004 || !span) ch[i] = " ";
				else {
					const v = Math.max(0.0001, (Math.max(0, d - lo) / span) ** LOOK_GAMMA);
					ch[i] = ramp[1 + Math.min(n - 1, Math.floor(v * n))];
				}
			}
			return { cols, rows, ch, key: f.key };
		};
	};
	const pal = Object.fromEntries(Object.entries(show.pal).map(([k, hex]) => [k, lifted(hex)]));
	return { ...show, look, pal, make };
}

// ── The set ──────────────────────────────────────────────────────────────────
export const SHOWS: Show[] = [
	{ name: "balls", pal: BALLS_PAL, tokens: BALLS_TOKENS, make: ballsShow },
	looked({ name: "terrain", pal: TERRAIN_PAL, tokens: TERRAIN_TOKENS, make: terrainShow }, "ascii"),
	looked({ name: "cube", pal: CUBE_PAL, tokens: CUBE_TOKENS, make: cubeShow }, "ascii"),
	looked({ name: "klein", pal: KLEIN_PAL, tokens: KLEIN_TOKENS, make: kleinShow }, "dense"),
	looked({ name: "helix", pal: HELIX_PAL, tokens: HELIX_TOKENS, make: helixShow }, "ascii"),
	{ name: "chladni", pal: CHLADNI_PAL, tokens: CHLADNI_TOKENS, make: chladniShow },
];

/**
 * A shuffle of `names`: each call gives the next of them in a random order, every one once
 * before any comes round again, and never the same one twice running.
 */
export function shuffler(names: string[]): () => string {
	let bag: string[] = [];
	let last: string | undefined;
	return () => {
		if (bag.length === 0) {
			bag = [...names];
			for (let i = bag.length - 1; i > 0; i--) {
				const j = Math.floor(Math.random() * (i + 1));
				[bag[i], bag[j]] = [bag[j], bag[i]];
			}
			// The round is taken from the end: it must not start with the one that ended the last.
			if (bag.length > 1 && bag[bag.length - 1] === last) [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]];
		}
		last = bag.pop() ?? names[0];
		return last;
	};
}

/** The shows by name. */
export const SHOW_BY_NAME: Record<string, Show> = Object.fromEntries(SHOWS.map((s) => [s.name, s]));

/** The luminance of a colour key's own colour, 0..1, for drawing a show in one flat tone. */
export function brightness(show: Show, key: string): number {
	const hex = show.pal[key];
	if (!hex) return 0.5;
	const [r, g, b] = rgb(hex);
	return (0.3 * r + 0.59 * g + 0.11 * b) / 255;
}

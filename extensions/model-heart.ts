/**
 * Model heart
 *
 * While the /model picker is open, a solid 3D ASCII heart plays beside it, on the right,
 * opposite the list: the same heart as the one beside the `model` command, ray-marched per
 * cell so that it is packed with characters, lit from the upper left and turned slowly from
 * side to side. It beats lub-dub all the while it is open, and every time the highlight
 * moves — arrow keys, page keys, or typing a filter that shifts the selection — it takes one
 * more thump, so running down the page makes it pound. The panel is exactly as tall as the
 * picker, row for row, and is drawn in the theme's own red. When the terminal is too narrow
 * for both, the picker is shown alone.
 *
 * Commands:
 *   /model-heart   turn the heart beside the picker off or on
 *
 * The heart surface is ascii.rest's (https://ascii.rest/heart/, MIT, the same one slash-show.ts
 * uses); the solid, many-character look follows ascii-magic's Heart 3D
 * (https://www.ascii-magic.com/ascii/heart-3d, MIT).
 */
import type { ExtensionAPI, ExtensionContext, Theme, ThemeColor } from "@earendil-works/pi-coding-agent";
import { mixColors, foregroundAnsi, truncateToWidth, type Color } from "@earendil-works/pi-tui";

const FRAME_MS = 60;
const GAP = 2; // columns kept clear between the picker and the heart
const LIST_KEPT = 46; // columns the picker always keeps: the heart goes beside it only if this much is left
const PANEL_MIN = 18; // the heart needs at least this many columns
const PANEL_MAX = 46;
const PANEL_SHARE = 0.38; // of the terminal's width, when that is less than PANEL_MAX

// The heart surface: (x² + 9/4 y² + z² - 1)³ = x²z³ + 9/80 y²z³, with the cube root taken so
// that the gradient stays sane along the waist. Inside is negative; z is up, y is the thin axis.
const field = (x: number, y: number, z: number) =>
	x * x + 2.25 * y * y + z * z - 1 - z * Math.cbrt(x * x + 0.1125 * y * y);

// The cells the heart fills at scale 1: about 2.6 units across and 2.5 up, cells being twice
// as tall as they are wide.
const HEART_SIZE = { cols: 47, rows: 23 };
const CELLS_PER_UNIT = 18; // across, at scale 1
const TILT = 0.18; // radians, leaning back so the top of the heart catches the light
const SWAY = 0.62; // radians either side, which is a slow turn seen edge-on and face-on
const SWAY_S = 8; // seconds for a full turn

// The beat: a lub, then a softer dub, once a second; and one more thump per step down the list.
const LUB = { at: 0.1, width: 0.055, size: 0.06 } as const;
const DUB = { at: 0.32, width: 0.06, size: 0.035 } as const;
const THUMP = 0.05; // extra squeeze from one step of the highlight
const THUMP_RISE = 0.05; // seconds to the top of a thump
const THUMP_LEFT = 0.8; // seconds a thump is remembered
const PUMP_MAX = 0.09; // all thumps together never squeeze it more than this
// The most it ever swells: the drawing is given this much room, so that a beat never pushes
// the top of the heart out of the panel.
const BEAT_MAX = 1 + LUB.size + DUB.size + PUMP_MAX;

// Body colour: the theme's red, dark at the rim and white in the highlight.
const HEART_TONE: ThemeColor = "error";
const BLACK: Color = { kind: "rgb", r: 0, g: 0, b: 0 };
const WHITE: Color = { kind: "rgb", r: 255, g: 255, b: 255 };
const RESET = "\x1b[39m";

// ── Colour ───────────────────────────────────────────────────────────────────
const shadeCache = new Map<string, string[]>();

/** One ansi colour per step of the ramp: dark red at the edge, red in the body, white on top. */
function shades(theme: Theme): string[] {
	const key = `${theme.name ?? ""}\0${theme.getColorMode()}`;
	let found = shadeCache.get(key);
	if (!found) {
		const mode = theme.getColorMode();
		const base = theme.colors[HEART_TONE];
		const rim = mixColors(base, BLACK, 0.5);
		const top = HEART_RAMP.length - 1;
		found = HEART_RAMP.split("").map((_, i) => {
			const share = i / top;
			// The body stays red; only the top steps, where the shine lands, turn towards white.
			const lit = mixColors(mixColors(rim, base, share), WHITE, 0.85 * share ** 3);
			return foregroundAnsi(lit, mode);
		});
		if (shadeCache.size > 8) shadeCache.clear();
		shadeCache.set(key, found);
	}
	return found;
}

// ── The heart ────────────────────────────────────────────────────────────────
const HEART_RAMP = ".,-~:;=+*#%@";

/** How much the heart is swollen at `now` (ms): the lub-dub of the beat, plus a thump per step. */
function beat(now: number, thumps: readonly number[]): number {
	const p = (now % 1000) / 1000;
	let s =
		1 +
		LUB.size * Math.exp(-(((p - LUB.at) / LUB.width) ** 2)) +
		DUB.size * Math.exp(-(((p - DUB.at) / DUB.width) ** 2));
	let pump = 0;
	for (const at of thumps) {
		const age = (now - at) / 1000;
		if (age < 0 || age > THUMP_LEFT) continue;
		pump += (age / THUMP_RISE) * Math.exp(1 - age / THUMP_RISE);
	}
	return s + Math.min(PUMP_MAX, pump * THUMP);
}

/**
 * The heart at `now` (ms), `rows` by `cols` cells, as lines: one shade and one ramp character
 * per cell, the whole surface ray-marched from the front, `thumps` squeezing it as they fade.
 */
function draw(theme: Theme, rows: number, cols: number, now: number, thumps: readonly number[]): string[] {
	if (rows < 3 || cols < 3) return Array.from({ length: rows }, () => "");
	const scale = Math.min(1, cols / HEART_SIZE.cols, rows / HEART_SIZE.rows) / BEAT_MAX;
	const k = CELLS_PER_UNIT * scale;
	const cx = cols / 2;
	const cy = rows / 2 + 1.3 * scale;
	const s = beat(now, thumps);
	const t = now / 1000;
	const yaw = SWAY * Math.sin((t / SWAY_S) * Math.PI * 2);
	const cyw = Math.cos(yaw);
	const syw = Math.sin(yaw);
	const ct = Math.cos(TILT);
	const st = Math.sin(TILT);
	// The light and the view ray, moved into the heart's own frame.
	const toObj = (x: number, y: number, z: number) => {
		const y1 = ct * y - st * z;
		const z1 = st * y + ct * z;
		return [cyw * x + syw * y1, -syw * x + cyw * y1, z1];
	};
	const m = Math.hypot(-0.4, -1, 0.65);
	const [lx, ly, lz] = toObj(-0.4 / m, -1 / m, 0.65 / m); // upper left, in front (front is -y)
	const [dx, dy, dz] = toObj(0, 1, 0);
	let hx = lx - dx;
	let hy = ly - dy;
	let hz = lz - dz;
	const hm = Math.hypot(hx, hy, hz);
	hx /= hm;
	hy /= hm;
	hz /= hm;

	const ramp = HEART_RAMP.length - 1;
	const tone = shades(theme);
	const glyph: string[][] = Array.from({ length: rows }, () => new Array<string>(cols).fill(" "));
	const code: Array<string | undefined> = new Array(rows * cols);
	for (let r = 0; r < rows; r++) {
		const v = ((cy - r - 0.5) * 2) / k / s;
		if (v < -1.15 || v > 1.4) continue;
		for (let c = 0; c < cols; c++) {
			const u = (c + 0.5 - cx) / k / s;
			if (u < -1.3 || u > 1.3) continue;
			// March the ray (u, -1.6, v) from in front; ox + d * dx is the point in the heart's frame.
			const [ox, oy, oz] = toObj(u, -1.6, v);
			let from = 0;
			let hit = -1;
			for (let d = 0.04; d <= 3.2; d += 0.04) {
				if (field(ox + d * dx, oy + d * dy, oz + d * dz) < 0) {
					let a = from;
					let b = d;
					for (let i = 0; i < 10; i++) {
						const mid = (a + b) / 2;
						if (field(ox + mid * dx, oy + mid * dy, oz + mid * dz) < 0) b = mid;
						else a = mid;
					}
					hit = b;
					break;
				}
				from = d;
			}
			if (hit < 0) continue;
			const x = ox + hit * dx;
			const y = oy + hit * dy;
			const z = oz + hit * dz;
			// The surface's normal, from the gradient of the implicit form.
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
			const step = Math.round(b * ramp);
			glyph[r][c] = HEART_RAMP[step];
			code[r * cols + c] = tone[step];
		}
	}
	return glyph.map((row, r) => {
		let out = "";
		let current = "";
		for (let c = 0; c < cols; c++) {
			const cell = row[c];
			if (cell !== " ") {
				const next = code[r * cols + c] ?? "";
				if (next !== current) {
					out += next;
					current = next;
				}
			}
			out += cell;
		}
		return current ? out + RESET : out;
	});
}

// ── The picker ───────────────────────────────────────────────────────────────
/** The parts of pi's model selector this reads and wraps. */
interface Selector {
	render(width: number): string[];
	handleInput(data: string): void;
	selectedIndex: number;
	filteredModels?: unknown;
	scopedModelItems?: unknown;
}

const isSelector = (c: unknown): c is Selector =>
	typeof c === "object" &&
	c !== null &&
	typeof (c as Selector).render === "function" &&
	typeof (c as Selector).handleInput === "function" &&
	Array.isArray((c as Selector).filteredModels) &&
	Array.isArray((c as Selector).scopedModelItems);

function findSelector(node: unknown, depth = 6): Selector | undefined {
	if (typeof node !== "object" || node === null) return undefined;
	if (isSelector(node)) return node;
	if (depth === 0) return undefined;
	const children = (node as { children?: unknown[] }).children;
	if (!Array.isArray(children)) return undefined;
	for (const child of children) {
		const found = findSelector(child, depth - 1);
		if (found) return found;
	}
	return undefined;
}

/** How many columns the heart may take at this terminal width, or 0 when there is no room. */
function panelWidth(width: number): number {
	const room = width - LIST_KEPT - GAP;
	if (room < PANEL_MIN) return 0;
	return Math.min(PANEL_MAX, Math.max(PANEL_MIN, Math.floor(width * PANEL_SHARE)), room);
}

export default function (pi: ExtensionAPI) {
	let enabled = true;
	let selector: Selector | undefined;
	let timer: ReturnType<typeof setInterval> | undefined;
	// When each step of the highlight happened, in ms: each one is a thump that fades.
	const thumps: number[] = [];
	// One entry per selector whose render() and handleInput() were wrapped, so they can be
	// given back on shutdown (the instance property shadows the class method).
	const wrapped = new Map<Selector, { render: Selector["render"]; handleInput: Selector["handleInput"] }>();

	const wrap = (target: Selector, theme: () => Theme) => {
		if (wrapped.has(target)) return;
		const own = {
			render: target.render.bind(target),
			handleInput: target.handleInput.bind(target),
		};
		wrapped.set(target, own);
		target.render = (width: number) => {
			const cols = enabled && selector === target ? panelWidth(width) : 0;
			if (cols === 0) return own.render(width);
			const left = width - cols - GAP;
			const lines = own.render(left);
			const panel = draw(theme(), lines.length, cols, performance.now(), thumps);
			return lines.map((line, r) => {
				// The picker pads its lines with spaces: only real text past the edge earns an ellipsis.
				const text = line.replace(/\x1b\[[0-9;]*m/g, "").trimEnd().length;
				const cut = truncateToWidth(line, left, text > left ? "…" : "", true);
				return cut + " ".repeat(GAP) + panel[r];
			});
		};
		target.handleInput = (data: string) => {
			const before = target.selectedIndex;
			own.handleInput(data);
			// A highlight that moved means the user is looking at more models: one more thump.
			if (enabled && selector === target && target.selectedIndex !== before) thumps.push(performance.now());
		};
	};

	const install = (ctx: ExtensionContext) => {
		if (ctx.mode !== "tui") return;
		ctx.ui.setWidget(
			"model-heart",
			(tui) => {
				const root = tui as unknown as { children?: unknown[]; requestRender(): void };
				const theme = () => (ctx.ui as { theme: Theme }).theme;
				clearInterval(timer);
				timer = setInterval(() => {
					const found = findSelector(root);
					if (found !== selector) {
						selector = found;
						thumps.length = 0;
						if (found) {
							wrap(found, theme);
							root.requestRender();
						}
						return;
					}
					if (!selector || !enabled) return;
					// Thumps older than the fade are dropped, so the list cannot grow without end.
					const now = performance.now();
					while (thumps.length > 0 && now - thumps[0] > THUMP_LEFT * 1000) thumps.shift();
					root.requestRender();
				}, FRAME_MS);
				timer.unref?.();
				// The heart draws itself inside the picker's own render(): this widget is only
				// here to have the TUI and to drive the frames.
				return {
					render: () => [],
					invalidate: () => {},
					dispose: () => clearInterval(timer),
				};
			},
			{ placement: "belowEditor" },
		);
	};

	pi.on("session_start", async (_event, ctx) => install(ctx));
	pi.on("session_shutdown", async () => {
		clearInterval(timer);
		timer = undefined;
		selector = undefined;
		thumps.length = 0;
		for (const [target, own] of wrapped) {
			target.render = own.render;
			target.handleInput = own.handleInput;
		}
		wrapped.clear();
	});

	pi.registerCommand("model-heart", {
		description: "Turn the beating heart beside the model picker off or on",
		handler: async (_args, ctx) => {
			enabled = !enabled;
			thumps.length = 0;
			ctx.ui.notify(enabled ? "Model heart: on" : "Model heart: off", "info");
		},
	});
}

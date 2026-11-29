/**
 * Model balls
 *
 * While the /model picker is open, a box of bouncing balls plays beside it, on the right,
 * opposite the list. One ball starts the show; every time the highlight moves — arrow keys,
 * page keys, or typing a filter that shifts the selection — one more ball drops in off the
 * right wall. The box is exactly as tall as the picker, row for row, and is drawn in the
 * theme's own accent colours. When the terminal is too narrow for both, the picker is shown
 * alone.
 *
 * Commands:
 *   /model-balls   turn the balls off or on
 *
 * The bouncing balls take their look from ascii.rest's bouncing-balls animation
 * (https://ascii.rest/bouncing-balls/).
 */
import type { ExtensionAPI, ExtensionContext, Theme, ThemeColor } from "@earendil-works/pi-coding-agent";
import { mixColors, foregroundAnsi, truncateToWidth, type Color } from "@earendil-works/pi-tui";

const FRAME_MS = 60;
const GAP = 2; // columns kept clear between the picker and the balls
const LIST_KEPT = 46; // columns the picker always keeps: the balls go beside it only if this much is left
const PANEL_MIN = 18; // the balls need at least this many columns
const PANEL_MAX = 46;
const PANEL_SHARE = 0.38; // of the terminal's width, when that is less than PANEL_MAX

// Physics, in cell rows per second. The box's cells are twice as tall as they are wide, so
// a ball's x is in columns and its radius is in rows.
const GRAVITY = 40;
const FLOOR_BOUNCE = 0.95;
const WALL_BOUNCE = 0.95;
const BALL_BOUNCE = 0.95;
const KICK = [10, 20] as const; // a bounce off the floor never dies below this speed: the box stays alive
const STEP_MAX = 0.05; // seconds; keeps a stalled frame from throwing the balls through the floor
const BALL_RADIUS = [1.2, 2.2] as const; // in rows
const MAX_DENSITY = 90; // cells of box per ball

const TONES: readonly ThemeColor[] = ["accent", "success", "warning", "error", "text"];
const BLACK: Color = { kind: "rgb", r: 0, g: 0, b: 0 };
const WHITE: Color = { kind: "rgb", r: 255, g: 255, b: 255 };
const RESET = "\x1b[39m";

// ── Colour ───────────────────────────────────────────────────────────────────
interface Shades {
	rim: string;
	core: string;
	shine: string;
}

const paletteCache = new Map<string, Shades[]>();

/** Each ball's three shades: a darkened rim, the theme's tone, and a highlight for the shine. */
function palette(theme: Theme): Shades[] {
	const key = `${theme.name ?? ""}\0${theme.getColorMode()}`;
	let found = paletteCache.get(key);
	if (!found) {
		const mode = theme.getColorMode();
		found = TONES.map((token) => {
			const base = theme.colors[token];
			return {
				rim: foregroundAnsi(mixColors(base, BLACK, 0.45), mode),
				core: foregroundAnsi(base, mode),
				shine: foregroundAnsi(mixColors(base, WHITE, 0.6), mode),
			};
		});
		if (paletteCache.size > 8) paletteCache.clear();
		paletteCache.set(key, found);
	}
	return found;
}

// ── The balls ────────────────────────────────────────────────────────────────
interface Ball {
	x: number; // columns
	y: number; // rows
	vx: number; // columns per second
	vy: number; // rows per second
	r: number; // rows
	tone: number; // index of the theme tone
}

const balls: Ball[] = [];
const box = { rows: 0, cols: 0 }; // the panel as it was last drawn

const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);

/** One more ball, from the right wall: the side away from the model list. */
function spawn() {
	const { rows, cols } = box;
	if (rows < 6 || cols < 8) return;
	const max = Math.max(6, Math.min(20, Math.round((rows * cols) / MAX_DENSITY)));
	if (balls.length >= max) return;
	const r = rand(BALL_RADIUS[0], Math.min(BALL_RADIUS[1], Math.max(1.4, Math.min(rows / 7, cols / 16))));
	balls.push({
		x: cols - r * 2 - 0.25,
		y: rows - r - rand(0, rows / 2),
		vx: -rand(5, 14),
		vy: -rand(6, 20),
		r,
		tone: Math.floor(Math.random() * TONES.length),
	});
}

/** Move everything forward by `dt` seconds: gravity, the walls, the floor, and ball on ball. */
function step(dt: number) {
	const { rows, cols } = box;
	if (rows < 4 || cols < 6) return;
	for (const b of balls) {
		b.vy += GRAVITY * dt;
		b.x += b.vx * dt;
		b.y += b.vy * dt;
		const rx = b.r * 2;
		if (b.x - rx < 0) {
			b.x = rx;
			if (b.vx < 0) b.vx = -b.vx * WALL_BOUNCE;
		} else if (b.x + rx > cols) {
			b.x = cols - rx;
			if (b.vx > 0) b.vx = -b.vx * WALL_BOUNCE;
		}
		if (b.y - b.r < 0) {
			b.y = b.r;
			if (b.vy < 0) b.vy = -b.vy * WALL_BOUNCE;
		} else if (b.y + b.r > rows) {
			b.y = rows - b.r;
			if (b.vy > 0) b.vy = -Math.max(b.vy * FLOOR_BOUNCE, rand(KICK[0], KICK[1]));
			b.vx *= 0.997;
		}
	}
	// Equal masses: swap the speeds along the line between the two and push the overlap apart.
	for (let i = 0; i < balls.length; i++) {
		for (let j = i + 1; j < balls.length; j++) {
			const a = balls[i];
			const b = balls[j];
			const dx = (b.x - a.x) / 2;
			const dy = b.y - a.y;
			const reach = a.r + b.r;
			const d2 = dx * dx + dy * dy;
			if (d2 === 0 || d2 >= reach * reach) continue;
			const d = Math.sqrt(d2);
			const nx = dx / d;
			const ny = dy / d;
			const push = (reach - d) / 2;
			a.x -= nx * push * 2;
			a.y -= ny * push;
			b.x += nx * push * 2;
			b.y += ny * push;
			// Speeds along the normal, in rows, where a column is two rows' worth of travel.
			const an = (a.vx / 2) * nx + a.vy * ny;
			const bn = (b.vx / 2) * nx + b.vy * ny;
			if (bn - an >= 0) continue; // already flying apart
			const shared = (an + bn) / 2;
			const an2 = shared + (shared - an) * BALL_BOUNCE;
			const bn2 = shared + (shared - bn) * BALL_BOUNCE;
			a.vx += (an2 - an) * nx * 2;
			a.vy += (an2 - an) * ny;
			b.vx += (bn2 - bn) * nx * 2;
			b.vy += (bn2 - bn) * ny;
		}
	}
}

/** The box as lines of `cols` columns, one shade per cell: dark rim, tone, and a glint up top. */
function draw(theme: Theme, rows: number, cols: number): string[] {
	const shades = palette(theme);
	const glyph: string[][] = Array.from({ length: rows }, () => new Array<string>(cols).fill(" "));
	const code: Array<Array<string | undefined>> = Array.from({ length: rows }, () => new Array<string | undefined>(cols));
	for (const b of balls) {
		const tone = shades[b.tone % shades.length];
		const rx = b.r * 2;
		const top = Math.max(0, Math.floor(b.y - b.r));
		const bottom = Math.min(rows - 1, Math.ceil(b.y + b.r));
		const left = Math.max(0, Math.floor(b.x - rx));
		const right = Math.min(cols - 1, Math.ceil(b.x + rx));
		for (let r = top; r <= bottom; r++) {
			for (let c = left; c <= right; c++) {
				const nx = (c - b.x) / rx;
				const ny = (r - b.y) / b.r;
				if (nx * nx + ny * ny > 1) continue;
				const glint = (nx + 0.35) ** 2 + (ny + 0.5) ** 2 < 0.22;
				glyph[r][c] = "█";
				code[r][c] = glint ? tone.shine : nx * nx + ny * ny > 0.7 ? tone.rim : tone.core;
			}
		}
	}
	return glyph.map((row, r) => {
		let out = "";
		let current = "";
		for (let c = 0; c < cols; c++) {
			const cell = row[c];
			if (cell !== " ") {
				const next = code[r][c] ?? "";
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

/** How many columns the box may take at this terminal width, or 0 when there is no room. */
function panelWidth(width: number): number {
	const room = width - LIST_KEPT - GAP;
	if (room < PANEL_MIN) return 0;
	return Math.min(PANEL_MAX, Math.max(PANEL_MIN, Math.floor(width * PANEL_SHARE)), room);
}

export default function (pi: ExtensionAPI) {
	let enabled = true;
	let selector: Selector | undefined;
	let lastStep = 0;
	let timer: ReturnType<typeof setInterval> | undefined;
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
			if (cols === 0) {
				box.rows = 0;
				box.cols = 0;
				return own.render(width);
			}
			const left = width - cols - GAP;
			const lines = own.render(left);
			box.rows = lines.length;
			box.cols = cols;
			if (balls.length === 0) spawn(); // the box is never empty
			const panel = draw(theme(), lines.length, cols);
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
			// A highlight that moved means the user is looking at more models: one more ball.
			if (enabled && selector === target && target.selectedIndex !== before) spawn();
		};
	};

	const install = (ctx: ExtensionContext) => {
		if (ctx.mode !== "tui") return;
		ctx.ui.setWidget(
			"model-balls",
			(tui) => {
				const root = tui as unknown as { children?: unknown[]; requestRender(): void };
				const theme = () => (ctx.ui as { theme: Theme }).theme;
				clearInterval(timer);
				timer = setInterval(() => {
					const found = findSelector(root);
					if (found !== selector) {
						selector = found;
						balls.length = 0;
						box.rows = 0;
						box.cols = 0;
						lastStep = performance.now();
						if (found) {
							wrap(found, theme);
							root.requestRender();
						}
						return; // the frame that follows gives the box its size
					}
					if (!selector || !enabled) return;
					const now = performance.now();
					const dt = Math.min(STEP_MAX, (now - lastStep) / 1000);
					lastStep = now;
					step(dt);
					root.requestRender();
				}, FRAME_MS);
				timer.unref?.();
				// The box draws itself inside the picker's own render(): this widget is only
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
		balls.length = 0;
		for (const [target, own] of wrapped) {
			target.render = own.render;
			target.handleInput = own.handleInput;
		}
		wrapped.clear();
	});

	pi.registerCommand("model-balls", {
		description: "Turn the bouncing balls beside the model picker off or on",
		handler: async (_args, ctx) => {
			enabled = !enabled;
			if (!enabled) balls.length = 0;
			ctx.ui.notify(enabled ? "Model balls: on" : "Model balls: off", "info");
		},
	});
}

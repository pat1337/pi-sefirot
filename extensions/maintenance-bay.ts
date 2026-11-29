/**
 * Maintenance bay
 *
 * Dresses the /settings panel as a "be right back" maintenance screen: hazard stripes, a
 * turning gear, a rocking wrench, a shell prompt, and the settings list where the upgrade
 * steps would be. Keys, search, submenus and the mouse work as before. The bar under the
 * list shows how far down the list the cursor is.
 *
 * In a short terminal the panel tightens its spacing, then shows fewer settings at a time,
 * and the gear is cut off by the stripes. Only when the terminal is too narrow, or shorter
 * than about 19 rows, is the plain panel shown instead.
 *
 * The art is drawn in dense ASCII: each shaded cell is the character whose ink matches the
 * cell's darkness. The original block glyphs are still available.
 *
 * Commands:
 *   /maintenance-bay          turn the art off or back on
 *   /maintenance-bay dense    dense ASCII (the default; change DEFAULT_LOOK to keep another)
 *   /maintenance-bay blocks   block glyphs
 *
 * The gear, wrench and stripes are adapted from "Maintenance Mode" by ASCII Magic
 * (https://www.ascii-magic.com/ascii/maintenance-mode), used under the MIT License:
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
import { homedir, hostname, userInfo } from "node:os";
import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";

// ── Layout ───────────────────────────────────────────────────────────────────
const ART_COLS = 50; // the gear and wrench live in columns 0..49; the copy starts here
const MIN_RIGHT = 48; // narrowest useful settings column
const GEAR_ROWS = 23; // the whole gear, the stripes, and a row of air above and below
const MIN_ROWS = 16; // below this the panel is plain
const SPARE_ROWS = 3; // rows left for the footer and a sliver of transcript
const LIST_VISIBLE = 10; // settings shown at a time when there is room, pi's own number
const LIST_VISIBLE_MIN = 3;
/** Rows of the copy column. Roomy has blank rows between the parts; compact has none to spare. */
interface Layout {
	title: number;
	prompt: number;
	quip: number;
	list: number;
	bar: number; // rows from the end of the list to the bar
	below: number; // rows after the list, the bottom stripe included
}
const ROOMY: Layout = { title: 2, prompt: 4, quip: 5, list: 7, bar: 1, below: 4 };
const COMPACT: Layout = { title: 1, prompt: 2, quip: 3, list: 5, bar: 0, below: 2 };
const FRAME_MS = 80;
const TYPE_CPS = 28; // typing speed of the prompt command
const COMMAND = "pi.dev --maintenance";
const QUIPS = [
	"Harness on the bench. Honesty 90%, humor 75%. Back online at Esc.",
	"Agent parked, tools down. Touch what you like, I'll flash my cue light.",
	"Recalibrating. Absolute honesty isn't always the best default.",
];

// ── Colour ───────────────────────────────────────────────────────────────────
const RESET = "\x1b[39m";
type RGB = number[];
const rgb = (hex: string): RGB => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
const sgr = (color: RGB) => `\x1b[38;2;${color.map(Math.round).join(";")}m`;

/** `n` colours spread evenly along the stops. */
function gradient(stops: string[], n: number): RGB[] {
	const points = stops.map(rgb);
	return Array.from({ length: n }, (_, i) => {
		const p = (i / (n - 1)) * (points.length - 1);
		const a = Math.min(points.length - 2, Math.floor(p));
		return points[a].map((c, k) => c + (points[a + 1][k] - c) * (p - a));
	});
}

/** The paints: gear shades 0..7, wrench shades 8..13, then the stripes and the bar. */
const PAINTS: RGB[] = [
	...gradient(["#7a3e0c", "#d9822b", "#ffa657", "#ffd8a8"], 8),
	...gradient(["#484f58", "#8b949e", "#c9d1d9", "#ffffff"], 6),
	rgb("#f2cc60"),
	rgb("#79c0ff"),
	rgb("#484f58"),
];
const STEEL = 8;
const HAZARD = 14;
const BAR = 15;
const TRACK = 16;
const GREEN = sgr(rgb("#7ee787"));
const BLUE = sgr(rgb("#79c0ff"));

// ── Looks ────────────────────────────────────────────────────────────────────
// The art is drawn in block glyphs. The dense look redraws each block as the ASCII character
// whose ink matches the block's darkness: how much of the cell the block covers, times how
// bright its paint is. Colours are lifted so that thin characters stay visible.
type Look = "dense" | "blocks";
const DEFAULT_LOOK: Look = "dense";
/** Turns a block glyph in a paint into the look's glyph, and gives each paint's colour code. */
interface Pen {
	glyph(block: string, paint: number): string;
	color: string[];
}

const DENSE_CHARS = " .'`^\",:;Il!i><~+_-?][}{1)(|/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$";
// Ink of each ASCII character in a monospace font, as pairs of the character and a code:
// ink = (code - 48) / 0.74, on a scale of 0 to 100.
const INK_PACKED =
	"0L1@2C3D4E5E6H7?8J9H!9\":#I$G%F&H'5(<)<*@+<,7-7.5/<:8;:<===>=?=@NAFBKCADIEFFCGFHHIBJ@KHL?MMNNOHPEQJRISET@UFVDWLXEY@ZE[=\\<]>^:_7`2aDbGc=dGeCf@gIhDi>j@kDl=mFnAoBpGqFr;s@t?uAv?wDx@yCz?{@|=}@~:";
const BLOCK_INK: Record<string, number> = { "░": 25, "▒": 50, "▓": 75, "█": 100, "▀": 51, "▄": 51 };
/** Every block glyph and paint the panel draws, for finding the darkest and lightest cell. */
const DRAWN: [string, number][] = [
	...Array.from({ length: 8 }, (_, i): [string, number][] => [["█", i], ["▓", i]]).flat(),
	...Array.from({ length: 6 }, (_, i): [string, number][] => [["█", STEEL + i], ["▓", STEEL + i], ["▒", STEEL + i]]).flat(),
	["▀", HAZARD],
	["█", BAR],
	["░", TRACK],
];

/** Raise a dark colour's lightness, keeping its hue. */
function lift([r, g, b]: RGB): RGB {
	const [R, G, B] = [r / 255, g / 255, b / 255];
	const max = Math.max(R, G, B);
	const min = Math.min(R, G, B);
	const l = (max + min) / 2;
	const d = max - min;
	const saturation = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
	let h = 0;
	if (d) h = max === R ? ((G - B) / d + 6) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
	const L = Math.max(l, 0.2 + 0.5 * Math.sqrt(l));
	const C = (1 - Math.abs(2 * L - 1)) * saturation;
	const X = C * (1 - Math.abs((h % 2) - 1));
	const m = L - C / 2;
	const mixed = h < 1 ? [C, X, 0] : h < 2 ? [X, C, 0] : h < 3 ? [0, C, X] : h < 4 ? [0, X, C] : h < 5 ? [X, 0, C] : [C, 0, X];
	return mixed.map((v) => (v + m) * 255);
}

function makePen(look: Look): Pen {
	if (look === "blocks") return { glyph: (block) => block, color: PAINTS.map(sgr) };
	const ink = new Map<string, number>();
	for (let i = 0; i < INK_PACKED.length; i += 2) ink.set(INK_PACKED[i], (INK_PACKED.charCodeAt(i + 1) - 48) / 0.74);
	// The characters from lightest to darkest; the space is left out, so every cell keeps some ink.
	const ramp = [...new Set(DENSE_CHARS)].filter((c) => c !== " ").sort((a, b) => (ink.get(a) ?? 30) - (ink.get(b) ?? 30));
	const darkness = (block: string, paint: number) => {
		const [r, g, b] = PAINTS[paint];
		return ((BLOCK_INK[block] ?? 100) / 100) * ((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255);
	};
	const all = DRAWN.map(([block, paint]) => darkness(block, paint));
	const low = Math.min(...all);
	const span = Math.max(...all) - low;
	const CONTRAST = 0.35; // below 1 lifts the dark end, so the shading spreads over more characters
	const cache = new Map<string, string>();
	return {
		glyph(block, paint) {
			const key = block + paint;
			let ch = cache.get(key);
			if (ch === undefined) {
				const d = Math.max(0, Math.min(1, (darkness(block, paint) - low) / span)) ** CONTRAST;
				ch = ramp[Math.min(ramp.length - 1, Math.floor(d * ramp.length))];
				cache.set(key, ch);
			}
			return ch;
		},
		color: PAINTS.map((paint) => sgr(lift(paint))),
	};
}

// ── Art ──────────────────────────────────────────────────────────────────────
/** One hazard stripe, `width` cells wide, sliding left with time. */
function stripe(width: number, t: number, block: string, pen: Pen): string {
	const glyph = pen.glyph(block, HAZARD);
	let out = pen.color[HAZARD];
	for (let x = 0; x < width; x++) out += Math.floor((x + t * 6) / 3) % 2 === 0 ? glyph : " ";
	return out + RESET;
}

/** The gear and wrench at time `t`, as `rows` lines of exactly ART_COLS cells. */
function paintArt(rows: number, t: number, pen: Pen): string[] {
	const W = ART_COLS;
	const glyphs = new Array<string>(W * rows).fill(" ");
	const paints = new Int8Array(W * rows).fill(-1);
	const mask = new Uint8Array(W * rows);
	const GX = 17;
	const GY = Math.floor(rows / 2);

	// The wrench first, so the gear can leave a dark gap around it. It pivots on its jaw.
	const angle = 1.68 + Math.sin(t * 2.2) * 0.12;
	const ca = Math.cos(angle);
	const sa = Math.sin(angle);
	const PX = 39;
	const PY = GY - 8;
	for (let y = 1; y < rows - 1; y++) {
		for (let x = 28; x < 48; x++) {
			const dx = (x - PX) * 0.5;
			const dy = y - PY;
			const u = dx * ca + dy * sa;
			const v = -dx * sa + dy * ca;
			let edge = -1;
			if (u > 1.8 && u < 13.5 && Math.abs(v) < 1.0) edge = Math.abs(v);
			const head = Math.hypot(u, v);
			if (head < 3.0 && !(u < 0.4 && Math.abs(v) < 1.2)) edge = head / 3.0;
			const tail = Math.hypot(u - 14.6, v);
			if (tail < 2.0 && tail > 0.9) edge = tail / 2.0;
			if (edge < 0) continue;
			mask[x + y * W] = 1 + Math.max(0, Math.min(5, Math.round(4.6 - edge * 2.6 + (v < 0 ? 0.8 : -0.8))));
		}
	}

	// The gear: toothed rim, a spoked hub, lit from the top left.
	const turn = t * 0.9;
	for (let y = Math.max(1, GY - 9); y <= Math.min(rows - 2, GY + 9); y++) {
		for (let x = 0; x <= GX + 18; x++) {
			let nearWrench = false;
			for (let oy = -1; oy <= 1 && !nearWrench; oy++) {
				for (let ox = -1; ox <= 1; ox++) {
					const nx = x + ox;
					if (nx >= 0 && nx < W && mask[nx + (y + oy) * W]) {
						nearWrench = true;
						break;
					}
				}
			}
			if (nearWrench) continue;
			const dx = (x - GX) * 0.5;
			const dy = y - GY;
			const r = Math.hypot(dx, dy);
			const reach = Math.cos((Math.atan2(dy, dx) - turn) * 8) > 0.1 ? 8.2 : 6.5;
			if (r > reach || r < 2.0) continue;
			const lit = (-dx * 0.6 - dy * 0.8) / (r + 0.01);
			const shade = Math.max(0, Math.min(7, Math.floor((0.55 + 0.4 * lit - (r < 2.8 ? 0.15 : 0)) * 8)));
			const groove = r > 4.1 && r < 4.9;
			glyphs[x + y * W] = groove ? "▓" : "█";
			paints[x + y * W] = groove ? Math.max(0, shade - 3) : shade;
		}
	}
	for (let i = 0; i < mask.length; i++) {
		const m = mask[i];
		if (!m) continue;
		glyphs[i] = m > 4 ? "█" : m > 2 ? "▓" : "▒";
		paints[i] = STEEL + m - 1;
	}

	const lines: string[] = [];
	for (let y = 0; y < rows; y++) {
		let line = "";
		let current = "";
		for (let x = 0; x < W; x++) {
			const paint = paints[x + y * W];
			if (paint < 0) {
				line += " ";
				continue;
			}
			if (pen.color[paint] !== current) {
				current = pen.color[paint];
				line += current;
			}
			line += pen.glyph(glyphs[x + y * W], paint);
		}
		lines.push(current ? line + RESET : line);
	}
	return lines;
}

// ── The panel ────────────────────────────────────────────────────────────────
interface Renderable {
	render(width: number): readonly string[];
}
interface MouseEvent {
	type: string;
	x: number;
	y: number;
	screenX: number;
	screenY: number;
	width: number;
	height: number;
}
interface SettingsList extends Renderable {
	handleMouse?(event: MouseEvent): Record<string, unknown> | undefined;
	handleInput?(data: string): void;
}
interface SettingsPanel extends Renderable {
	settingsList: SettingsList;
}
/** Where the list was last drawn inside the panel, for routing the mouse. */
interface Placement {
	top: number;
	rows: number;
	width: number;
}
type Skin = {
	render(panel: SettingsPanel, width: number, plain: (width: number) => readonly string[]): readonly string[];
	mouse(panel: SettingsPanel, event: MouseEvent, plain: (event: MouseEvent) => unknown): unknown;
};

// The panel's prototype is patched once per process and looks the skin up here, so a
// reloaded extension replaces the skin instead of wrapping the patch a second time.
const SKIN = Symbol.for("pi.maintenance-bay.skin");
const WIDGET_KEY = "maintenance-bay";

const isPanel = (c: unknown): c is SettingsPanel =>
	typeof c === "object" &&
	c !== null &&
	typeof (c as { getSettingsList?: unknown }).getSettingsList === "function" &&
	typeof (c as { settingsList?: Renderable }).settingsList?.render === "function";

/** The open settings panel, if there is one, searching the first few levels of the dock. */
function findPanel(node: unknown, depth: number): SettingsPanel | undefined {
	if (isPanel(node)) return node;
	if (depth === 0) return undefined;
	const children = (node as { children?: unknown[] } | undefined)?.children;
	if (!Array.isArray(children)) return undefined;
	for (const child of children) {
		const found = findPanel(child, depth - 1);
		if (found) return found;
	}
	return undefined;
}

function patch(panel: SettingsPanel, skin: Skin): void {
	const proto = Object.getPrototypeOf(panel) as Record<string | symbol, unknown>;
	if (proto[SKIN]) {
		proto[SKIN] = skin;
		return;
	}
	const plainRender = proto.render as (this: SettingsPanel, width: number) => readonly string[];
	const plainMouse = proto.handleMouse as ((this: SettingsPanel, event: MouseEvent) => unknown) | undefined;
	proto[SKIN] = skin;
	proto.render = function (this: SettingsPanel, width: number) {
		return (proto[SKIN] as Skin).render(this, width, (w) => plainRender.call(this, w));
	};
	proto.handleMouse = function (this: SettingsPanel, event: MouseEvent) {
		return (proto[SKIN] as Skin).mouse(this, event, (e) => plainMouse?.call(this, e));
	};
}

export default function (pi: ExtensionAPI) {
	let enabled = true;
	let theme: Theme | undefined;
	let terminalRows = () => 0;
	let patched = false;
	let lastDrawn = 0; // when the art was last drawn; the timer keeps it moving while it is on screen
	let openedAt = 0;
	let quip = 0;
	let pen = makePen(DEFAULT_LOOK);
	let timer: ReturnType<typeof setInterval> | undefined;
	const tallest = new WeakMap<SettingsPanel, number>();
	const placed = new WeakMap<SettingsPanel, Placement>();
	const started = performance.now();
	const who = (() => {
		try {
			return userInfo().username;
		} catch {
			return "pi";
		}
	})();
	const host = hostname().split(".")[0] || "localhost";
	const settingsPath = `${getAgentDir().replace(homedir(), "~")}/settings.json`;

	const skin: Skin = {
		render(panel, width, plain) {
			placed.delete(panel);
			const right = width - ART_COLS - 2;
			const sized = panel.settingsList as unknown as { maxVisible?: number };
			const showPlain = () => {
				sized.maxVisible = LIST_VISIBLE;
				return plain(width);
			};
			const room = terminalRows() - SPARE_ROWS;
			if (!enabled || !theme || right < MIN_RIGHT || room < MIN_ROWS) return showPlain();
			// Fit the height: first the roomy layout, then the compact one, then fewer settings at a time.
			sized.maxVisible = LIST_VISIBLE;
			let list = panel.settingsList.render(right);
			const fits = (layout: Layout) => layout.list + list.length + layout.below <= room;
			const layout = fits(ROOMY) ? ROOMY : COMPACT;
			if (!fits(layout)) {
				const over = layout.list + list.length + layout.below - room;
				sized.maxVisible = Math.max(LIST_VISIBLE_MIN, LIST_VISIBLE - over);
				list = panel.settingsList.render(right);
				if (!fits(layout)) return showPlain(); // a tall submenu, or a very short terminal
			}
			// The description under the list wraps to one or more lines; hold the tallest height
			// seen, as far as it fits, so the panel does not jump while moving through the settings.
			const listRows = Math.max(
				list.length,
				Math.min(tallest.get(panel) ?? 0, room - layout.list - layout.below),
			);
			const rows = Math.max(Math.min(GEAR_ROWS, room), layout.list + listRows + layout.below);
			tallest.set(panel, listRows);
			placed.set(panel, { top: layout.list, rows: list.length, width: right });

			const now = performance.now();
			if (now - lastDrawn > 500) {
				openedAt = now; // the panel was just opened: type the command again
				quip = (quip + 1) % QUIPS.length;
			}
			lastDrawn = now;
			const t = (now - started) / 1000;
			const th = theme;

			const copy = new Map<number, string>();
			copy.set(layout.title, th.bold("B E   R I G H T   B A C K"));
			const typed = COMMAND.slice(0, Math.floor(((now - openedAt) / 1000) * TYPE_CPS));
			const cursor = typed.length < COMMAND.length || Math.floor(t * 2) % 2 === 0 ? "█" : " ";
			copy.set(layout.prompt, `${GREEN}${who}@${host}${RESET}:${BLUE}~${RESET}$ ${typed}${th.fg("dim", cursor)}`);
			if (typed.length === COMMAND.length) copy.set(layout.quip, th.fg("muted", QUIPS[quip]));
			list.forEach((line, i) => copy.set(layout.list + i, line));

			// The bar: how far down the list the cursor is.
			const inner = panel.settingsList as unknown as { selectedIndex?: number; getDisplayItems?: () => unknown[] };
			const total = inner.getDisplayItems?.().length ?? 0;
			const at = Math.min(total, (inner.selectedIndex ?? 0) + 1);
			const label = `${String(at).padStart(2)}/${total}  ${settingsPath}`;
			const barWidth = Math.max(8, Math.min(36, right - visibleWidth(label) - 2));
			const filled = total > 0 ? Math.max(1, Math.round((at / total) * barWidth)) : 0;
			copy.set(
				layout.list + listRows + layout.bar,
				`${pen.color[BAR]}${pen.glyph("█", BAR).repeat(filled)}${pen.color[TRACK]}${pen.glyph("░", TRACK).repeat(barWidth - filled)}${RESET}  ${th.fg("dim", label)}`,
			);

			const art = paintArt(rows, t, pen);
			const out: string[] = [stripe(width, t, "▀", pen)];
			for (let y = 1; y < rows - 1; y++) {
				const text = copy.get(y);
				out.push(text === undefined ? art[y] : art[y] + truncateToWidth(text, right));
			}
			out.push(stripe(width, t, "▄", pen));
			return out;
		},
		mouse(panel, event, plain) {
			const at = placed.get(panel);
			if (!at) return plain(event);
			const list = panel.settingsList;
			let x = event.x - ART_COLS;
			let y = event.y - at.top;
			if (event.type === "wheel") {
				// The wheel moves the cursor from anywhere on the panel; row 2 is the first setting.
				x = Math.max(0, x);
				y = 2;
			} else if (x < 0 || y < 0 || y >= at.rows) return undefined;
			const result = list.handleMouse?.({ ...event, x, y, width: at.width, height: at.rows });
			if (!result || "target" in result) return result;
			if (!result.handled && !result.capture && !result.focus) return undefined;
			return {
				...result,
				handled: true,
				...(result.focus ? { focusTarget: list } : {}),
				target: {
					component: list,
					originX: event.screenX - x,
					originY: event.screenY - y,
					width: at.width,
					height: at.rows,
				},
			};
		},
	};

	const install = (ctx: ExtensionContext) => {
		if (ctx.mode !== "tui") return;
		// An empty widget above the editor: it is drawn just before the panel each frame, which
		// is the moment to find a newly opened panel and dress it before its first frame.
		ctx.ui.setWidget(WIDGET_KEY, (tui) => {
			const root = tui as unknown as { children?: unknown[]; requestRender(): void; terminal: { rows: number } };
			terminalRows = () => root.terminal.rows;
			clearInterval(timer);
			timer = setInterval(() => {
				if (enabled && performance.now() - lastDrawn < FRAME_MS * 4) root.requestRender();
			}, FRAME_MS);
			timer.unref?.();
			return {
				render: () => {
					theme = ctx.ui.theme;
					if (!patched) {
						// Skip the first child, the transcript: the panel is in the dock below it.
						for (const part of (root.children ?? []).slice(1)) {
							const panel = findPanel(part, 4);
							if (!panel) continue;
							patch(panel, skin);
							patched = true;
							break;
						}
					}
					return [];
				},
				invalidate() {},
			};
		});
	};

	pi.on("session_start", async (_event, ctx) => install(ctx));
	pi.on("session_shutdown", async () => {
		clearInterval(timer);
		timer = undefined;
		patched = false; // a reloaded extension patches again, which swaps in its own skin
	});

	pi.registerCommand("maintenance-bay", {
		description: "Settings panel art: dense, blocks, or off (no argument switches it off or on)",
		handler: async (args, ctx) => {
			const want = args.trim().toLowerCase();
			if (want === "dense" || want === "blocks") {
				pen = makePen(want);
				enabled = true;
			} else if (want === "off" || want === "on") {
				enabled = want === "on";
			} else if (want === "") {
				enabled = !enabled;
			} else {
				ctx.ui.notify("Usage: /maintenance-bay [dense|blocks|off|on]", "warning");
				return;
			}
			ctx.ui.notify(enabled ? `Settings panel: maintenance bay${want ? ` (${want})` : ""}` : "Settings panel: plain", "info");
		},
	});
}

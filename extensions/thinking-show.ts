/**
 * Thinking show
 *
 * While the thinking level dialog is open, one of the thinking animations plays beside it, on
 * the right: bouncing balls, a low flight over a gridded landscape, a puzzle cube turning its
 * layers, a Klein bottle, a double helix or sand gathering into Chladni figures — the flight,
 * the cube and the helix in ASCII, the bottle in dense ASCII. They play in the theme's own
 * colours, and every move of the highlight — up or down, or typing a filter —
 * shuffles to another one, so the dialog shows its whole set while you choose.
 *
 * The dialog is narrowed to make room for it, and the drawing fills the dialog's height. When
 * the terminal is too narrow for both, the dialog is left as it is.
 *
 * Commands:
 *   /thinking-show   turn the show beside the thinking dialog off or on
 */
import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { foregroundAnsi, mixColors, truncateToWidth, type Color } from "@earendil-works/pi-tui";
import { SHOWS, shuffler, type Frame, type Show } from "./shows/shows.ts";

const FRAME_MS = 60;
const GAP = 2; // columns kept clear between the dialog and the drawing
const PANEL_MIN = 26; // the drawings need at least this many columns
const PANEL_MAX = 56;
const PANEL_SHARE = 0.38; // of the terminal's width, when that is less than PANEL_MAX
const DIALOG_KEPT = 52; // columns the dialog always keeps
const RESET = "\x1b[39m";

// ── Colour ───────────────────────────────────────────────────────────────────
const WHITE: Color = { kind: "rgb", r: 255, g: 255, b: 255 };
const BLACK: Color = { kind: "rgb", r: 0, g: 0, b: 0 };
const codeCache = new Map<string, Map<string, string>>();

const luminance = (hex: string) => {
	const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
	return (0.3 * r + 0.59 * g + 0.11 * b) / 255;
};

/**
 * The ansi colour for every key of a show: the theme colour its key stands for, darkened for
 * the keys that were dark in the drawing and lifted towards white for the bright ones, so the
 * shading the drawing was built with survives the change of palette.
 */
function codes(theme: Theme, show: Show): Map<string, string> {
	const key = `${theme.name ?? ""}\0${theme.getColorMode()}\0${show.name}`;
	let found = codeCache.get(key);
	if (!found) {
		const mode = theme.getColorMode();
		found = new Map();
		for (const [k, hex] of Object.entries(show.pal)) {
			const token = show.tokens[k];
			const base = token ? theme.colors[token] : undefined;
			if (!base) continue;
			const lum = luminance(hex);
			const shaded = lum < 0.5 ? mixColors(base, BLACK, 0.7 * (1 - lum * 2)) : mixColors(base, WHITE, 0.55 * ((lum - 0.5) / 0.5) ** 1.4);
			found.set(k, foregroundAnsi(shaded, mode));
		}
		if (codeCache.size > 12) codeCache.clear();
		codeCache.set(key, found);
	}
	return found;
}

/** A frame as lines, with the colour of each key changed only where it differs from the cell before. */
function lines(frame: Frame, tone: Map<string, string>): string[] {
	const out: string[] = [];
	for (let r = 0; r < frame.rows; r++) {
		let line = "";
		let current = "";
		for (let c = 0; c < frame.cols; c++) {
			const i = r * frame.cols + c;
			const ch = frame.ch[i];
			if (ch !== " ") {
				const code = tone.get(frame.key[i]) ?? "";
				if (code !== current) {
					line += code;
					current = code;
				}
			}
			line += ch;
		}
		out.push(current ? line + RESET : line);
	}
	return out;
}

// ── The dialog ───────────────────────────────────────────────────────────────
/** The parts of pi's thinking selector this reads and wraps. */
interface Selector {
	render(width: number): string[];
	handleInput(data: string): void;
	getSelectList?(): { getSelectedItem?(): { value?: string } | null };
}

const isThinkingSelector = (c: unknown): c is Selector =>
	typeof c === "object" && c !== null && typeof (c as Selector).getSelectList === "function" && typeof (c as Selector).render === "function";

function findSelector(node: unknown, depth = 6): Selector | undefined {
	if (typeof node !== "object" || node === null) return undefined;
	if (isThinkingSelector(node)) return node;
	if (depth === 0) return undefined;
	const children = (node as { children?: unknown[] }).children;
	if (!Array.isArray(children)) return undefined;
	for (const child of children) {
		const found = findSelector(child, depth - 1);
		if (found) return found;
	}
	return undefined;
}

/** How many columns the drawing may take at this terminal width, or 0 when there is no room. */
function panelWidth(width: number): number {
	const room = width - DIALOG_KEPT - GAP;
	if (room < PANEL_MIN) return 0;
	return Math.min(PANEL_MAX, Math.max(PANEL_MIN, Math.floor(width * PANEL_SHARE)), room);
}


export default function (pi: ExtensionAPI) {
	let enabled = true;
	let selector: Selector | undefined;
	// The next drawing: all of them in turn, in a new order each time round.
	const pick = shuffler(SHOWS.map((s) => s.name));
	let showing = SHOWS[0].name; // the drawing that is playing: picked when the dialog opens
	let since = performance.now(); // when it started: each drawing plays from its beginning
	let timer: ReturnType<typeof setInterval> | undefined;
	const pieces = new Map<string, (t: number) => Frame>(); // one per drawing and size
	const wrapped = new Map<Selector, { render: Selector["render"]; handleInput: Selector["handleInput"] }>();

	/** The drawing as lines for a panel `rows` tall and `cols` wide, right now. */
	const panel = (theme: Theme, rows: number, cols: number): string[] => {
		const key = `${showing}@${cols}x${rows}`;
		let piece = pieces.get(key);
		if (!piece) {
			if (pieces.size > 12) pieces.clear();
			piece = (SHOWS.find((s) => s.name === showing) ?? SHOWS[0]).make(cols, rows);
			pieces.set(key, piece);
		}
		const show = SHOWS.find((s) => s.name === showing) ?? SHOWS[0];
		return lines(piece((performance.now() - since) / 1000), codes(theme, show));
	};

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
			const inner = own.render(left);
			// Too short to hold a drawing: leave the dialog alone.
			if (inner.length < 5) return own.render(width);
			const art = panel(theme(), inner.length, cols);
			// The dialog pads some of its lines with spaces and leaves others empty: both get the
			// full width back, so the drawing always starts at the same column.
			return inner.map((line, r) => truncateToWidth(line, left, "", true) + " ".repeat(GAP) + art[r]);
		};
		target.handleInput = (data: string) => {
			const before = target.getSelectList?.()?.getSelectedItem?.()?.value;
			own.handleInput(data);
			const after = target.getSelectList?.()?.getSelectedItem?.()?.value;
			// Another level highlighted: another drawing.
			if (enabled && selector === target && after !== before) {
				showing = pick();
				since = performance.now();
			}
		};
	};

	const install = (ctx: ExtensionContext) => {
		if (ctx.mode !== "tui") return;
		ctx.ui.setWidget(
			"thinking-show",
			(tui) => {
				const root = tui as unknown as { children?: unknown[]; requestRender(): void };
				const theme = () => (ctx.ui as { theme: Theme }).theme;
				clearInterval(timer);
				timer = setInterval(() => {
					const found = findSelector(root);
					if (found !== selector) {
						selector = found;
						// The dialog opened: the next drawing. (Closing it takes none from the round.)
						if (found) {
							showing = pick();
							since = performance.now();
							wrap(found, theme);
							root.requestRender();
						}
						return;
					}
					if (!selector || !enabled) return;
					root.requestRender();
				}, FRAME_MS);
				timer.unref?.();
				// The drawing is part of the dialog's own render(): this widget is only here to
				// have the TUI and to drive the frames.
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
		for (const [target, own] of wrapped) {
			target.render = own.render;
			target.handleInput = own.handleInput;
		}
		wrapped.clear();
	});

	pi.registerCommand("thinking-show", {
		description: "Turn the show beside the thinking dialog off or on",
		handler: async (_args, ctx) => {
			enabled = !enabled;
			ctx.ui.notify(enabled ? "Thinking show: on" : "Thinking show: off", "info");
		},
	});
}

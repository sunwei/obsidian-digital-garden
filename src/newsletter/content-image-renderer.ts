/**
 * Draws newsletter diagrams and math with the libraries Obsidian already ships.
 * `@mdfriday/core` decides what to draw and where the images go.
 */
import { finishRenderMath, loadMathJax, loadMermaid, renderMath } from 'obsidian';
import type { NewsletterBlockImage, NewsletterBlockRenderer, NewsletterContentBlock } from '@mdfriday/core';

const SVG_NS = 'http://www.w3.org/2000/svg';
const PIXEL_RATIO = 2;
/** Enough for a sharp full-width image; keeps large diagrams small to download. */
const MAX_BITMAP_WIDTH = 1600;
const MAX_BITMAP_HEIGHT = 8000;
/** The padding leaves room for strokes that reach past the formula's box. */
const MATH_STYLE =
	'box-sizing:border-box;padding:3px 1px;margin:0;color:#18181b;font:16px/0 -apple-system,"Segoe UI",Arial,sans-serif;white-space:nowrap;text-align:left';
/** Cell for one font sample on the math sheet. */
const SAMPLE_SIZE = 36;
const FONT_TIMEOUT_MS = 5000;

interface MermaidLike {
	render(id: string, source: string): Promise<{ svg: string }>;
}

async function loadSvg(svg: Element): Promise<HTMLImageElement> {
	const image = new Image();
	image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
	await image.decode();
	return image;
}

function createCanvas(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
	const canvas = createEl('canvas');
	canvas.width = Math.max(1, Math.round(width));
	canvas.height = Math.max(1, Math.round(height));
	const ctx = canvas.getContext('2d', { willReadFrequently: true });
	if (!ctx) throw new Error('Canvas is not available.');
	return { canvas, ctx };
}

/** PNG of the `width` x `height` area that starts `top` pixels down the image. */
async function toPng(image: HTMLImageElement, width: number, height: number, top = 0): Promise<Uint8Array> {
	const scale = Math.min(PIXEL_RATIO, MAX_BITMAP_WIDTH / width, MAX_BITMAP_HEIGHT / height);
	const { canvas, ctx } = createCanvas(width * scale, height * scale);
	// Email apps with a dark background would hide dark lines on a transparent image.
	ctx.fillStyle = '#ffffff';
	ctx.fillRect(0, 0, canvas.width, canvas.height);
	ctx.scale(scale, scale);
	ctx.drawImage(image, 0, -top, image.width, image.height);
	const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
	if (!blob) throw new Error('Could not encode the image.');
	return new Uint8Array(await blob.arrayBuffer());
}

let diagramCount = 0;

async function drawDiagram(mermaid: MermaidLike, source: string): Promise<NewsletterBlockImage> {
	const id = `mdf-newsletter-diagram-${++diagramCount}`;
	try {
		const { svg: markup } = await mermaid.render(id, source);
		const svg = new DOMParser().parseFromString(markup, 'text/html').querySelector('svg');
		const box = svg?.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
		if (!svg || !box || !(box[2] > 0) || !(box[3] > 0)) throw new Error('The diagram has no size.');
		const [, , width, height] = box;
		svg.setAttribute('width', String(width));
		svg.setAttribute('height', String(height));
		return { png: await toPng(await loadSvg(svg), width, height), width, height };
	} finally {
		// Mermaid leaves its scratch element behind when the source has an error.
		document.getElementById(id)?.remove();
		document.getElementById(`d${id}`)?.remove();
	}
}

const fontData = new Map<string, Promise<string>>();

async function readFont(url: string): Promise<string> {
	// MathJax fonts are app:// files inside Obsidian. requestUrl only accepts http and https.
	const blob = await (await fetch(url)).blob();
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(reader.result as string);
		reader.onerror = () => reject(new Error(`Could not read ${url}`));
		reader.readAsDataURL(blob);
	});
}

function fontDataUrl(url: string): Promise<string> {
	const data = fontData.get(url) ?? readFont(url);
	fontData.set(url, data);
	data.catch(() => fontData.delete(url));
	return data;
}

/** MathJax rules with the given fonts embedded: an SVG image cannot load outside files. */
async function mathCss(families: Iterable<string>): Promise<string> {
	const used = new Set(families);
	const css: string[] = [];
	for (const sheet of Array.from(document.styleSheets)) {
		if (!(sheet.ownerNode instanceof HTMLStyleElement) || !sheet.ownerNode.textContent?.includes('mjx-')) continue;
		for (const rule of Array.from(sheet.cssRules)) {
			if (!(rule instanceof CSSFontFaceRule)) {
				css.push(rule.cssText);
				continue;
			}
			const family = rule.style.getPropertyValue('font-family').replace(/["']/g, '').trim();
			const url = /url\(\s*["']?([^"')]+)["']?\s*\)/.exec(rule.cssText)?.[1];
			if (!url || !used.has(family)) continue;
			const data = url.startsWith('data:') ? url : await fontDataUrl(new URL(url, document.baseURI).href);
			css.push(rule.cssText.replace(url, data));
		}
	}
	return css.join('\n');
}

/** Every math font in use, with one visible character to test it (empty when there is none). */
function fontSamples(host: HTMLElement): Map<string, string> {
	const samples = new Map<string, string>();
	host.querySelectorAll('mjx-c').forEach((glyph) => {
		const text = glyph.textContent ?? '';
		const visible = /[\p{L}\p{N}\p{P}\p{S}]/u.test(text) ? text : '';
		const families = getComputedStyle(glyph).fontFamily.split(',').map((name) => name.replace(/["']/g, '').trim());
		families.forEach((family, index) => {
			if (!family.startsWith('MJX')) return;
			// The last family in the list is the one that holds the glyph.
			const sample = index === families.length - 1 ? visible : '';
			samples.set(family, samples.get(family) || sample);
		});
	});
	return samples;
}

interface Formula {
	id: string;
	box: HTMLElement;
	width: number;
	height: number;
	depth: number;
}

function addStyle(el: HTMLElement, css: string): void {
	el.setAttribute('style', `${el.getAttribute('style') ?? ''};${css}`);
}

function typesetFormula(
	host: HTMLElement,
	block: NewsletterContentBlock,
): { id: string; box: HTMLElement; baseline: HTMLElement } {
	const box = host.createDiv().createDiv({ attr: { style: `${MATH_STYLE};display:inline-block` } });
	box.appendChild(renderMath(block.source, block.display === 'block'));
	const container = box.querySelector<HTMLElement>('mjx-container');
	if (!container || box.querySelector('mjx-merror')) {
		box.remove();
		throw new Error(`Invalid formula: ${block.source}`);
	}
	addStyle(container, 'margin:0');
	box.querySelectorAll('mjx-assistive-mml').forEach((el) => el.remove());
	const baseline = box.createSpan({ attr: { style: 'display:inline-block;width:0;height:0' } });
	return { id: block.id, box, baseline };
}

/** Inline spacing comes from a font of blanks, which a sample cannot test. Keep the measured widths instead. */
function fixBreakWidths(box: HTMLElement): void {
	const breaks = Array.from(box.querySelectorAll<HTMLElement>('mjx-break'));
	const widths = breaks.map((el) => el.getBoundingClientRect().width);
	breaks.forEach((el, index) => {
		el.replaceWith(createSpan({ attr: { style: `display:inline-block;width:${widths[index]}px;height:0` } }));
	});
}

/** All formulas in one SVG, so its stylesheet and fonts load once. Samples first, then one formula per row. */
function mathSheet(formulas: Formula[], samples: [string, string][], css: string): SVGSVGElement {
	const sheet = createDiv();
	for (const [family, text] of samples) {
		const style = `height:${SAMPLE_SIZE}px;overflow:hidden;text-indent:${SAMPLE_SIZE / 3}px;font:20px/${SAMPLE_SIZE}px ${family}`;
		sheet.createDiv({ text, attr: { style } });
	}
	let height = samples.length * SAMPLE_SIZE;
	for (const formula of formulas) {
		const copy = formula.box.cloneNode(true) as HTMLElement;
		copy.setAttribute('style', `${MATH_STYLE};display:block;width:${formula.width}px;height:${formula.height}px`);
		sheet.appendChild(copy);
		height += formula.height;
	}
	const svg = document.createElementNS(SVG_NS, 'svg');
	svg.setAttribute('width', String(Math.max(SAMPLE_SIZE, ...formulas.map((formula) => formula.width))));
	svg.setAttribute('height', String(height));
	const style = document.createElementNS(SVG_NS, 'style');
	style.textContent = css;
	const frame = document.createElementNS(SVG_NS, 'foreignObject');
	frame.setAttribute('width', '100%');
	frame.setAttribute('height', '100%');
	frame.appendChild(sheet);
	svg.append(style, frame);
	return svg;
}

/**
 * Embedded fonts load after the image does, and their text stays invisible until then.
 * Each sample cell at the top of the sheet shows ink once its font is ready.
 */
async function waitForFonts(image: HTMLImageElement, count: number): Promise<void> {
	if (!count) return;
	const deadline = Date.now() + FONT_TIMEOUT_MS;
	for (;;) {
		const { ctx } = createCanvas(SAMPLE_SIZE, SAMPLE_SIZE * count);
		ctx.drawImage(image, 0, 0, image.width, image.height);
		let ready = 0;
		for (let i = 0; i < count; i++) {
			const { data } = ctx.getImageData(0, i * SAMPLE_SIZE, SAMPLE_SIZE, SAMPLE_SIZE);
			if (data.some((value) => value > 0)) ready++;
		}
		if (ready === count) return;
		if (Date.now() > deadline) throw new Error('Math fonts did not load.');
		await new Promise((resolve) => window.setTimeout(resolve, 30));
	}
}

async function drawMath(blocks: NewsletterContentBlock[], out: Map<string, NewsletterBlockImage>): Promise<void> {
	await loadMathJax();
	const host = document.body.createDiv({
		attr: { 'aria-hidden': 'true', style: 'position:absolute;left:-10000px;top:0;width:2000px' },
	});
	try {
		const typeset: ReturnType<typeof typesetFormula>[] = [];
		for (const block of blocks) {
			try {
				typeset.push(typesetFormula(host, block));
			} catch (error) {
				console.warn('[newsletter] formula not drawn', error);
			}
		}
		if (!typeset.length) return;

		// MathJax adds glyph rules while it renders, so styles and fonts are read once at the end.
		await finishRenderMath();
		host.getBoundingClientRect();
		await document.fonts.ready;

		const formulas = typeset.map(({ id, box, baseline }): Formula => {
			const rect = box.getBoundingClientRect();
			const container = box.querySelector<HTMLElement>('mjx-container');
			if (container) addStyle(container, `font-size:${getComputedStyle(container).fontSize}`);
			const height = Math.ceil(rect.height);
			const depth = rect.top + height - baseline.getBoundingClientRect().bottom;
			fixBreakWidths(box);
			return { id, box, width: Math.ceil(rect.width), height, depth };
		});
		const fonts = fontSamples(host);
		const samples = Array.from(fonts).filter(([, text]) => text);
		const image = await loadSvg(mathSheet(formulas, samples, await mathCss(fonts.keys())));
		await waitForFonts(image, samples.length);

		let top = samples.length * SAMPLE_SIZE;
		for (const { id, width, height, depth } of formulas) {
			out.set(id, { png: await toPng(image, width, height, top), width, height, depth });
			top += height;
		}
	} finally {
		host.remove();
	}
}

/** A block that cannot be drawn is left out, and the email shows its source. */
export const obsidianBlockRenderer: NewsletterBlockRenderer = {
	async renderBlocks(blocks) {
		const out = new Map<string, NewsletterBlockImage>();
		const diagrams = blocks.filter((block) => block.kind === 'mermaid');
		const formulas = blocks.filter((block) => block.kind === 'math');
		if (diagrams.length) {
			try {
				const mermaid = (await loadMermaid()) as MermaidLike;
				for (const block of diagrams) {
					try {
						out.set(block.id, await drawDiagram(mermaid, block.source));
					} catch (error) {
						console.warn('[newsletter] diagram not drawn', error);
					}
				}
			} catch (error) {
				console.warn('[newsletter] diagrams are not available', error);
			}
		}
		if (formulas.length) {
			await drawMath(formulas, out).catch((error) => console.warn('[newsletter] math is not available', error));
		}
		return out;
	},
};

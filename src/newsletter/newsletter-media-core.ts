/**
 * Pure rewriting of note media for email. Vault access is injected by the caller.
 */

const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif']);
const ATTACHMENT_EXT = new Set(['mp4', 'webm', 'mov', 'mp3', 'wav', 'ogg', 'm4a', 'pdf']);

export const NEWSLETTER_NOTE_MEDIA_DIR = 'media/note';
export const NEWSLETTER_AUTHOR_MEDIA_DIR = 'media/_author';

export interface ResolvedNewsletterMedia {
	/** Vault-relative path. */
	vaultPath: string;
	/** Path under the issue's static dir. */
	stagedPath: string;
}

function extensionOf(p: string): string {
	const m = /\.([A-Za-z0-9]+)$/.exec(p);
	return m ? m[1].toLowerCase() : '';
}

export function isNewsletterMediaPath(p: string): boolean {
	const ext = extensionOf(p);
	return IMAGE_EXT.has(ext) || ATTACHMENT_EXT.has(ext);
}

function isExternal(target: string): boolean {
	return /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(target);
}

function decode(target: string): string {
	try {
		return decodeURIComponent(target);
	} catch {
		return target;
	}
}

/**
 * ASCII-only staged path. The index keeps names unique after spaces and
 * non-Latin characters are dropped.
 */
export function newsletterStagedPath(dir: string, vaultPath: string, index?: number): string {
	const base = vaultPath.split('/').pop() ?? vaultPath;
	const ext = extensionOf(base);
	const stem =
		base
			.replace(/\.[A-Za-z0-9]+$/, '')
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '')
			.slice(0, 48) || 'file';
	const name = index === undefined ? stem : `${index + 1}-${stem}`;
	return `${dir}/${name}${ext ? `.${ext}` : ''}`;
}

function escapeAttr(value: string): string {
	return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeLabel(value: string): string {
	return value.replace(/[[\]\\]/g, '');
}

/** Splits Obsidian's `alt|300` or `300x200` sizing suffix. */
function splitSize(label: string): { alt: string; width: string; height: string } {
	const m = /^(?:([\s\S]*?)\|)?\s*(\d+)(?:x(\d+))?\s*$/.exec(label);
	if (!m) return { alt: label.trim(), width: '', height: '' };
	return { alt: (m[1] ?? '').trim(), width: m[2], height: m[3] ?? '' };
}

function renderMedia(media: ResolvedNewsletterMedia, label: string): string {
	const { alt, width, height } = splitSize(label);
	if (!IMAGE_EXT.has(extensionOf(media.stagedPath))) {
		const name = alt || media.vaultPath.split('/').pop() || media.stagedPath;
		return `[${escapeLabel(name)}](${media.stagedPath})`;
	}
	if (width) {
		const h = height ? ` height="${height}"` : '';
		return `<img src="${media.stagedPath}" alt="${escapeAttr(alt)}" width="${width}"${h}>`;
	}
	return `![${escapeLabel(alt)}](${media.stagedPath})`;
}

const TOKEN_RE =
	// fenced code, inline code
	/(^|\n)([ \t]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n[ \t]*\3[`~]*[ \t]*(?=\r?\n|$)|$)|(`+)[^`\n]*?\4|(!?)\[\[([^\]\n]+?)\]\]|(!?)\[([^\]\n]*)\]\(\s*(?:<([^>\n]+)>|([^\s)]+))(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*\)|<img\b[^>]*>/gi;

/**
 * Rewrites local media references in a note body to staged paths.
 * Images become standard Markdown images (or `<img>` when sized); other media become links.
 */
export function rewriteNewsletterMedia(
	body: string,
	resolve: (target: string) => ResolvedNewsletterMedia | null,
): { body: string; missing: string[] } {
	const missing = new Set<string>();

	const lookup = (raw: string): ResolvedNewsletterMedia | null => {
		const target = decode(raw.trim().split(/[?#]/)[0] ?? '');
		if (!target || isExternal(raw.trim()) || !isNewsletterMediaPath(target)) return null;
		const media = resolve(target);
		if (!media) missing.add(target);
		return media;
	};

	const out = body.replace(TOKEN_RE, (full: string, ...g: Array<string | undefined>) => {
		const [, , , code, wikiBang, wiki, mdBang, mdAlt, mdAngle, mdPlain] = g;
		if (g[2] || code) return full;

		if (wiki !== undefined) {
			const pipe = wiki.indexOf('|');
			const target = (pipe >= 0 ? wiki.slice(0, pipe) : wiki).replace(/\\$/, '');
			const label = pipe >= 0 ? wiki.slice(pipe + 1) : '';
			const media = lookup(target);
			if (!media) return full;
			if (!wikiBang) {
				const name = label || media.vaultPath.split('/').pop() || media.stagedPath;
				return `[${escapeLabel(name)}](${media.stagedPath})`;
			}
			return renderMedia(media, label);
		}

		const mdTarget = mdAngle ?? mdPlain;
		if (mdTarget !== undefined) {
			const media = lookup(mdTarget);
			if (!media) return full;
			if (!mdBang) return `[${mdAlt ?? ''}](${media.stagedPath})`;
			return renderMedia(media, mdAlt ?? '');
		}

		return full.replace(/(\bsrc\s*=\s*)(?:"([^"]*)"|'([^']*)')/i, (attr, prefix: string, dq?: string, sq?: string) => {
			const media = lookup(dq ?? sq ?? '');
			return media ? `${prefix}"${media.stagedPath}"` : attr;
		});
	});

	return { body: out, missing: Array.from(missing) };
}

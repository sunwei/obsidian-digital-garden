/**
 * Pure newsletter logic for Obsidian Digital Garden (zero Obsidian runtime imports).
 * Unit-tested with `node --test`.
 */
import type { NewsletterCampaignDetail } from '@mdfriday/core';
import type { CatalogEntry } from '../theme/types';

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ParsedNewsletterNote {
	title: string;
	subject: string;
	previewText: string;
	date: string;
	bodyWithoutFrontmatter: string;
}

export function slugifyNewsletterIssue(raw: string): string {
	const cleaned = raw
		.trim()
		.toLowerCase()
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 64);
	return cleaned || `issue-${Date.now().toString(36)}`;
}

/**
 * Extracts title/subject/previewText/date from Markdown YAML frontmatter (if present)
 * and falls back cleanly to the first H1 or filename.
 */
export function parseNoteForNewsletter(
	rawMarkdown: string,
	fallbackTitle: string,
	now: Date = new Date(),
): ParsedNewsletterNote {
	const fallback = fallbackTitle.trim() || 'Untitled issue';
	let fmRaw = '';
	let body = rawMarkdown;

	const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(rawMarkdown);
	if (fmMatch) {
		fmRaw = fmMatch[1] ?? '';
		body = rawMarkdown.slice(fmMatch[0].length);
	}

	const fields = parseSimpleYamlScalars(fmRaw);
	const h1Match = /^#\s+(.+?)\s*$/m.exec(body);
	const title =
		fields.title ||
		(h1Match?.[1]?.trim() ?? '') ||
		fallback;
	const subject = fields.subject || title;
	const previewText =
		fields.preview_text ||
		fields.previewText ||
		fields.description ||
		fields.subtitle ||
		extractLeadSentence(body);
	const date = fields.date || formatIsoDate(now);

	return {
		title,
		subject,
		previewText,
		date,
		bodyWithoutFrontmatter: body,
	};
}

/**
 * Produces normalized Markdown with YAML frontmatter suitable for Foundry SSG (`essay` theme).
 */
export function buildNewsletterMarkdownWithFrontmatter(
	rawMarkdown: string,
	opts: { title: string; subtitle?: string; date?: string },
): string {
	const parsed = parseNoteForNewsletter(rawMarkdown, opts.title);
	const title = opts.title.trim() || parsed.title;
	const date = opts.date?.trim() || parsed.date;
	const subtitle = opts.subtitle?.trim() || '';

	const lines = [
		'---',
		`title: ${yamlQuote(title)}`,
		`date: ${yamlQuote(date)}`,
	];
	if (subtitle) {
		lines.push(`description: ${yamlQuote(subtitle)}`);
	}
	lines.push('---', '');

	return `${lines.join('\n')}${parsed.bodyWithoutFrontmatter.replace(/^\r?\n/, '')}`;
}

/**
 * Splits a comma/whitespace/newline-separated list of test recipient emails,
 * returning deduplicated valid addresses (max 10) and invalid tokens.
 */
export function parseTestEmailsInput(raw: string): { valid: string[]; invalid: string[] } {
	const tokens = raw
		.split(/[\s,;]+/)
		.map((s) => s.trim().toLowerCase())
		.filter(Boolean);
	const seen = new Set<string>();
	const valid: string[] = [];
	const invalid: string[] = [];

	for (const token of tokens) {
		if (seen.has(token)) continue;
		seen.add(token);
		if (SIMPLE_EMAIL_RE.test(token)) {
			if (valid.length < 10) valid.push(token);
		} else {
			invalid.push(token);
		}
	}
	return { valid, invalid };
}

/**
 * Selects the default newsletter theme from the catalog (`essay` preferred, else any `newsletter` kind).
 */
export function pickNewsletterTheme(entries: CatalogEntry[]): CatalogEntry | null {
	const newsletterEntries = entries.filter(
		(e) => Array.isArray(e.kinds) && e.kinds.includes('newsletter'),
	);
	if (newsletterEntries.length === 0) return null;
	return (
		newsletterEntries.find((e) => e.slug === 'essay' || e.family === 'essay') ??
		newsletterEntries[0] ??
		null
	);
}

export interface CampaignRates {
	deliveredPct: string;
	uniqueOpenPct: string;
	uniqueClickPct: string;
	humanUniqueOpens: number;
}

export function computeCampaignRates(detail: NewsletterCampaignDetail): CampaignRates {
	const c = detail.campaign;
	const sent = Math.max(c.sentCount, 0);
	const delivered = Math.max(c.deliveredCount, 0);
	const denom = delivered > 0 ? delivered : sent;
	const humanUniqueOpens = Math.max(0, c.uniqueOpenCount - c.machineOpenCount);

	return {
		deliveredPct: sent > 0 ? `${Math.round((delivered / sent) * 100)}%` : '—',
		uniqueOpenPct: denom > 0 ? `${Math.round((c.uniqueOpenCount / denom) * 100)}%` : '—',
		uniqueClickPct: denom > 0 ? `${Math.round((c.uniqueClickCount / denom) * 100)}%` : '—',
		humanUniqueOpens,
	};
}

function parseSimpleYamlScalars(fm: string): Record<string, string> {
	const out: Record<string, string> = {};
	for (const line of fm.split(/\r?\n/)) {
		const m = /^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(line.trim());
		if (!m) continue;
		const key = m[1] ?? '';
		let val = (m[2] ?? '').trim();
		if (
			(val.startsWith('"') && val.endsWith('"')) ||
			(val.startsWith("'") && val.endsWith("'"))
		) {
			val = val.slice(1, -1);
		}
		if (key && val) out[key] = val;
	}
	return out;
}

function extractLeadSentence(body: string): string {
	for (const line of body.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (!trimmed) continue;
		if (trimmed.startsWith('#') || trimmed.startsWith('!') || trimmed.startsWith('>')) continue;
		const clean = trimmed
			.replace(/!\[[^\]]*\]\([^)]*\)/g, '')
			.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
			.replace(/[*_`~]/g, '')
			.trim();
		if (clean.length >= 8) {
			return clean.slice(0, 140);
		}
	}
	return '';
}

function formatIsoDate(d: Date): string {
	const y = d.getFullYear();
	const m = String(d.getMonth() + 1).padStart(2, '0');
	const day = String(d.getDate()).padStart(2, '0');
	return `${y}-${m}-${day}`;
}

function yamlQuote(value: string): string {
	const escaped = value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ');
	return `"${escaped}"`;
}

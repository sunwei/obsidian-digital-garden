/**
 * Pure newsletter logic for Obsidian Digital Garden (zero Obsidian runtime imports).
 * Unit-tested with `node --test`.
 */
import {
	formatNewsletterDate,
	parseNewsletterDate,
	type NewsletterCampaignDetail,
} from '@mdfriday/core';
import type { CatalogEntry } from '../theme/types';

const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ParsedNewsletterNote {
	title: string;
	subject: string;
	description: string;
	/** `YYYY-MM-DD`; today when frontmatter has no recognizable date. */
	date: string;
	bodyWithoutFrontmatter: string;
}

export type FrontmatterParser = (yaml: string) => unknown;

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

function scalar(value: unknown): string {
	if (typeof value === 'string') return value.replace(/\s+/g, ' ').trim();
	if (typeof value === 'number') return String(value);
	return '';
}

/**
 * Reads title, description, and date from Markdown frontmatter.
 * The title falls back to the first H1, then the filename.
 */
export function parseNoteForNewsletter(
	rawMarkdown: string,
	fallbackTitle: string,
	now: Date = new Date(),
	parseFrontmatter?: FrontmatterParser,
): ParsedNewsletterNote {
	const fallback = fallbackTitle.trim() || 'Untitled issue';
	let fmRaw = '';
	let body = rawMarkdown;

	const fmMatch = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(rawMarkdown);
	if (fmMatch) {
		fmRaw = fmMatch[1] ?? '';
		body = rawMarkdown.slice(fmMatch[0].length);
	}

	let fields: Record<string, unknown> = parseSimpleYamlScalars(fmRaw);
	if (fmRaw && parseFrontmatter) {
		try {
			const parsed = parseFrontmatter(fmRaw);
			if (parsed && typeof parsed === 'object') fields = parsed as Record<string, unknown>;
		} catch {
			// Keep the line-based reading of malformed YAML.
		}
	}
	const h1Match = /^#\s+(.+?)\s*$/m.exec(body);
	const title = scalar(fields.title) || (h1Match?.[1]?.trim() ?? '') || fallback;

	return {
		title,
		subject: title,
		description: scalar(fields.description),
		date: parseNewsletterDate(fields.date) ?? formatNewsletterDate(now),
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
	const date = parseNewsletterDate(opts.date) ?? parsed.date;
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

/** Name shown as the sender: the issue author, else the site, else a neutral label. */
export function newsletterFromName(authorName?: string, siteName?: string): string {
	return authorName?.trim() || siteName?.trim() || 'Newsletter';
}

export const NEWSLETTER_DRAFT_FIELDS = [
	'siteName',
	'siteUrl',
	'subject',
	'description',
	'authorName',
	'authorAvatar',
	'date',
	'address',
] as const;

export type NewsletterDraftField = (typeof NEWSLETTER_DRAFT_FIELDS)[number];
export type NewsletterDraftDefaults = Partial<Record<NewsletterDraftField, string>>;

/** Fields the user changed by hand between two drafts. */
export function editedNewsletterFields(
	before: NewsletterDraftDefaults,
	after: NewsletterDraftDefaults,
): NewsletterDraftField[] {
	return NEWSLETTER_DRAFT_FIELDS.filter((key) => (before[key] ?? '') !== (after[key] ?? ''));
}

/** Applies defaults to every field the user has not edited. */
export function applyNewsletterDefaults<T extends NewsletterDraftDefaults>(
	draft: T,
	defaults: NewsletterDraftDefaults,
	edited: ReadonlySet<NewsletterDraftField>,
): T {
	const next = { ...draft };
	for (const key of NEWSLETTER_DRAFT_FIELDS) {
		const value = defaults[key];
		if (value !== undefined && !edited.has(key)) next[key] = value;
	}
	return next;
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
export function pickNewsletterTheme(entries: CatalogEntry[], preferredSlug?: string): CatalogEntry | null {
	const newsletterEntries = entries.filter(
		(e) => Array.isArray(e.kinds) && e.kinds.includes('newsletter'),
	);
	if (newsletterEntries.length === 0) return null;
	return (
		(preferredSlug ? newsletterEntries.find((e) => e.slug === preferredSlug) : undefined) ??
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
		const m = /^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(line);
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

function yamlQuote(value: string): string {
	const escaped = value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ');
	return `"${escaped}"`;
}

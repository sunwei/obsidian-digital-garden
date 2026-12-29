/**
 * Publish-target → `baseURL` / host helpers (pure; no Obsidian runtime).
 * Re-exported from `project.ts`.
 */

/** Share mode path prefix. Host stays on canonicalHost. arch/03 §3 */
export function computeShareBaseUrl(_publicBaseUrl: string, siteId: string): string {
	return `/s/${siteId}/`;
}

/** Origin only, no path. Empty when the public base is not a URL. */
export function computeCanonicalHost(publicBaseUrl: string): string {
	const raw = (publicBaseUrl || '').trim();
	if (!raw || raw.startsWith('/')) return '';
	try {
		const url = new URL(raw.includes('://') ? raw : `https://${raw}`);
		if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
		return `${url.protocol}//${url.host}`;
	} catch {
		return '';
	}
}

/**
 * Custom domain Hugo baseURL — root-relative per arch/03-build-contract.md.
 * Hostname is used only for the public access URL, not baked into asset paths.
 */
export function computeCustomBaseUrl(_hostname?: string): string {
	return '/';
}

/** Absolute site URL shown after publish (custom hosting). */
export function computeCustomPublicUrl(hostname: string): string {
	const host = hostname.replace(/^https?:\/\//, '').replace(/\/$/, '');
	return `https://${host}/`;
}

/**
 * Visit / Copy URL for a published site.
 * Hugo publish results include `index.html`; Studio live cards use the site directory.
 */
export function canonicalPublicSiteUrl(value: string): string {
	const raw = (value || '').trim();
	if (!raw || raw.startsWith('/')) return '';
	try {
		const parsed = new URL(raw.includes('://') ? raw : `https://${raw}`);
		if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
		if (!parsed.hostname) return '';
		let pathname = parsed.pathname || '/';
		pathname = pathname.replace(/\/index\.html\/?$/i, '/');
		if (!pathname.endsWith('/')) pathname += '/';
		parsed.pathname = pathname;
		parsed.hash = '';
		parsed.search = '';
		return parsed.toString();
	} catch {
		return '';
	}
}

/**
 * Publish-target → `baseURL` / host helpers (pure; no Obsidian runtime).
 * Re-exported from `project.ts`.
 */

/** Share mode path prefix. Host stays on canonicalHost. arch/03 §3 */
export function computeShareBaseUrl(_publicBaseUrl: string, siteId: string): string {
	return `/s/${siteId}/`;
}

/** Build params and `openRelease` hosting for the default MDFriday share address. */
export function shareHostingPlan(publicBaseUrl: string, siteId: string): {
	mode: 'share';
	baseURL: string;
	canonicalHost: string;
	publicUrl: string;
	hosting: { mode: 'share' };
} {
	const baseURL = computeShareBaseUrl(publicBaseUrl, siteId);
	const canonicalHost = computeCanonicalHost(publicBaseUrl);
	return {
		mode: 'share',
		baseURL,
		canonicalHost,
		publicUrl: canonicalHost ? `${canonicalHost}${baseURL}` : '',
		hosting: { mode: 'share' },
	};
}

/** Domain ids in a stored `domainSelection` config value. */
export function selectedDomainIds(selection: unknown): string[] {
	if (!selection || typeof selection !== 'object') return [];
	const ids = (selection as { domainIds?: unknown }).domainIds;
	return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string' && id !== '') : [];
}

export const PUBLISH_CANCELLED = 'publish_cancelled';

export type DomainEntitlementDeps = {
	selectedIds: string[];
	refreshAccount: () => Promise<unknown>;
	canUseCustomDomains: () => boolean;
	/** Hostnames for the selected ids that still exist; null when the list is unavailable. */
	lookupHostnames: (ids: string[]) => Promise<string[] | null>;
	/** Ask the user to continue on the share address. Omit to fall back without asking. */
	confirm?: (hostnames: string[]) => Promise<boolean>;
	selectShare: () => Promise<void>;
};

/**
 * When the plan no longer includes custom domains, a site with one selected publishes on the
 * share address after the user agrees.
 */
export async function resolveDomainEntitlement(
	deps: DomainEntitlementDeps,
): Promise<'unchanged' | 'share' | 'cancelled'> {
	if (deps.selectedIds.length === 0) return 'unchanged';
	// The cached plan may predate a downgrade or an upgrade.
	await deps.refreshAccount();
	if (deps.canUseCustomDomains()) return 'unchanged';
	const hostnames = await deps.lookupHostnames(deps.selectedIds);
	if (hostnames && hostnames.length === 0) return 'unchanged';
	if (!deps.confirm) return 'share';
	if (!(await deps.confirm(hostnames ?? []))) return 'cancelled';
	await deps.selectShare();
	return 'share';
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

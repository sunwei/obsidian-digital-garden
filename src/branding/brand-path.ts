/** Theme pack default. Not a user file; templates load it from the CDN. */
export const THEME_DEFAULT_BRAND = 'favicon.svg';

/**
 * Vault-relative brand path safe to copy under project static/.
 * The bare theme default is not a user override.
 */
export function userBrandPath(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	const rel = value.trim().replace(/\\/g, '/').replace(/^\/+/, '');
	if (!rel || rel === THEME_DEFAULT_BRAND) return null;
	if (rel.split('/').some((seg) => !seg || seg === '.' || seg === '..')) return null;
	return rel;
}

/** Value shown in the advanced field. Theme default renders as empty. */
export function brandPathForUi(value: unknown): string {
	return userBrandPath(value) ?? '';
}

function pushBrandPath(out: string[], value: unknown): void {
	if (typeof value === 'string' && /^https?:\/\//i.test(value.trim())) return;
	const raw = typeof value === 'string' && value.startsWith('/') ? value.slice(1) : value;
	const rel = userBrandPath(raw);
	if (rel && !out.includes(rel)) out.push(rel);
}

export function brandPathsFromParams(
	params: Record<string, unknown> | undefined,
): string[] {
	if (!params) return [];
	const out: string[] = [];
	for (const key of ['logo', 'favicon'] as const) {
		pushBrandPath(out, params[key]);
	}
	const author =
		params.author && typeof params.author === 'object'
			? (params.author as Record<string, unknown>)
			: null;
	if (author) pushBrandPath(out, author.image);

	const mdf =
		params.mdf && typeof params.mdf === 'object'
			? (params.mdf as Record<string, unknown>)
			: null;
	const store =
		mdf?.store && typeof mdf.store === 'object'
			? (mdf.store as Record<string, unknown>)
			: null;
	const profile =
		store?.profile && typeof store.profile === 'object'
			? (store.profile as Record<string, unknown>)
			: null;
	if (profile) pushBrandPath(out, profile.avatar);

	const rawOffers = store?.offers;
	const offers = Array.isArray(rawOffers) ? rawOffers : [];
	for (const raw of offers) {
		if (!raw || typeof raw !== 'object') continue;
		pushBrandPath(out, (raw as Record<string, unknown>).imageUrl);
	}

	return out;
}

/**
 * Path stamped into params for resolve-asset / static copy — same as logo / favicon:
 * vault-relative `Garden/images/me.png` (no leading slash). http(s) left as-is.
 */
export function brandPathForStamp(value: string | null | undefined): string {
	if (typeof value !== 'string') return '';
	const raw = value.trim();
	if (!raw) return '';
	if (/^https?:\/\//i.test(raw) || raw.startsWith('data:')) return raw;
	return userBrandPath(raw) ?? '';
}

/**
 * Site href with leading `/` (or http(s)) — used when talking to the commerce API.
 * HTML should prefer brandPathForStamp + resolve-asset instead of this.
 */
export function siteAssetHref(value: string | null | undefined): string {
	const stamped = brandPathForStamp(value);
	if (!stamped) return '';
	if (/^https?:\/\//i.test(stamped) || stamped.startsWith('data:')) return stamped;
	return `/${stamped}`;
}

/** Persistable cover for offers API (null clears). */
export function offerImageUrlForApi(value: string | null | undefined): string | null {
	const href = siteAssetHref(value);
	return href || null;
}


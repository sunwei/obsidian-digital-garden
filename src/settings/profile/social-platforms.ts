/** Social platforms for Profile manage UI — id matches theme `svgs/social/{id}.html`. */

export type SocialPlatform = {
	id: string;
	/** Visible prefix inside the row (no scheme). */
	prefixLabel: string;
	/** Full URL prefix used when composing the stored link. Empty = treat value as full URL/email. */
	urlPrefix: string;
	placeholder: string;
	/** Accent for the icon tile. */
	color: string;
};

export const PROFILE_SOCIAL_PLATFORMS: SocialPlatform[] = [
	{
		id: 'website',
		prefixLabel: '',
		urlPrefix: '',
		placeholder: 'https://yoursite.com',
		color: '#6366f1',
	},
	{
		id: 'github',
		prefixLabel: 'github.com/',
		urlPrefix: 'https://github.com/',
		placeholder: 'username',
		color: '#24292f',
	},
	{
		id: 'instagram',
		prefixLabel: 'instagram.com/',
		urlPrefix: 'https://instagram.com/',
		placeholder: '@handle',
		color: '#e1306c',
	},
	{
		id: 'tiktok',
		prefixLabel: 'tiktok.com/@',
		urlPrefix: 'https://tiktok.com/@',
		placeholder: 'handle',
		color: '#111111',
	},
	{
		id: 'youtube',
		prefixLabel: 'youtube.com/@',
		urlPrefix: 'https://youtube.com/@',
		placeholder: 'channel',
		color: '#ff0000',
	},
	{
		id: 'twitter',
		prefixLabel: 'x.com/',
		urlPrefix: 'https://x.com/',
		placeholder: 'username',
		color: '#111111',
	},
	{
		id: 'facebook',
		prefixLabel: 'facebook.com/',
		urlPrefix: 'https://facebook.com/',
		placeholder: 'username or page',
		color: '#1877f2',
	},
	{
		id: 'linkedin',
		prefixLabel: 'linkedin.com/in/',
		urlPrefix: 'https://linkedin.com/in/',
		placeholder: 'profile handle',
		color: '#0a66c2',
	},
	{
		id: 'email',
		prefixLabel: '',
		urlPrefix: '',
		placeholder: 'you@example.com',
		color: '#64748b',
	},
];

/** Pull the editable suffix from a stored full link. */
export function socialSuffixFromLink(platform: SocialPlatform, link: string): string {
	const raw = (link || '').trim();
	if (!raw) return '';
	if (!platform.urlPrefix) {
		if (platform.id === 'email') return raw.replace(/^mailto:/i, '');
		return raw;
	}
	const lower = raw.toLowerCase();
	const prefixes = [
		platform.urlPrefix,
		platform.urlPrefix.replace(/^https:\/\//i, 'http://'),
		`https://www.${platform.prefixLabel}`,
		`http://www.${platform.prefixLabel}`,
		`https://${platform.prefixLabel}`,
		`http://${platform.prefixLabel}`,
	];
	for (const p of prefixes) {
		if (p && lower.startsWith(p.toLowerCase())) {
			return raw.slice(p.length).replace(/^\/+/, '');
		}
	}
	// Already a bare handle / leftover full URL — show as-is for editing.
	return raw.replace(/^https?:\/\/(www\.)?/i, '');
}

/** Compose stored link from the editable suffix. */
export function socialLinkFromSuffix(platform: SocialPlatform, suffix: string): string {
	const value = suffix.trim().replace(/^@+/, '');
	if (!value) return '';
	if (platform.id === 'email') {
		return value.startsWith('mailto:') ? value : `mailto:${value}`;
	}
	if (!platform.urlPrefix) {
		if (/^https?:\/\//i.test(value)) return value;
		return `https://${value.replace(/^\/+/, '')}`;
	}
	if (/^https?:\/\//i.test(value)) return value;
	return `${platform.urlPrefix}${value}`;
}

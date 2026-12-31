import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	SOCIAL_PLATFORMS,
	socialLinkFromSuffix,
	socialSuffixFromLink,
} from '@mdfriday/ui/social-platforms';

describe('social platform suffix helpers', () => {
	const twitter = SOCIAL_PLATFORMS.find((p) => p.id === 'twitter')!;
	const email = SOCIAL_PLATFORMS.find((p) => p.id === 'email')!;
	const website = SOCIAL_PLATFORMS.find((p) => p.id === 'website')!;

	it('round-trips x.com handles', () => {
		assert.equal(socialSuffixFromLink(twitter, 'https://x.com/szm_tech'), 'szm_tech');
		assert.equal(socialLinkFromSuffix(twitter, 'szm_tech'), 'https://x.com/szm_tech');
	});

	it('normalizes email to mailto', () => {
		assert.equal(socialSuffixFromLink(email, 'mailto:a@b.com'), 'a@b.com');
		assert.equal(socialLinkFromSuffix(email, 'a@b.com'), 'mailto:a@b.com');
	});

	it('keeps full website URLs', () => {
		assert.equal(socialLinkFromSuffix(website, 'sunwei.xyz'), 'https://sunwei.xyz');
		assert.equal(
			socialLinkFromSuffix(website, 'https://sunwei.xyz/about'),
			'https://sunwei.xyz/about',
		);
	});
});

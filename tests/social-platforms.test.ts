import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	PROFILE_SOCIAL_PLATFORMS,
	socialLinkFromSuffix,
	socialSuffixFromLink,
} from '../src/settings/profile/social-platforms.ts';

describe('social platform suffix helpers', () => {
	const twitter = PROFILE_SOCIAL_PLATFORMS.find((p) => p.id === 'twitter')!;
	const email = PROFILE_SOCIAL_PLATFORMS.find((p) => p.id === 'email')!;
	const website = PROFILE_SOCIAL_PLATFORMS.find((p) => p.id === 'website')!;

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

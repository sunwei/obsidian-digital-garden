import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { brandPathsFromParams } from '../src/branding/brand-path.ts';

describe('brandPathsFromParams', () => {
	it('collects logo, favicon, author image, and store profile avatar', () => {
		assert.deepEqual(
			brandPathsFromParams({
				logo: 'images/logo.png',
				favicon: 'images/icon.png',
				author: { image: '/images/me.png' },
				mdf: { store: { profile: { avatar: 'images/avatar.webp' } } },
			}),
			['images/logo.png', 'images/icon.png', 'images/me.png', 'images/avatar.webp'],
		);
	});

	it('skips http avatars and theme-default favicon.svg', () => {
		assert.deepEqual(
			brandPathsFromParams({
				favicon: 'favicon.svg',
				author: { image: 'https://cdn.example/a.png' },
				mdf: { store: { profile: { avatar: 'https://cdn.example/b.png' } } },
			}),
			[],
		);
	});
});

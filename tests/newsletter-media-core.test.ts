import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	NEWSLETTER_NOTE_MEDIA_DIR,
	newsletterStagedPath,
	rewriteNewsletterMedia,
} from '../src/newsletter/newsletter-media-core.ts';

const vault = ['assets/我的 图片.png', 'assets/photo.jpg', 'assets/guide.pdf'];

function rewrite(body: string) {
	return rewriteNewsletterMedia(body, (target) => {
		const index = vault.findIndex((p) => p === target || p.endsWith(`/${target}`));
		if (index < 0) return null;
		return { vaultPath: vault[index], stagedPath: newsletterStagedPath(NEWSLETTER_NOTE_MEDIA_DIR, vault[index], index) };
	});
}

describe('newsletter-media-core', () => {
	it('stages files under unique ASCII names', () => {
		assert.equal(newsletterStagedPath('media/note', 'a/图片.PNG', 0), 'media/note/1-file.png');
		assert.equal(newsletterStagedPath('media/note', 'a/My Photo.jpg', 1), 'media/note/2-my-photo.jpg');
	});

	it('rewrites wikilink and markdown images', () => {
		assert.equal(rewrite('![[我的 图片.png]]').body, '![](media/note/1-file.png)');
		assert.equal(rewrite('![a](%E6%88%91%E7%9A%84%20%E5%9B%BE%E7%89%87.png)').body, '![a](media/note/1-file.png)');
		assert.equal(rewrite('![a](<我的 图片.png>)').body, '![a](media/note/1-file.png)');
		assert.equal(rewrite('<img alt="x" src="photo.jpg">').body, '<img alt="x" src="media/note/2-photo.jpg">');
	});

	it('keeps the width of sized embeds', () => {
		assert.equal(rewrite('![[photo.jpg|300]]').body, '<img src="media/note/2-photo.jpg" alt="" width="300">');
		assert.equal(
			rewrite('![cat|200x100](photo.jpg)').body,
			'<img src="media/note/2-photo.jpg" alt="cat" width="200" height="100">',
		);
	});

	it('turns attachments into links', () => {
		assert.equal(rewrite('![[guide.pdf]]').body, '[guide.pdf](media/note/3-guide.pdf)');
	});

	it('leaves external URLs, notes, and code alone', () => {
		const body = '![x](https://e.com/a.png)\n![[Other note]]\n`![[photo.jpg]]`\n```md\n![[photo.jpg]]\n```\n';
		assert.deepEqual(rewrite(body), { body, missing: [] });
	});

	it('reports missing local media', () => {
		assert.deepEqual(rewrite('![[gone.png]] ![](gone.png)').missing, ['gone.png']);
	});
});

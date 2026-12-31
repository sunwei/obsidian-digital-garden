import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	applyNewsletterDefaults,
	buildNewsletterMarkdownWithFrontmatter,
	editedNewsletterFields,
	computeCampaignRates,
	parseNoteForNewsletter,
	parseTestEmailsInput,
	pickNewsletterTheme,
	newsletterFromName,
	slugifyNewsletterIssue,
} from '../src/newsletter/newsletter-core.ts';
import type { CatalogEntry } from '../src/theme/types.ts';

describe('newsletter-core', () => {
	it('newsletterFromName prefers the author, then the site', () => {
		assert.equal(newsletterFromName(' Sun Wei ', 'Sunday Notes'), 'Sun Wei');
		assert.equal(newsletterFromName('', 'Sunday Notes'), 'Sunday Notes');
		assert.equal(newsletterFromName('  ', ''), 'Newsletter');
	});

	it('slugifyNewsletterIssue normalizes titles and diacritics', () => {
		assert.equal(slugifyNewsletterIssue('Weekly Notes #12: Café & Friends!'), 'weekly-notes-12-cafe-friends');
		assert.ok(slugifyNewsletterIssue('   ').startsWith('issue-'));
	});

	it('parseNoteForNewsletter extracts YAML frontmatter or falls back to H1 / filename', () => {
		const withFm = parseNoteForNewsletter(
			`---\ntitle: "Issue 5"\nsubject: "Custom Subject"\ndescription: "Quick teaser"\ndate: "2026-12-10"\n---\n\nHello world.`,
			'fallback',
		);
		assert.equal(withFm.title, 'Issue 5');
		assert.equal(withFm.subject, 'Issue 5');
		assert.equal(withFm.description, 'Quick teaser');
		assert.equal(withFm.date, '2026-12-10');

		const noFm = parseNoteForNewsletter(`# My Heading\n\nFirst real paragraph for preview text.`, 'note-file');
		assert.equal(noFm.title, 'My Heading');
		assert.equal(noFm.subject, 'My Heading');
		assert.equal(noFm.description, '');

		const now = new Date(2026, 11, 29);
		const bad = parseNoteForNewsletter(`---\ndate: someday\nmeta:\n  title: nested\n---\nBody`, 'note-file', now);
		assert.equal(bad.date, '2026-12-29');
		assert.equal(bad.title, 'note-file');
		const viaParser = parseNoteForNewsletter(`---\nx: 1\n---\n`, 'f', now, () => ({ description: 'a\nb' }));
		assert.equal(viaParser.description, 'a b');
	});

	it('keeps hand-edited fields when defaults change', () => {
		const edited = new Set(editedNewsletterFields({ subject: 'a', description: '' }, { subject: 'a', description: 'mine' }));
		assert.deepEqual(
			applyNewsletterDefaults({ subject: 'a', description: 'mine' }, { subject: 'b', description: 'c' }, edited),
			{ subject: 'b', description: 'mine' },
		);
	});

	it('buildNewsletterMarkdownWithFrontmatter strips old frontmatter and emits normalized YAML', () => {
		const md = buildNewsletterMarkdownWithFrontmatter(
			`---\ntags: [a]\n---\n\nBody line.`,
			{ title: 'Hello "World"', subtitle: 'Teaser', date: '2026-12-10' },
		);
		assert.ok(md.startsWith('---\ntitle: "Hello \\"World\\""\ndate: "2026-12-10"\ndescription: "Teaser"\n---\n'));
		assert.ok(md.includes('Body line.'));
	});

	it('parseTestEmailsInput deduplicates, validates, and caps at 10', () => {
		const parsed = parseTestEmailsInput('A@Example.com, b@test.org; bad-email\na@example.com');
		assert.deepEqual(parsed.valid, ['a@example.com', 'b@test.org']);
		assert.deepEqual(parsed.invalid, ['bad-email']);
	});

	it('pickNewsletterTheme prefers essay among newsletter themes', () => {
		const entries: CatalogEntry[] = [
			{ slug: 'quartz-garden', family: 'quartz', variant: 'garden', version: '1.0.0', kinds: ['garden'], name: 'Garden' } as CatalogEntry,
			{ slug: 'digest', family: 'digest', variant: 'digest', version: '1.0.0', kinds: ['newsletter'], name: 'Digest' } as CatalogEntry,
			{ slug: 'essay', family: 'essay', variant: 'essay', version: '1.0.0', kinds: ['newsletter'], name: 'Essay' } as CatalogEntry,
		];
		assert.equal(pickNewsletterTheme(entries)?.slug, 'essay');
	});

	it('computeCampaignRates computes delivery/open/click percentages and human opens', () => {
		const rates = computeCampaignRates({
			campaign: {
				id: 'cmp_1',
				projectId: 'p_1',
				releaseId: 'r_1',
				senderId: 'snd_1',
				subject: 'Hi',
				previewText: '',
				webVisibility: 'protected',
				webUrl: null,
				trackOpens: true,
				trackClicks: true,
				audienceFilter: { sourceProjectIds: ['p_site1'] },
				status: 'sent',
				totalRecipients: 10,
				sentCount: 10,
				deliveredCount: 8,
				bounceCount: 1,
				complaintCount: 0,
				unsubscribeCount: 1,
				openCount: 6,
				uniqueOpenCount: 4,
				machineOpenCount: 1,
				clickCount: 3,
				uniqueClickCount: 2,
				queuedAt: 1,
				completedAt: 2,
				createdAt: 1,
				updatedAt: 2,
			},
			progress: {
				queued: 0,
				sending: 0,
				sent: 10,
				delivered: 8,
				failed: 0,
				bounced: 1,
				complained: 0,
				canceled: 0,
			},
			topLinks: [],
		});
		assert.equal(rates.deliveredPct, '80%');
		assert.equal(rates.uniqueOpenPct, '50%');
		assert.equal(rates.uniqueClickPct, '25%');
		assert.equal(rates.humanUniqueOpens, 3);
	});
});

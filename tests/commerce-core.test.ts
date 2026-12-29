import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	applyCommerceConfig,
	applyHostingParams,
	applyStoreCatalogToParams,
	ensureStoreNavLink,
	formatSalesStatus,
	isPricingNavUrl,
	isStoreNavUrl,
	mdfridayService,
	planCommerceStubs,
	planContentOverlay,
	resolveCommerceEnabled,
	salesStatusFromOverview,
	stubMarkdown,
	vaultHasCommerceNote,
} from '../src/commerce/commerce-core.ts';

describe('commerce config (enable + services.mdfriday)', () => {
	it('enables commerce when the project has products', () => {
		const off = { commerce: { enable: false } };
		assert.equal(resolveCommerceEnabled(off, 1), true);
		assert.equal(resolveCommerceEnabled({}, 2), true);
		assert.equal(resolveCommerceEnabled(off, 0), false);
		assert.equal(resolveCommerceEnabled({ commerce: { enable: true } }, 0), true);
		const next = applyCommerceConfig(off, mdfridayService('p_1', 'https://api.test'), false, {
			enable: resolveCommerceEnabled(off, 1),
		});
		assert.deepEqual(next.commerce, { enable: true });
		assert.deepEqual(next.params.navLinks, [{ title: 'Store', url: '/store.html' }]);
	});

	it('writes project and endpoint under services.mdfriday', () => {
		const shell = mdfridayService('p_abc', 'https://api.fsky.top/');
		assert.equal(shell.project, 'p_abc');
		assert.equal(shell.endpoint, 'https://api.fsky.top');
	});

	it('applies enable + mdfriday and strips params.commerce', () => {
		const prev = mdfridayService('p_old', 'https://api.example');
		const config = {
			commerce: { enable: true },
			params: { commerce: { leftover: true }, title: 'x' },
			services: { mdfriday: prev },
		};
		const failed = applyCommerceConfig(config, null, true);
		assert.equal(failed.commerce.enable, true);
		assert.deepEqual(failed.services.mdfriday, prev);
		assert.equal('commerce' in failed.params, false);
		assert.equal(failed.params.title, 'x');

		const fresh = applyCommerceConfig(config, mdfridayService('p_new', 'https://api.example'), false);
		assert.equal(fresh.commerce.enable, true);
		assert.equal((fresh.services.mdfriday as { project: string }).project, 'p_new');
		assert.equal('commerce' in fresh.params, false);
	});

	it('does not auto-enable from site-params when commerce.enable is off', () => {
		const next = applyCommerceConfig(
			{ params: { navLinks: [] } },
			mdfridayService('p_1', 'https://api.example'),
			false,
		);
		assert.equal(next.commerce.enable, false);
		assert.equal(next.services.mdfriday, undefined);
	});

	it('keeps enable intent when site-params fails with no prior mdfriday', () => {
		const next = applyCommerceConfig(
			{ commerce: { enable: true }, params: { commerce: { leftover: true } } },
			null,
			true,
		);
		assert.equal(next.commerce.enable, true);
		assert.equal(next.services.mdfriday, undefined);
		assert.equal('commerce' in next.params, false);
	});

	it('clears connection when user disables selling', () => {
		const next = applyCommerceConfig(
			{
				commerce: { enable: true },
				services: { mdfriday: mdfridayService('p_old', 'https://api.example') },
			},
			mdfridayService('p_new', 'https://api.example'),
			false,
			{ enable: false },
		);
		assert.equal(next.commerce.enable, false);
		assert.equal(next.services.mdfriday, undefined);
	});

	it('sets params.mdf.hosting without dropping other mdf keys and strips commerce', () => {
		const next = applyHostingParams({ mdf: { foo: 1 }, commerce: { v: 1 } }, 'share');
		assert.deepEqual(next.mdf, { foo: 1, hosting: 'share' });
		assert.equal('commerce' in next, false);
	});

	it('upserts Store into navLinks when commerce enables', () => {
		const next = applyCommerceConfig(
			{ commerce: { enable: true }, params: { navLinks: [{ title: 'Docs', url: '/docs/' }] } },
			mdfridayService('p_1', 'https://api.example'),
			false,
			{ storeNavTitle: '商店' },
		);
		assert.deepEqual(next.params.navLinks, [
			{ title: 'Docs', url: '/docs/' },
			{ title: '商店', url: '/store.html' },
		]);
	});

	it('migrates legacy pricing navLink to store and keeps custom title', () => {
		const next = applyCommerceConfig(
			{
				commerce: { enable: true },
				params: {
					navLinks: [{ title: 'Plans', url: '/pricing.html' }],
				},
			},
			mdfridayService('p_1', 'https://api.example'),
			false,
			{ storeNavTitle: 'Store' },
		);
		assert.deepEqual(next.params.navLinks, [{ title: 'Plans', url: '/store.html' }]);
	});

	it('stamps store catalog under params.mdf.store', () => {
		const next = applyStoreCatalogToParams(
			{ mdf: { hosting: 'share' } },
			{
				profile: {
					displayName: 'Sun',
					handle: 'sunwei',
					bio: 'hi',
					avatar: 'images/me.png',
					socials: [{ id: 'website', link: 'https://sunwei.xyz' }],
				},
				offers: [
					{
						id: 'off_1',
						name: 'MDFriday',
						summary: 'Tool',
						imageUrl: null,
						prices: [
							{ id: 'opr_1', billing: 'one_time', interval: null, amountMinor: 900, currency: 'USD' },
						],
					},
				],
			},
		);
		const store = (next.mdf as {
			store: { offers: unknown[]; profile: { displayName: string; avatar: string } };
		}).store;
		assert.equal(store.profile.displayName, 'Sun');
		assert.equal(store.profile.avatar, 'images/me.png');
		assert.equal(store.offers.length, 1);
		assert.equal((next.author as { name: string; image: string }).name, 'Sun');
		assert.equal((next.author as { image: string }).image, 'images/me.png');
	});
});

describe('store navLink helpers', () => {
	it('matches store and legacy pricing urls', () => {
		assert.equal(isStoreNavUrl('/store.html'), true);
		assert.equal(isStoreNavUrl('/store'), true);
		assert.equal(isPricingNavUrl('/pricing.html'), true);
		assert.equal(isStoreNavUrl('/pricing.html'), true);
		assert.equal(isStoreNavUrl('/docs/'), false);
	});

	it('ensureStoreNavLink appends when missing', () => {
		assert.deepEqual(ensureStoreNavLink([], 'Store'), [
			{ title: 'Store', url: '/store.html' },
		]);
	});
});

describe('vault no-overwrite stubs', () => {
	it('skips slugs that already exist in the published folder', () => {
		const files = ['Garden/privacy.md', 'Garden/Notes/x.md'];
		const plan = planCommerceStubs(files, 'Garden');
		assert.deepEqual(plan.skip, ['privacy']);
		assert.deepEqual(plan.write, ['purchase', 'store']);
		assert.equal(vaultHasCommerceNote(files, 'Garden', 'purchase'), false);
	});

	it('skips store stub when legacy pricing.md exists', () => {
		const plan = planCommerceStubs(['Garden/pricing.md'], 'Garden');
		assert.ok(plan.skip.includes('store'));
		assert.ok(plan.write.includes('purchase'));
	});

	it('does not treat a same-named note in a subfolder as the site page', () => {
		const plan = planCommerceStubs(['Garden/notes/privacy.md'], 'Garden');
		assert.ok(plan.write.includes('privacy'));
	});

	it('writes front matter stubs with layout and the stub flag', () => {
		const md = stubMarkdown('privacy', 'zh-CN');
		assert.match(md, /^---\n/);
		assert.match(md, /title: 数据与隐私/);
		assert.match(md, /layout: privacy/);
		assert.match(md, /mdf_commerce_stub: true/);
		assert.doesNotMatch(md, /unlisted:/);
	});

	it('marks purchase and store stubs unlisted for explorer/search', () => {
		assert.match(stubMarkdown('purchase'), /unlisted: true/);
		assert.match(stubMarkdown('store'), /unlisted: true/);
		assert.match(stubMarkdown('store'), /layout: store/);
	});
});

describe('content overlay plan', () => {
	it('materializes an overlay when content is a vault symlink', () => {
		const plan = planContentOverlay({
			contentIsSymlink: true,
			contentTarget: '/vault/Garden',
			overlayActive: false,
			write: ['purchase', 'store', 'privacy'],
			skip: [],
		});
		assert.equal(plan.kind, 'materialize-overlay');
		assert.equal(plan.originalTarget, '/vault/Garden');
	});

	it('does nothing when every page already exists in the vault and no overlay is active', () => {
		const plan = planContentOverlay({
			contentIsSymlink: true,
			contentTarget: '/vault/Garden',
			overlayActive: false,
			write: [],
			skip: ['purchase', 'store', 'privacy'],
		});
		assert.equal(plan.kind, 'none');
	});
});

describe('sales status line', () => {
	it('formats selling vs disabled', () => {
		const labels = { selling: 'Selling', offers: '{n} offers', disabled: 'Not enabled (manage in Dashboard)' };
		assert.equal(formatSalesStatus(null, labels), labels.disabled);
		assert.equal(
			formatSalesStatus({ canSell: true, offerCount: 3, ordersLast30d: 0, mode: 'live' }, labels),
			'Selling · 3 offers · live',
		);
	});

	it('reads canSell and counts from the overview payload', () => {
		const status = salesStatusFromOverview({
			canSell: true,
			counts: { offers: 2, ordersLast30d: 5 },
			activeConnection: { mode: 'test', status: 'active' },
		});
		assert.deepEqual(status, {
			canSell: true,
			offerCount: 2,
			ordersLast30d: 5,
			mode: 'test',
		});
	});

	it('treats canSell with zero offers as ready (not disabled)', () => {
		const status = salesStatusFromOverview({
			canSell: true,
			counts: { offers: 0 },
			activeConnection: { mode: 'live', status: 'active' },
		});
		assert.equal(status?.canSell, true);
		assert.equal(status?.offerCount, 0);
	});
});

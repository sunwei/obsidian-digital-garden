/**
 * Store page shell across garden themes on staging (no Creem checkout).
 *
 * For each theme in E2E_STORE_THEMES (default: canopy,folio,quartz):
 *   Personal → folder project → stamp synthetic params.mdf.store → publish
 *   → store.html has #mdf-store-root + .mdf-store-buy + profile name.
 *
 * Opt-in:
 *   E2E_COMMERCE=1 MDF_E2E_ENV=staging npm run test:e2e:commerce:store-themes:staging
 *
 * Theme list override: E2E_STORE_THEMES=canopy,folio,quartz
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { applyStoreCatalogToParams } from '../../src/commerce/commerce-core.ts';
import { ensureCommerceStubPages } from '../../src/commerce/commerce-pages.ts';
import { loadGardenE2eEnv } from './env.ts';
import {
	GardenPluginDriver,
	fetchThemeCatalog,
	type CatalogEntry,
	type PluginSite,
} from './garden-plugin-driver.ts';
import {
	createStagingCreator,
	stagingCreatorPrereqs,
	type StagingCreator,
} from './staging-creator.ts';

const creatorPrereq = stagingCreatorPrereqs();
const skip =
	process.env.E2E_SKIP === '1' ||
	process.env.E2E_SKIP_COMMERCE === '1' ||
	process.env.E2E_COMMERCE !== '1' ||
	!creatorPrereq.ok;

const skipReason =
	process.env.E2E_SKIP === '1' || process.env.E2E_SKIP_COMMERCE === '1'
		? 'E2E_SKIP / E2E_SKIP_COMMERCE set'
		: process.env.E2E_COMMERCE !== '1'
			? 'set E2E_COMMERCE=1'
			: !creatorPrereq.ok
				? `staging creator prereqs: ${creatorPrereq.missing.join('; ')}`
				: '';

const themeSlugs = (process.env.E2E_STORE_THEMES || 'canopy,folio,quartz')
	.split(',')
	.map((s) => s.trim().toLowerCase())
	.filter(Boolean);

describe('E2E Garden: store page across themes (staging)', { skip, timeout: 900_000 }, () => {
	if (skip) {
		it(`skipped: ${skipReason}`, () => {
			console.log(`SKIP store-themes: ${skipReason}`);
		});
		return;
	}

	const env = loadGardenE2eEnv();
	let driver: GardenPluginDriver;
	let creator: StagingCreator;
	const publishedIds: string[] = [];

	before(async () => {
		creator = await createStagingCreator('store-themes', env.runId, { plan: 'personal' });
		driver = new GardenPluginDriver({
			apiBaseUrl: creator.apiBase,
			publicBaseUrl: env.shareBase,
		});
		await driver.init();
	});

	after(async () => {
		if (process.env.E2E_KEEP_DATA === '1') {
			driver?.dispose();
			return;
		}
		for (const projectId of publishedIds) {
			try {
				await fetch(`${creator.apiBase.replace(/\/$/, '')}/v1/projects/${projectId}`, {
					method: 'DELETE',
					headers: {
						authorization: `Bearer ${creator.mdfKey}`,
						'X-MDFriday-Client': driver.clientHeader,
					},
				});
			} catch (err) {
				console.warn('cleanup delete failed', projectId, err);
			}
		}
		driver?.dispose();
	});

	it(`publishes store.html for themes: ${themeSlugs.join(', ')}`, async () => {
		const catalog = await fetchThemeCatalog(creator.apiBase, creator.mdfKey);
		const bySlug = new Map<string, CatalogEntry>();
		for (const t of catalog) {
			const key = (t.family || t.slug || '').toLowerCase();
			if (!key || bySlug.has(key)) continue;
			if (!t.packUrl || !(t.kinds || []).includes('digital-garden')) continue;
			bySlug.set(key, t);
			bySlug.set(String(t.slug || '').toLowerCase(), t);
		}

		for (const slug of themeSlugs) {
			const theme = bySlug.get(slug);
			assert.ok(theme?.packUrl, `theme ${slug} missing/not entitled in catalog`);

			const folder = `StoreThemes/${slug}`;
			driver.writeVault({
				[`${folder}/index.md`]: `---
title: Store theme ${slug}
---
# Store ${slug}

Canary ${env.runId}-${slug}.
`,
			});

			const site: PluginSite = await driver.createFolderProject(
				`store-${slug}-${env.runId.slice(0, 8)}`,
				folder,
				theme,
			);
			const projectPath = driver.projectPath(site.name);
			const bound = await driver.ensureRemoteBinding(site, { token: creator.mdfKey });
			publishedIds.push(bound.projectId);

			// Inject a synthetic sellable catalog so SSG renders static cards without Creem.
			const cfgRes = await driver.projectConfig.list(driver.workspaceDir, site.name);
			const config = (cfgRes?.data ?? cfgRes ?? {}) as Record<string, unknown>;
			let params =
				config.params && typeof config.params === 'object'
					? { ...(config.params as Record<string, unknown>) }
					: {};
			params = applyStoreCatalogToParams(params, {
				profile: {
					displayName: `Author ${slug}`,
					handle: slug,
					bio: `Store profile for ${slug}`,
					avatar: '',
					socials: [],
				},
				offers: [
					{
						id: 'off_e2e_store',
						name: `Pack ${slug}`,
						summary: 'Synthetic store card',
						imageUrl: null,
						prices: [
							{
								id: 'opr_e2e_store',
								billing: 'one_time',
								interval: null,
								amountMinor: 900,
								currency: 'USD',
							},
						],
					},
				],
			});
			const setParams = await driver.projectConfig.set(
				driver.workspaceDir,
				site.name,
				'params',
				params,
			);
			assert.equal(setParams.success, true, setParams.error);

			const published = await driver.buildAndPublish(
				site,
				{ token: creator.mdfKey, guest: false },
				{
					beforeBuild: async () => {
						// Re-apply catalog after stampCommerceParams (which may overwrite mdf.store).
						const again = await driver.projectConfig.list(driver.workspaceDir, site.name);
						const cfg = (again?.data ?? again ?? {}) as Record<string, unknown>;
						let p =
							cfg.params && typeof cfg.params === 'object'
								? { ...(cfg.params as Record<string, unknown>) }
								: {};
						p = applyStoreCatalogToParams(p, {
							profile: {
								displayName: `Author ${slug}`,
								handle: slug,
								bio: `Store profile for ${slug}`,
								avatar: '',
								socials: [],
							},
							offers: [
								{
									id: 'off_e2e_store',
									name: `Pack ${slug}`,
									summary: 'Synthetic store card',
									imageUrl: null,
									prices: [
										{
											id: 'opr_e2e_store',
											billing: 'one_time',
											interval: null,
											amountMinor: 900,
											currency: 'USD',
										},
									],
								},
							],
						});
						await driver.projectConfig.set(driver.workspaceDir, site.name, 'params', p);
						await ensureCommerceStubPages({ projectPath, locale: 'en' });
					},
				},
			);

			const root = published.baseURL.endsWith('/') ? published.baseURL : `${published.baseURL}/`;
			const res = await fetch(`${root}store.html`);
			assert.equal(res.ok, true, `${slug} store.html → ${res.status}`);
			const html = await res.text();
			assert.match(html, /mdf-store-root|mdf-store-layout|mdf-store-page/i, `${slug}: store shell`);
			assert.match(html, /mdf-store-buy/, `${slug}: buy button from stamped offer`);
			assert.match(html, new RegExp(`Pack ${slug}`));
			assert.match(html, new RegExp(`Author ${slug}`));
			console.log(`  OK theme=${theme.slug}@${theme.version} store=${root}store.html`);
		}
	});
});

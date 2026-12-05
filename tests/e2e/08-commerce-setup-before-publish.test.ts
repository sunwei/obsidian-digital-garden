/**
 * G6b — Plugin-equivalent commerce setup **before** first publish.
 *
 * Proves I5 path:
 *   Personal → create folder project → ensureRemoteBinding (mint p_…)
 *   → POST /scopes (no pages) → contact + Creem + offer (offer_not_ready)
 *   → publish protected docs → offer becomes sellable → reader buy → unlock
 *
 * Opt-in (same gate as G6):
 *   E2E_COMMERCE=1 MDF_E2E_ENV=staging npm run test:e2e:commerce:setup:staging
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { chromium, type Browser } from 'playwright';
import { ensureCommerceStubPages } from '../../src/commerce/commerce-pages.ts';
import { loadGardenE2eEnv } from './env.ts';
import {
	GardenPluginDriver,
	fetchThemeCatalog,
	pickE2eTheme,
	type PluginPublishResult,
	type PluginSite,
} from './garden-plugin-driver.ts';
import { createCommerceApi } from './helpers/commerce/api.ts';
import { cleanupCommerceAuthor } from './helpers/commerce/cleanup-commerce.ts';
import { commercePrereqs, loadCreemTestApiKey } from './helpers/commerce/creem.ts';
import {
	createProjectScope,
	getOffer,
	offerHasIssue,
	setupCommerceLikePlugin,
	syncOffer,
	type ConnectionBody,
	type OfferBody,
} from './helpers/commerce/offers.ts';
import { readerPurchaseAndUnlock } from './helpers/commerce/reader.ts';
import { normalizeAccessKey } from './helpers/commerce/sanitize.ts';
import {
	createStagingCreator,
	stagingCreatorPrereqs,
	type StagingCreator,
} from './staging-creator.ts';
import { playwrightLaunchOptions } from './ui/playwright-launch.ts';
import { parseAccessShell } from './access-unlock.ts';

const creatorPrereq = stagingCreatorPrereqs();
const commerceGate = commercePrereqs();
const skip =
	process.env.E2E_SKIP === '1' ||
	process.env.E2E_SKIP_COMMERCE === '1' ||
	!creatorPrereq.ok ||
	!commerceGate.ok;

const skipReason =
	process.env.E2E_SKIP === '1' || process.env.E2E_SKIP_COMMERCE === '1'
		? 'E2E_SKIP / E2E_SKIP_COMMERCE set'
		: !creatorPrereq.ok
			? `staging creator prereqs: ${creatorPrereq.missing.join('; ')}`
			: !commerceGate.ok
				? commerceGate.missing.join('; ')
				: '';

const headed = process.env.E2E_HEADED === '1';

describe(
	'E2E Garden: commerce setup before publish (G6b)',
	{ skip, timeout: 720_000 },
	() => {
		if (skip) {
			it(`skipped: ${skipReason}`, () => {
				console.log(`SKIP G6b setup-before-publish: ${skipReason}`);
			});
			return;
		}

		const env = loadGardenE2eEnv();
		const homeCanary = `MDF_G6B_HOME_${env.runId}`;
		const docsCanary = `MDF_G6B_DOCS_${env.runId}`;
		const docsTeaser = `Docs teaser ${env.runId}`;
		const offerName = `Garden G6b Offer ${env.runId}`;
		const contactEmail = `g6b-creator-${env.runId}@mdfriday.test`;
		const readerEmail = `g6b-reader-${env.runId}@mdfriday.test`;

		let driver: GardenPluginDriver;
		let creator: StagingCreator;
		let creemKey = '';
		let api = createCommerceApi(env.apiBase);
		let site: PluginSite | undefined;
		let published: PluginPublishResult | undefined;
		let projectId = '';
		let publicBaseUrl = '';
		let connection: ConnectionBody | undefined;
		let offer: OfferBody | undefined;
		let browser: Browser | undefined;

		before(async () => {
			creemKey = loadCreemTestApiKey();
			creator = await createStagingCreator('g6b', env.runId, { plan: 'personal' });
			api = createCommerceApi(creator.apiBase);
			const account = await api<{ plan?: string; kind?: string }>('GET', '/v1/account', {
				token: creator.token,
			});
			assert.equal(account.body.kind, 'user');
			assert.equal(account.body.plan, 'personal');

			driver = new GardenPluginDriver({
				apiBaseUrl: env.apiBase,
				publicBaseUrl: env.shareBase,
			});
			await driver.init();
			browser = await chromium.launch(
				playwrightLaunchOptions({ headless: !headed, slowMo: headed ? 80 : undefined }),
			);
			console.log(`  g6b creator user=${creator.userId} api=${creator.apiBase}`);
		});

		after(async () => {
			if (browser) await browser.close().catch(() => undefined);
			const keep = process.env.E2E_KEEP_DATA === '1';
			await cleanupCommerceAuthor({
				api,
				creator,
				projectId: keep ? undefined : projectId || undefined,
				creemApiKey: creemKey,
				connectionId: connection?.id ?? null,
				clientHeader: driver?.clientHeader,
				keepData: keep,
			});
			driver?.dispose();
		});

		it('1. Create project + register (no publish) + catalog scopes', async () => {
			const catalog = await fetchThemeCatalog(env.apiBase, creator.mdfKey);
			const theme = pickE2eTheme(catalog);
			assert.ok(theme.packUrl, `theme ${theme.slug} entitled`);

			driver.writeVault({
				'Garden/index.md': `---
title: G6b Setup-first garden
---
# G6b

Public home. See [[docs]].

${homeCanary}
`,
				'Garden/docs.md': `---
title: Docs
access: protected
access_scope: docs
teaser: ${docsTeaser}
---
# Docs

${docsCanary}
`,
			});

			site = await driver.createFolderProject('g6b-setup', 'Garden', theme);
			assert.equal(existsSync(driver.projectPath(site.name)), true);

			const bound = await driver.ensureRemoteBinding(site, { token: creator.mdfKey });
			projectId = bound.projectId;
			assert.ok(projectId.startsWith('p_'), projectId);
			assert.ok(bound.siteId, 'siteId minted on register');

			const docsScope = await createProjectScope(api, creator.token, projectId, {
				slug: 'docs',
				name: 'Docs',
			});
			assert.equal(docsScope.slug, 'docs');
			assert.equal(docsScope.pageCount ?? 0, 0);

			const listed = await api<{ scopes: Array<{ slug: string; pageCount: number }> }>(
				'GET',
				`/v1/projects/${projectId}/scopes`,
				{ token: creator.token },
			);
			assert.ok(listed.body.scopes.some((s) => s.slug === 'docs' && s.pageCount === 0));
			console.log(`  registered project=${projectId} siteId=${bound.siteId} scopes=docs (0 pages)`);
		});

		it('2. Plugin-equivalent Sales setup before publish → offer_not_ready', async () => {
			assert.ok(projectId);
			const setup = await setupCommerceLikePlugin(api, creator.token, projectId, {
				contactEmail,
				senderName: `G6b ${env.runId}`,
				creemApiKey: creemKey,
				offerName,
				offerSummary: 'Setup before publish',
				scopeSlug: 'docs',
			});
			connection = setup.connection;
			offer = setup.offer;

			assert.ok(connection.id);
			assert.equal(offerHasIssue(offer, 'offer_not_ready', 'docs'), true, 'expected offer_not_ready');
			assert.equal(offer.sellable === true, false, 'must not be sellable before live pages');
			console.log(`  offer=${offer.id} not_ready before publish (sellable=${offer.sellable})`);
		});

		it('3. Publish protected docs → offer becomes sellable', async () => {
			assert.ok(site && offer && projectId);
			const projectPath = driver.projectPath(site.name);
			published = await driver.buildAndPublish(
				site,
				{ token: creator.mdfKey, guest: false },
				{
					beforeBuild: async () => {
						await ensureCommerceStubPages({ projectPath, locale: 'en' });
					},
				},
			);
			assert.equal(published.projectId, projectId);
			publicBaseUrl = published.baseURL.endsWith('/') ? published.baseURL : `${published.baseURL}/`;
			assert.ok(publicBaseUrl.includes('/s/'));

			const home = await fetch(publicBaseUrl);
			assert.equal(home.ok, true);
			assert.match(await home.text(), new RegExp(homeCanary));

			const docsRes = await fetch(new URL('docs.html', publicBaseUrl).href);
			assert.equal(docsRes.ok, true);
			const docsHtml = await docsRes.text();
			assert.equal(docsHtml.includes(docsCanary), false);
			parseAccessShell(docsHtml, env.apiBase);

			const scopes = await api<{ scopes: Array<{ slug: string; pageCount: number }> }>(
				'GET',
				`/v1/projects/${projectId}/scopes`,
				{ token: creator.token },
			);
			const docs = scopes.body.scopes.find((s) => s.slug === 'docs');
			assert.ok(docs && docs.pageCount >= 1, 'ingest should attach docs pages');

			offer = await syncOffer(api, creator.token, projectId, offer.id);
			offer = await getOffer(api, creator.token, projectId, offer.id);
			assert.equal(offerHasIssue(offer, 'offer_not_ready', 'docs'), false);
			assert.equal(offer.sellable, true, 'offer should be sellable after publish + sync');

			// Stamp sellable offers into params.mdf.store for static store.html cards.
			published = await driver.buildAndPublish(
				site,
				{ token: creator.mdfKey, guest: false },
				{
					force: true,
					beforeBuild: async () => {
						await ensureCommerceStubPages({ projectPath, locale: 'en' });
					},
				},
			);
			publicBaseUrl = published.baseURL.endsWith('/') ? published.baseURL : `${published.baseURL}/`;
			const storeHtml = await (await fetch(new URL('store.html', publicBaseUrl).href)).text();
			assert.match(storeHtml, /mdf-store-buy/, 'store catalog must include buy buttons after stamp');
			console.log(`  published + sellable + store stamped offer=${offer.id} base=${publicBaseUrl}`);
		});

		it('4. Reader: buy → Key → unlock docs canary', async () => {
			assert.ok(browser && publicBaseUrl && offer);
			const result = await readerPurchaseAndUnlock(browser, {
				api,
				publicBaseUrl,
				lockedPageRel: 'docs.html',
				canary: docsCanary,
				readerEmail,
				creemApiKey: creemKey,
			});
			assert.ok(normalizeAccessKey(result.key).length > 8);

			const session = await api<{
				rejected: unknown[];
				keys: { status: string; grantsSummary: string[] }[];
			}>('POST', '/v1/public/access/session', {
				body: { projectId, secrets: [result.key] },
				ok: [200],
			});
			assert.equal(session.body.rejected.length, 0);
			const grants = session.body.keys.flatMap((k) => k.grantsSummary).join(' ');
			assert.match(grants, /docs/);
			console.log(`  reader purchase ok grants~=${grants.slice(0, 40)}`);
		});
	},
);

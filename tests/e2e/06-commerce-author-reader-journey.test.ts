/**
 * G6 — Author → reader commerce journey (authoritative happy path).
 *
 * Spec: arch/commerce/12-e2e-author-reader-journey.md
 *
 * Personal login → register project → catalog scopes → plugin-equivalent Sales
 * setup (contact + Creem + offer) → publish → reader buys → Key unlocks docs.
 * Optional: custom domain path; Dashboard Sales UI soft-check after API setup.
 *
 * Setup-before-publish closed loop (no Dashboard): see `08-commerce-setup-before-publish`.
 *
 * Opt-in (not part of default test:e2e:staging):
 *   E2E_COMMERCE=1 MDF_E2E_ENV=staging npm run test:e2e:commerce:staging
 *
 * Domain (optional, needs Aliyun + CF SaaS):
 *   E2E_COMMERCE_DOMAIN=1 …
 *
 * Browser UI (Dashboard Sales + Creem checkout + unlock) defaults to headless.
 * Set E2E_HEADED=1 to watch Chromium.
 *
 * Never logs JWTs, Creem keys, or Access Key plaintext.
 */
import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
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
import {
	readerPurchaseAndUnlock,
	readerPurchaseFromStoreAndUnlock,
} from './helpers/commerce/reader.ts';
import { normalizeAccessKey } from './helpers/commerce/sanitize.ts';
import {
	bindE2eHostname,
	cleanupBoundDomain,
	domainPrereqs,
	loadDomainE2eConfig,
	type BoundDomain,
	type DomainE2eConfig,
} from './helpers/commerce/domain.ts';
import {
	createStagingCreator,
	stagingCreatorPrereqs,
	type StagingCreator,
} from './staging-creator.ts';
import {
	closeSalesDashboard,
	openDashboardSales,
	type SalesDashboardSession,
} from './ui/sales-dashboard-harness.ts';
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

const wantDomain = process.env.E2E_COMMERCE_DOMAIN === '1';
/** Default headless; E2E_HEADED=1 shows Dashboard / Creem / unlock browsers. */
const headed = process.env.E2E_HEADED === '1';

describe(
	'E2E Garden: commerce author→reader journey (G6)',
	{ skip, timeout: wantDomain ? 1_200_000 : 720_000, concurrency: 1 },
	() => {
		if (skip) {
			it(`skipped: ${skipReason}`, () => {
				console.log(`SKIP G6 commerce journey: ${skipReason}`);
			});
			return;
		}

		const env = loadGardenE2eEnv();
		const homeCanary = `MDF_G6_HOME_${env.runId}`;
		const docsCanary = `MDF_G6_DOCS_${env.runId}`;
		const membersCanary = `MDF_G6_MEMBERS_${env.runId}`;
		const docsTeaser = `Docs teaser ${env.runId}`;
		const offerName = `Garden G6 Offer ${env.runId}`;
		const contactEmail = `g6-creator-${env.runId}@mdfriday.test`;
		const readerEmail = `g6-reader-${env.runId}@mdfriday.test`;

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
		let sales: SalesDashboardSession | undefined;
		let browser: Browser | undefined;
		let issuedKey = '';
		let salesViaUi = false;
		let domainCfg: DomainE2eConfig | undefined;
		let bound: BoundDomain | undefined;

		before(async () => {
			creemKey = loadCreemTestApiKey();
			if (wantDomain) {
				const d = domainPrereqs();
				assert.equal(d.ok, true, `E2E_COMMERCE_DOMAIN=1 but domain prereqs missing: ${d.missing.join('; ')}`);
				domainCfg = loadDomainE2eConfig(env.runId);
			}
			creator = await createStagingCreator('g6', env.runId, { plan: 'personal' });
			api = createCommerceApi(creator.apiBase);
			const account = await api<{ plan?: string; kind?: string }>('GET', '/v1/account', {
				token: creator.token,
			});
			assert.equal(account.body.kind, 'user');
			assert.equal(account.body.plan, 'personal');
			console.log(
				`  g6 creator user=${creator.userId} plan=${creator.plan} api=${creator.apiBase}` +
					(domainCfg ? ` hostname=${domainCfg.hostname}` : ''),
			);

			driver = new GardenPluginDriver({
				apiBaseUrl: env.apiBase,
				publicBaseUrl: env.shareBase,
			});
			await driver.init();
			browser = await chromium.launch(
				playwrightLaunchOptions({ headless: !headed, slowMo: headed ? 80 : undefined }),
			);
			if (headed) console.log('  E2E_HEADED=1 — Chromium visible for Sales / checkout / unlock');
		});

		after(async () => {
			await closeSalesDashboard(sales);
			if (browser) await browser.close().catch(() => undefined);

			const keep = process.env.E2E_KEEP_DATA === '1';
			if (keep && published) {
				const fixture = {
					runId: env.runId,
					userId: creator?.userId,
					projectId,
					siteId: published.siteId,
					publicBaseUrl,
					hostname: bound?.hostname,
					offerId: offer?.id,
					readerEmail,
					salesViaUi,
					note: 'E2E_KEEP_DATA=1 — Key not written; re-purchase or Dashboard orders',
				};
				const out = path.join(process.cwd(), '.e2e-commerce-last.json');
				writeFileSync(out, JSON.stringify(fixture, null, 2));
				console.log(`  E2E_KEEP_DATA=1 wrote ${out} publicBaseUrl=${publicBaseUrl}`);
			}

			try {
				await cleanupBoundDomain(api, creator.token, bound, domainCfg, { keepData: keep });
			} catch (err) {
				console.warn('domain cleanup', err instanceof Error ? err.message : err);
			}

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

		it('1. Personal: register project + catalog scopes (before publish)', async () => {
			const catalog = await fetchThemeCatalog(env.apiBase, creator.mdfKey);
			const theme = pickE2eTheme(catalog);
			assert.ok(theme.packUrl, `theme ${theme.slug} entitled for personal creator`);
			console.log(`  theme=${theme.slug}@${theme.version}`);

			driver.writeVault({
				'Garden/index.md': `---
title: G6 Commerce garden
---
# G6 Commerce garden

Public homepage. See [[docs]] and [[members]].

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
				'Garden/members.md': `---
title: Members
access: protected
access_scope: members
teaser: Members teaser ${env.runId}
---
# Members

${membersCanary}
`,
			});

			site = await driver.createFolderProject('g6-commerce', 'Garden', theme);
			assert.equal(existsSync(driver.projectPath(site.name)), true);

			const bound = await driver.ensureRemoteBinding(site, { token: creator.mdfKey });
			projectId = bound.projectId;
			assert.ok(projectId.startsWith('p_'), projectId);

			await createProjectScope(api, creator.token, projectId, { slug: 'docs', name: 'Docs' });
			await createProjectScope(api, creator.token, projectId, {
				slug: 'members',
				name: 'Members',
			});
			const resources = await api<{ resources: Array<{ slug: string; pageCount: number }> }>(
				'GET',
				`/v1/projects/${projectId}/resources`,
				{ token: creator.token },
			);
			assert.ok(resources.body.resources.some((s) => s.slug === 'docs' && s.pageCount === 0));
			assert.ok(resources.body.resources.some((s) => s.slug === 'members' && s.pageCount === 0));
			console.log(`  registered project=${projectId} resources=docs,members (0 pages)`);
		});

		it('2. Plugin-equivalent Sales setup (contact → Creem → offer) before publish', async () => {
			assert.ok(projectId);
			const setup = await setupCommerceLikePlugin(api, creator.token, projectId, {
				contactEmail,
				senderName: `G6 ${env.runId}`,
				creemApiKey: creemKey,
				offerName,
				offerSummary: 'Garden G6 docs access (one-time)',
				scopeSlug: 'docs',
			});
			connection = setup.connection;
			offer = setup.offer;
			assert.equal(offer.sellable, true, 'product becomes sellable after local Creem sync');

			// Soft: Dashboard UI can edit the same resources (optional; API already authoritative).
			try {
				sales = await openDashboardSales({
					siteBaseUrl: creator.siteBaseUrl,
					userJwt: creator.token,
					userId: creator.userId,
					email: creator.email,
					projectId,
					tab: 'overview',
					headless: !headed,
				});
				salesViaUi = true;
				console.log('  Dashboard Sales opened (setup already done via API)');
			} catch (uiErr) {
				console.warn(
					'  Dashboard Sales open skipped:',
					uiErr instanceof Error ? uiErr.message.slice(0, 160) : uiErr,
				);
			}

			const oneTime = offer.prices.find((p) => p.billing === 'one_time');
			assert.ok(oneTime, 'one-time price');
			const synced = (oneTime!.listings ?? []).every((l) => l.syncStatus === 'synced');
			assert.equal(synced, true, 'listing synced to Creem');
			console.log(`  product=${offer.id} connection=${connection.id}`);
		});

		it('3. Publish (encrypt + stubs) → offer becomes sellable', async () => {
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
			assert.ok(published.baseURL.includes('/s/'));

			const home = await fetch(publicBaseUrl);
			assert.equal(home.ok, true);
			assert.match(await home.text(), new RegExp(homeCanary));

			const docsRes = await fetch(new URL('docs.html', publicBaseUrl).href);
			assert.equal(docsRes.ok, true);
			const docsHtml = await docsRes.text();
			assert.equal(docsHtml.includes(docsCanary), false, 'docs canary must be encrypted');
			parseAccessShell(docsHtml, env.apiBase);
			assert.match(docsHtml, /mdf-access-card|mdf-encrypt-content/i);

			for (const rel of ['purchase.html', 'store.html', 'privacy.html']) {
				const r = await fetch(new URL(rel, publicBaseUrl).href);
				assert.equal(r.ok, true, `${rel} missing after publish`);
			}

			offer = await syncOffer(api, creator.token, projectId, offer.id);
			offer = await getOffer(api, creator.token, projectId, offer.id);
			assert.equal(offerHasIssue(offer, 'offer_not_ready', 'docs'), false);
			assert.equal(offer.sellable, true);

			// Store catalog stamps only sellable offers — republish after sync so store.html has cards.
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
			assert.match(storeHtml, /mdf-store-root|mdf-store-layout|mdf-store-page/i, 'store shell missing');
			assert.match(storeHtml, /mdf-store-buy/, 'store must list stamped sellable buy buttons');
			assert.match(storeHtml, new RegExp(offerName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
			console.log(`  published sellable offer=${offer.id} store stamped base=${publicBaseUrl}`);
		});

		it('4. Reader: buy on locked page → Key → unlock docs canary', async () => {
			assert.ok(browser && publicBaseUrl && offer);
			const result = await readerPurchaseAndUnlock(browser, {
				api,
				publicBaseUrl,
				lockedPageRel: 'docs.html',
				canary: docsCanary,
				readerEmail,
				creemApiKey: creemKey,
			});
			issuedKey = result.key;
			assert.ok(normalizeAccessKey(issuedKey).length > 8);

			// Members must stay locked (offer grants docs only)
			const membersHtml = await (await fetch(new URL('members.html', publicBaseUrl).href)).text();
			assert.equal(membersHtml.includes(membersCanary), false);

			const session = await api<{
				rejected: unknown[];
				keys: { status: string; grantsSummary: string[] }[];
			}>('POST', '/v1/public/access/session', {
				body: { projectId, secrets: [issuedKey] },
				ok: [200],
			});
			assert.equal(session.body.rejected.length, 0);
			assert.ok(session.body.keys.some((k) => k.status === 'active'));
			const grants = session.body.keys.flatMap((k) => k.grantsSummary).join(' ');
			assert.match(grants, /docs/);
			console.log(`  reader purchase ok grants~=${grants.slice(0, 40)}`);
		});

		it('4b. Reader: buy from store.html → Key → unlock docs', async () => {
			assert.ok(browser && publicBaseUrl && offer);
			const storeReader = `g6-store-reader-${env.runId}@mdfriday.test`;
			const result = await readerPurchaseFromStoreAndUnlock(browser, {
				api,
				publicBaseUrl,
				lockedPageRel: 'docs.html',
				canary: docsCanary,
				readerEmail: storeReader,
				creemApiKey: creemKey,
			});
			assert.ok(normalizeAccessKey(result.key).length > 8);
			console.log('  store.html purchase ok');

			const insightsDeadline = Date.now() + 45_000;
			let orders = 0;
			while (Date.now() < insightsDeadline) {
				const insights = await fetch(`${env.apiBase}/v1/projects/${projectId}/insights?range=7d`, {
					headers: { authorization: `Bearer ${creator.token}`, accept: 'application/json' },
				});
				assert.equal(insights.status, 200, await insights.clone().text());
				const body = (await insights.json()) as { metrics?: { orders?: number } };
				orders = Number(body.metrics?.orders ?? 0);
				if (orders >= 1) break;
				await new Promise((r) => setTimeout(r, 2000));
			}
			assert.ok(orders >= 1, `Insights should record fulfilled orders, got ${orders}`);
			console.log(`  insights orders=${orders}`);
		});

		it('5. Custom domain: bind → republish custom → buy & unlock on hostname', async () => {
			if (!wantDomain) {
				console.log(
					'  skip domain — set E2E_COMMERCE_DOMAIN=1 (+ Aliyun/CF SaaS) to bind e2e hostname',
				);
				return;
			}
			assert.ok(site && projectId && domainCfg && browser && offer);

			bound = await bindE2eHostname(api, creator.token, projectId, domainCfg);
			assert.equal(bound.hostname, domainCfg.hostname);

			const projectPath = driver.projectPath(site.name);
			published = await driver.buildAndPublish(
				site,
				{ token: creator.mdfKey, guest: false },
				{
					force: true,
					hostingMode: 'custom',
					publicBaseUrl: bound.publicBaseUrl,
					beforeBuild: async () => {
						await ensureCommerceStubPages({ projectPath, locale: 'en' });
					},
				},
			);
			publicBaseUrl = published.baseURL.endsWith('/') ? published.baseURL : `${published.baseURL}/`;
			assert.equal(published.projectId, projectId);
			assert.ok(
				publicBaseUrl.includes(bound.hostname),
				`expected custom baseURL with ${bound.hostname}, got ${publicBaseUrl}`,
			);

			const home = await fetch(publicBaseUrl);
			assert.equal(home.ok, true, `custom home ${publicBaseUrl} → ${home.status}`);
			const homeHtml = await home.text();
			assert.match(homeHtml, new RegExp(homeCanary));

			const docsRes = await fetch(new URL('docs.html', publicBaseUrl).href);
			assert.equal(docsRes.ok, true);
			const docsHtml = await docsRes.text();
			assert.equal(docsHtml.includes(docsCanary), false, 'docs still encrypted on custom domain');

			const domainReader = `g6-domain-reader-${env.runId}@mdfriday.test`;
			const result = await readerPurchaseAndUnlock(browser, {
				api,
				publicBaseUrl,
				lockedPageRel: 'docs.html',
				canary: docsCanary,
				readerEmail: domainReader,
				creemApiKey: creemKey,
			});
			assert.ok(normalizeAccessKey(result.key).length > 8);
			console.log(
				`  domain journey ok hostname=${bound.hostname} certWait=${bound.certWaitSeconds}s ca=${bound.certCa}`,
			);
		});
	},
);

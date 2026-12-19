/**
 * MVP core loop on staging:
 * publish → consented form subscribe → Insights pageviews/subscriptions →
 * manual Access Key grant/revoke on a protected resource.
 *
 * Commerce purchase and campaign email stay in the opt-in 06/08/10 journeys.
 *
 *   MDF_E2E_ENV=staging node --experimental-strip-types --test --test-timeout=480000 tests/e2e/11-mvp-core-loop.test.ts
 */
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { loadGardenE2eEnv } from './env.ts';
import {
	GardenPluginDriver,
	fetchThemeCatalog,
	pickE2eTheme,
	type PluginPublishResult,
} from './garden-plugin-driver.ts';
import { parseAccessShell, unlockPublishedPage } from './access-unlock.ts';
import {
	cleanupStagingCreator,
	createStagingCreator,
	stagingCreatorPrereqs,
	type StagingCreator,
} from './staging-creator.ts';
import { probePublishedPage } from './ui/visitor-unlock.ts';

const prereq = stagingCreatorPrereqs();
const skip = process.env.E2E_SKIP === '1' || !prereq.ok;
const skipReason =
	process.env.E2E_SKIP === '1'
		? 'E2E_SKIP set'
		: !prereq.ok
			? `staging creator prereqs missing: ${prereq.missing.join('; ')}`
			: '';

describe('E2E Garden: MVP core loop (publish, subscribe, access, insights)', { skip, timeout: 480_000 }, () => {
	if (skip) {
		it(`skipped: ${skipReason}`, () => {
			console.log(`SKIP MVP core loop: ${skipReason}`);
		});
		return;
	}

	const env = loadGardenE2eEnv();
	const homeCanary = `MDF_MVP_HOME_${env.runId}`;
	const docsCanary = `MDF_MVP_DOCS_${env.runId}`;
	const readerEmail = `mvp-reader-${env.runId}@simulator.amazonses.com`;

	let driver: GardenPluginDriver;
	let creator: StagingCreator;
	let published: PluginPublishResult | undefined;
	let projectId = '';
	let publicBaseUrl = '';
	let formId = '';
	let accessKey = '';
	let accessKeyId = '';

	before(async () => {
		creator = await createStagingCreator('mvp', env.runId, { plan: 'personal' });
		driver = new GardenPluginDriver({
			apiBaseUrl: env.apiBase,
			publicBaseUrl: env.shareBase,
		});
		await driver.init();
	});

	after(async () => {
		const keep = process.env.E2E_KEEP_DATA === '1';
		await cleanupStagingCreator(creator, {
			projectId: keep ? undefined : projectId || undefined,
			clientHeader: driver?.clientHeader,
			keepData: keep,
		});
		driver?.dispose();
	});

	it('1. publishes public home + protected docs and stamps a consented subscribe form', async () => {
		const catalog = await fetchThemeCatalog(env.apiBase, creator.mdfKey);
		const theme = pickE2eTheme(catalog);
		assert.ok(theme.packUrl, `theme ${theme.slug} entitled`);

		driver.writeVault({
			'Garden/index.md': `---
title: MVP garden
---
# MVP garden

${homeCanary}
`,
			'Garden/docs.md': `---
title: Docs
access: protected
access_scope: docs
teaser: Docs teaser ${env.runId}
---
# Docs

${docsCanary}
`,
		});

		const site = await driver.createFolderProject('mvp-core', 'Garden', theme);
		published = await driver.buildAndPublish(site, { token: creator.mdfKey, guest: false }, { force: true });
		projectId = published.projectId;
		publicBaseUrl = published.baseURL.endsWith('/') ? published.baseURL : `${published.baseURL}/`;
		assert.ok(projectId.startsWith('p_'), projectId);

		const home = await probePublishedPage({
			pageUrl: `${publicBaseUrl}index.html?mvp=${env.runId}`,
			canary: homeCanary,
		});
		assert.equal(home.status, 200, home.html.slice(0, 200));
		assert.equal(home.hasCanary, true);
		assert.match(home.html, /name="consent"/, 'published subscribe form must ask for consent');

		const docsHtml = await (await fetch(`${publicBaseUrl}docs.html?mvp=${env.runId}`)).text();
		assert.equal(docsHtml.includes(docsCanary), false);
		parseAccessShell(docsHtml, env.apiBase);

		const resources = await fetch(`${env.apiBase}/v1/projects/${projectId}/resources`, {
			headers: { authorization: `Bearer ${creator.token}`, accept: 'application/json' },
		});
		assert.equal(resources.status, 200);
		const resourceBody = (await resources.json()) as { resources: Array<{ slug: string; pageCount: number }> };
		assert.ok(resourceBody.resources.some((row) => row.slug === 'docs' && row.pageCount >= 1));
		console.log(`  published project=${projectId} theme=${theme.slug}@${theme.version}`);
	});

	it('2. rejects unchecked consent, then records a consented form subscription', async () => {
		assert.ok(projectId && publicBaseUrl);
		const formRes = await fetch(`${env.apiBase}/v1/projects/${projectId}/forms`, {
			method: 'POST',
			headers: {
				authorization: `Bearer ${creator.token}`,
				'content-type': 'application/json',
			},
			body: JSON.stringify({ title: `MVP form ${env.runId}` }),
		});
		assert.equal(formRes.status, 201, await formRes.clone().text());
		formId = ((await formRes.json()) as { id: string }).id;

		const denied = await fetch(`${env.apiBase}/v1/public/subscribe`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				project: projectId,
				email: readerEmail,
				form: formId,
				consent: '0',
				t: 2500,
				w: '1',
			}),
		});
		assert.equal(denied.status, 400);

		const sub = await fetch(`${env.apiBase}/v1/public/subscribe`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({
				project: projectId,
				email: readerEmail,
				form: formId,
				consent: '1',
				url: `${publicBaseUrl}index.html`,
				utm_source: 'mvp-e2e',
				t: 2500,
				w: '1',
			}),
		});
		assert.equal(sub.status, 200, await sub.text());

		const people = await fetch(`${env.apiBase}/v1/projects/${projectId}/subscriptions`, {
			headers: { authorization: `Bearer ${creator.token}`, accept: 'application/json' },
		});
		assert.equal(people.status, 200);
		const peopleBody = (await people.json()) as {
			subscriptions?: Array<{ email?: string; marketingConsent?: boolean }>;
		};
		assert.ok(
			(peopleBody.subscriptions ?? []).some(
				(row) => String(row.email ?? '').toLowerCase() === readerEmail.toLowerCase(),
			),
			'subscription list should include the consented reader',
		);
	});

	it('3. grants and revokes an Access Key for the docs resource', async () => {
		assert.ok(projectId && publicBaseUrl);
		const issued = await fetch(`${env.apiBase}/v1/projects/${projectId}/access-keys`, {
			method: 'POST',
			headers: {
				authorization: `Bearer ${creator.token}`,
				'content-type': 'application/json',
			},
			body: JSON.stringify({ label: `MVP ${env.runId.slice(-6)}`, grants: [{ scope: 'docs' }] }),
		});
		assert.equal(issued.status, 201, await issued.clone().text());
		const keyBody = (await issued.json()) as { id: string; secret: string };
		accessKeyId = keyBody.id;
		accessKey = keyBody.secret.replace(/-/g, '');
		const docsHtml = await (await fetch(`${publicBaseUrl}docs.html?unlock=${env.runId}`)).text();
		assert.ok((await unlockPublishedPage(env.apiBase, docsHtml, accessKey)).plainHtml.includes(docsCanary));

		const revoked = await fetch(`${env.apiBase}/v1/projects/${projectId}/access-keys/${accessKeyId}/revoke`, {
			method: 'POST',
			headers: { authorization: `Bearer ${creator.token}`, accept: 'application/json' },
		});
		assert.equal(revoked.ok, true);
		await assert.rejects(() => unlockPublishedPage(env.apiBase, docsHtml, accessKey));
	});

	it('4. Insights shows pageviews and the new subscription', async () => {
		assert.ok(projectId && publicBaseUrl);
		await fetch(`${publicBaseUrl}index.html?insights=${env.runId}`);
		const deadline = Date.now() + 45_000;
		let metrics = { pageviews: 0, newSubscriptions: 0 };
		while (Date.now() < deadline) {
			const res = await fetch(`${env.apiBase}/v1/projects/${projectId}/insights?range=7d`, {
				headers: { authorization: `Bearer ${creator.token}`, accept: 'application/json' },
			});
			assert.equal(res.status, 200, await res.clone().text());
			const body = (await res.json()) as { metrics?: { pageviews?: number; newSubscriptions?: number } };
			metrics = {
				pageviews: Number(body.metrics?.pageviews ?? 0),
				newSubscriptions: Number(body.metrics?.newSubscriptions ?? 0),
			};
			if (metrics.pageviews >= 1 && metrics.newSubscriptions >= 1) break;
			await new Promise((r) => setTimeout(r, 2000));
		}
		assert.ok(metrics.pageviews >= 1, `expected pageviews, got ${metrics.pageviews}`);
		assert.ok(metrics.newSubscriptions >= 1, `expected subscriptions, got ${metrics.newSubscriptions}`);
		console.log(`  insights pageviews=${metrics.pageviews} subscriptions=${metrics.newSubscriptions}`);
	});
});

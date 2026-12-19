/**
 * I10 End-to-End Staging Journey (real theme CDN + @mdfriday/core + obsidian-digital-garden +
 * Cloudflare staging API/Hosting + AWS SES staging + EventBridge + Queue + D1).
 *
 * Opt-in via `E2E_EMAIL=1`:
 *   E2E_EMAIL=1 node --experimental-strip-types --test --test-timeout=480000 tests/e2e/10-newsletter-journey.test.ts
 *
 * Journey:
 * 1. Bootstrap disposable Pro creator on staging + MDF key
 * 2. Enable email, register + verify `mail.fsky.top`, create sender via `ObsidianNewsletterService`
 * 3. Create a source site project, a subscribe form, and 2 consented SES simulator subscribers
 * 4. Fetch real `essay@1.0.0` theme from staging CDN (`cdn.fsky.top`), write a Markdown note with a
 *    real local PNG image + `{{subscriber.name}}` + external link, build with Foundry SSG +
 *    `transformBuiltNewsletterDir` (inlining real `base-email.css` + `essay.css`, rewriting images)
 * 5. Publish assets via `ObsidianPublishService` (`kind: 'newsletter'`, `visibility: 'public'`) ->
 *    verify hosted `/i/<slug>/` web page & `/i/<slug>/media/hero.png` image are live (HTTP 200)
 * 6. Create campaign draft via `ObsidianNewsletterService`, send `[TEST]`, trigger formal `send()`,
 *    wait for real AWS SES delivery via EventBridge (`deliveredCount === 2`)
 * 7. Trigger open (human + Apple MPP UA), click 302 redirect, and one-click unsubscribe ->
 *    verify `ObsidianNewsletterService.getCampaign(...)` reports every metric accurately!
 */
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, describe, it } from 'node:test';
import {
	CloudflareSession,
	MdfridayControlPlaneClient,
	createObsidianBuildService,
	createObsidianNewsletterService,
	createObsidianProjectConfigService,
	createObsidianProjectService,
	createObsidianPublishService,
	createObsidianWorkspaceService,
	renderPreviewEmail,
	transformBuiltNewsletterDir,
	type EmailArtifact,
	type NewsletterFsPort,
	type ObsidianNewsletterService,
} from '@mdfriday/core';
import {
	buildNewsletterMarkdownWithFrontmatter,
	computeCampaignRates,
	parseNoteForNewsletter,
	pickNewsletterTheme,
	slugifyNewsletterIssue,
} from '../../src/newsletter/newsletter-core.ts';
import { entryToMdfridayParams, entryToModuleImport } from '../../src/theme/theme-config.ts';
import type { CatalogEntry } from '../../src/theme/types.ts';
import { loadGardenE2eEnv } from './env.ts';
import {
	cleanupStagingCreator,
	createStagingCreator,
	stagingCreatorPrereqs,
	type StagingCreator,
} from './staging-creator.ts';
import { fetchThemeCatalog } from './garden-plugin-driver.ts';

const RUN = process.env.E2E_EMAIL === '1';
const SENDER_DOMAIN = process.env.E2E_EMAIL_DOMAIN || 'mail.fsky.top';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORKSPACE_ROOT = path.resolve(HERE, '../../..');
const CF_ROOT = path.resolve(WORKSPACE_ROOT, 'cloudflare');

// Minimal valid 1x1 PNG (67 bytes)
const TINY_PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
	'base64',
);

const SUB_A = 'success+garden-nl-a@simulator.amazonses.com';
const SUB_B = 'success+garden-nl-b@simulator.amazonses.com';
const TEST_RECIPIENT = 'success+garden-nl-test@simulator.amazonses.com';

function sqlStr(v: string): string {
	return `'${v.replace(/'/g, "''")}'`;
}

function d1Run(accountId: string, sql: string): string {
	const wrangler = path.join(CF_ROOT, 'node_modules/.bin/wrangler');
	const cfg = path.join(CF_ROOT, 'workers/api/wrangler.toml');
	const env = { ...process.env, CLOUDFLARE_ACCOUNT_ID: accountId };
	delete env.CF_API_TOKEN;
	const r = spawnSync(
		wrangler,
		['d1', 'execute', 'mdfriday-staging', '--env', 'staging', '--remote', '-c', cfg, '--json', '--command', sql],
		{ cwd: CF_ROOT, encoding: 'utf8', env, maxBuffer: 10 * 1024 * 1024 },
	);
	if (r.status !== 0) {
		throw new Error(`wrangler d1 failed: ${(r.stderr || r.stdout || '').slice(0, 400)}`);
	}
	return r.stdout;
}

function d1Select<T = Record<string, unknown>>(accountId: string, sql: string): T[] {
	const out = d1Run(accountId, sql);
	const parsed = JSON.parse(out) as Array<{ results?: T[] }>;
	return parsed[0]?.results ?? [];
}

function loadTrackingSecret(): string {
	if (process.env.E2E_EMAIL_TRACKING_SECRET) return process.env.E2E_EMAIL_TRACKING_SECRET;
	const p = path.join(WORKSPACE_ROOT, 'aws/.secrets/staging.json');
	if (existsSync(p)) {
		const raw = JSON.parse(readFileSync(p, 'utf8')) as { trackingSecret?: string };
		if (raw.trackingSecret) return raw.trackingSecret;
	}
	return '';
}

function signToken(secret: string, payload: Record<string, unknown>): string {
	const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
	const sig = createHmac('sha256', secret).update(body).digest('hex');
	return `${body}.${sig}`;
}

function createFetchHttpClient() {
	const wrap = async (method: string, url: string, body?: unknown, headers?: Record<string, string>) => {
		const h: Record<string, string> = { ...(headers ?? {}) };
		if (body !== undefined && !h['content-type'] && !h['Content-Type']) {
			h['content-type'] = 'application/json';
		}
		const res = await fetch(url, {
			method,
			headers: h,
			...(body !== undefined ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
		});
		const text = await res.text();
		return {
			status: res.status,
			ok: res.ok,
			headers: Object.fromEntries(res.headers.entries()),
			text: async () => text,
			json: async () => (text ? JSON.parse(text) : null),
		};
	};
	return {
		get: (url: string, headers?: Record<string, string>) => wrap('GET', url, undefined, headers),
		postJSON: (url: string, body: unknown, headers?: Record<string, string>) => wrap('POST', url, body, headers),
		patchJSON: (url: string, body: unknown, headers?: Record<string, string>) => wrap('PATCH', url, body, headers),
		putJSON: (url: string, body: unknown, headers?: Record<string, string>) => wrap('PUT', url, body, headers),
		delete: (url: string, headers?: Record<string, string>) => wrap('DELETE', url, undefined, headers),
		postBinary: async (url: string, data: Uint8Array, headers?: Record<string, string>) => {
			const res = await fetch(url, { method: 'POST', headers: headers ?? {}, body: data });
			const text = await res.text();
			return { status: res.status, ok: res.ok, headers: {}, text: async () => text, json: async () => null };
		},
		putBinary: async (url: string, data: Uint8Array, headers?: Record<string, string>) => {
			const res = await fetch(url, { method: 'PUT', headers: headers ?? {}, body: data });
			const text = await res.text();
			return { status: res.status, ok: res.ok, headers: {}, text: async () => text, json: async () => null };
		},
		head: (url: string, headers?: Record<string, string>) => wrap('HEAD', url, undefined, headers),
	};
}

function createNodeFsPort(): NewsletterFsPort {
	return {
		async readText(p: string) {
			return readFileSync(p, 'utf8');
		},
		async writeText(p: string, c: string) {
			writeFileSync(p, c, 'utf8');
		},
		async removeFile(p: string) {
			rmSync(p, { force: true });
		},
		async exists(p: string) {
			return existsSync(p);
		},
	};
}

async function waitFor<T>(
	label: string,
	fn: () => Promise<T | null>,
	timeoutMs: number,
	intervalMs = 3000,
): Promise<T> {
	const deadline = Date.now() + timeoutMs;
	let last: T | null = null;
	while (Date.now() < deadline) {
		last = await fn();
		if (last) return last;
		await new Promise((r) => setTimeout(r, intervalMs));
	}
	throw new Error(`Timed out waiting for ${label}; last=${JSON.stringify(last)}`);
}

describe('E2E I10: Obsidian Garden Newsletter full staging journey', { skip: !RUN, timeout: 480_000 }, () => {
	const env = loadGardenE2eEnv();
	const cdnBase = (process.env.MDF_E2E_CDN_BASE || 'https://cdn.fsky.top').replace(/\/$/, '');
	let creator: StagingCreator;
	let trackingSecret = '';
	let tempRoot = '';
	let workspaceDir = '';

	let newsletterSvc: ObsidianNewsletterService;
	let publishSvc: ReturnType<typeof createObsidianPublishService>;
	let projectSvc: ReturnType<typeof createObsidianProjectService>;
	let configSvc: ReturnType<typeof createObsidianProjectConfigService>;
	let buildSvc: ReturnType<typeof createObsidianBuildService>;

	let sourceProjectId = '';
	let newsletterProjectId = '';
	let senderId = '';
	let campaignId = '';
	let releaseId = '';
	let newsletterUrl = '';
	let issueSlug = '';
	let essayTheme: CatalogEntry;
	let builtArtifact: EmailArtifact;

	before(async () => {
		const pre = stagingCreatorPrereqs();
		assert.ok(pre.ok, `Staging prereqs missing: ${pre.missing.join('; ')}`);
		trackingSecret = loadTrackingSecret();
		assert.ok(trackingSecret, 'Missing trackingSecret (aws/.secrets/staging.json or E2E_EMAIL_TRACKING_SECRET)');

		creator = await createStagingCreator('nl', env.runId, { plan: 'pro' });
		tempRoot = mkdtempSync(path.join(tmpdir(), 'mdf-garden-nl-e2e-'));
		workspaceDir = path.join(tempRoot, 'workspace');
		mkdirSync(workspaceDir, { recursive: true });

		const wsSvc = createObsidianWorkspaceService();
		const initRes = await wsSvc.initWorkspace(workspaceDir);
		assert.equal(initRes.success, true, `initWorkspace: ${initRes.error}`);

		const httpClient = createFetchHttpClient();
		const controlPlane = new MdfridayControlPlaneClient(creator.apiBase, httpClient);
		const session = new CloudflareSession(controlPlane);
		session.setKey(creator.mdfKey, 'account');

		newsletterSvc = createObsidianNewsletterService(httpClient, {
			apiBaseUrl: creator.apiBase,
			session,
		});
		publishSvc = createObsidianPublishService(httpClient, {
			apiBaseUrl: creator.apiBase,
			publicBaseUrl: env.shareBase,
		});
		projectSvc = createObsidianProjectService();
		configSvc = createObsidianProjectConfigService();
		buildSvc = createObsidianBuildService();
	});

	after(async () => {
		try {
			if (creator) {
				const u = sqlStr(creator.userId);
				for (const sql of [
					`DELETE FROM email_engagement_events WHERE campaign_id IN (SELECT id FROM email_campaigns WHERE user_id = ${u})`,
					`DELETE FROM email_campaign_links WHERE campaign_id IN (SELECT id FROM email_campaigns WHERE user_id = ${u})`,
					`DELETE FROM email_messages WHERE user_id = ${u}`,
					`DELETE FROM email_campaigns WHERE user_id = ${u}`,
					`DELETE FROM email_senders WHERE user_id = ${u}`,
					`DELETE FROM email_domains WHERE user_id = ${u}`,
					`DELETE FROM domains WHERE user_id = ${u} AND purpose = 'newsletter'`,
					`DELETE FROM email_tenants WHERE user_id = ${u}`,
					`DELETE FROM email_quota_ledger WHERE user_id = ${u}`,
					`DELETE FROM site_subscribers WHERE owner_user_id = ${u}`,
					`DELETE FROM subscriptions WHERE project_id IN (SELECT id FROM projects WHERE user_id = ${u})`,
					`DELETE FROM persons WHERE account_id = ${u}`,
					`DELETE FROM forms WHERE account_id = ${u}`,
				]) {
					try {
						d1Run(creator.accountId, sql);
					} catch {
						// best-effort cleanup
					}
				}
				await cleanupStagingCreator(creator, { keepData: false });
			}
		} finally {
			if (tempRoot) rmSync(tempRoot, { recursive: true, force: true });
		}
	});

	it('1. enables email, verifies staging domain & creates sender via ObsidianNewsletterService', async () => {
		const en = await newsletterSvc.enable();
		assert.equal(en.success, true, `enable: ${en.error}`);

		const reg = await newsletterSvc.registerDomain(SENDER_DOMAIN);
		assert.equal(reg.success, true, `registerDomain: ${reg.error}`);
		assert.ok(reg.data?.id);
		assert.ok((reg.data?.dnsRecords.length ?? 0) >= 5, 'expected full DNS bundle (SaaS + Verify + DKIM + DMARC)');

		const ver = await newsletterSvc.verifyDomain(reg.data.id);
		assert.equal(ver.success, true, `verifyDomain: ${ver.error}`);
		assert.equal(ver.data?.verificationStatus, 'verified');

		const snd = await newsletterSvc.createSender({
			domainId: reg.data.id,
			fromLocalPart: 'garden-e2e',
			fromName: 'Garden E2E Weekly',
			replyTo: 'reply@fsky.top',
		});
		assert.equal(snd.success, true, `createSender: ${snd.error}`);
		senderId = snd.data!.id;
		console.log(`  sender=${snd.data!.fromEmail} (${senderId})`);
	});

	it('2. creates audience source site + 2 active subscribers and verifies estimateAudience', async () => {
		const projRes = await fetch(`${creator.apiBase}/v1/projects`, {
			method: 'POST',
			headers: {
				authorization: `Bearer ${creator.mdfKey}`,
				'content-type': 'application/json',
			},
			body: JSON.stringify({ kind: 'folder', title: `Newsletter Source ${env.runId}` }),
		});
		assert.equal(projRes.status, 201);
		const projBody = (await projRes.json()) as { id: string };
		sourceProjectId = projBody.id;

		const formRes = await fetch(`${creator.apiBase}/v1/projects/${sourceProjectId}/forms`, {
			method: 'POST',
			headers: {
				authorization: `Bearer ${creator.token}`,
				'content-type': 'application/json',
			},
			body: JSON.stringify({ title: `Newsletter form ${env.runId}` }),
		});
		const formText = await formRes.text();
		assert.equal(formRes.status, 201, formText);
		const formBody = JSON.parse(formText) as { id: string };

		for (const email of [SUB_A, SUB_B]) {
			const denied = await fetch(`${creator.apiBase}/v1/public/subscribe`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					project: sourceProjectId,
					email,
					form: formBody.id,
					consent: '0',
					t: 2500,
					w: '1',
				}),
			});
			assert.equal(denied.status, 400, 'unchecked consent must be rejected');

			const sub = await fetch(`${creator.apiBase}/v1/public/subscribe`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({
					project: sourceProjectId,
					email,
					form: formBody.id,
					consent: '1',
					t: 2500,
					w: '1',
				}),
			});
			assert.equal(sub.status, 200, await sub.text());
		}

		const est = await newsletterSvc.estimateAudience([sourceProjectId]);
		assert.equal(est.success, true, `estimateAudience: ${est.error}`);
		assert.equal(est.data?.recipients, 2);
		assert.equal(est.data?.quota.enough, true);
		console.log(`  sourceProject=${sourceProjectId} estimatedRecipients=${est.data?.recipients}`);
	});

	it('3. fetches real essay@1.0.0 from staging CDN, builds note with local PNG image & inlines CSS', async () => {
		const catalog = await fetchThemeCatalog(creator.apiBase, creator.mdfKey);
		const picked = pickNewsletterTheme(catalog as unknown as CatalogEntry[]);
		assert.ok(picked, 'essay newsletter theme must exist in staging CDN catalog');
		assert.equal(picked.slug, 'essay');
		assert.ok(picked.packUrl, 'essay theme must have a resolved packUrl');
		essayTheme = picked;

		const rawNote = `---
title: "Garden Weekly ${env.runId}"
description: "Testing real image + link + personalization end-to-end."
---

Hi {{subscriber.name}}, welcome to issue **${env.runId}**!

![Hero Diagram](media/hero.png)

Read the full guide on [MDFriday Docs](https://mdfriday.com/docs/newsletter?run=${env.runId}).
`;
		const parsed = parseNoteForNewsletter(rawNote, `weekly-${env.runId}`);
		issueSlug = slugifyNewsletterIssue(`garden-nl-${env.runId}`);

		const localName = '_mdf_newsletter_e2e';
		const created = await projectSvc.createProject({ workspacePath: workspaceDir, name: localName });
		assert.equal(created.success, true, `createProject: ${created.error}`);
		const projectPath = created.data!.path;

		rmSync(path.join(projectPath, 'content'), { recursive: true, force: true });
		mkdirSync(path.join(projectPath, 'content'), { recursive: true });
		mkdirSync(path.join(projectPath, 'static', 'media'), { recursive: true });
		writeFileSync(path.join(projectPath, 'static', 'media', 'hero.png'), TINY_PNG);
		writeFileSync(
			path.join(projectPath, 'content', '_index.md'),
			buildNewsletterMarkdownWithFrontmatter(rawNote, {
				title: parsed.title,
				subtitle: parsed.previewText,
			}),
			'utf8',
		);

		const canonicalBaseUrl = `https://${SENDER_DOMAIN}/i/${issueSlug}/`;
		const cfgRes = await configSvc.setAll(workspaceDir, localName, {
			title: 'Garden E2E Weekly',
			baseURL: canonicalBaseUrl,
			languageCode: 'en',
			params: { mdfriday: entryToMdfridayParams(essayTheme) },
			module: { imports: [entryToModuleImport(essayTheme)] },
		});
		assert.equal(cfgRes.success, true, `setAll: ${cfgRes.error}`);

		const buildRes = await buildSvc.buildProject({
			workspacePath: workspaceDir,
			projectNameOrPath: localName,
			clean: true,
		});
		assert.equal(buildRes.success, true, `buildProject: ${buildRes.error}`);
		const publicDir = buildRes.data?.outputDir || path.join(projectPath, 'public');

		const transformed = await transformBuiltNewsletterDir(createNodeFsPort(), publicDir, {
			newsletterHost: SENDER_DOMAIN,
			issueSlug,
			webVisibility: 'public',
			siteName: 'Garden E2E Weekly',
			subject: parsed.subject,
			previewText: parsed.previewText,
			senderId,
			fetchRemoteCss: async (url) => {
				const r = await fetch(url);
				return r.ok ? r.text() : null;
			},
		});

		assert.equal(
			transformed.preflight.ok,
			true,
			`preflight issues: ${JSON.stringify(transformed.preflight.issues)}`,
		);
		assert.ok(transformed.inlinedStylesheets.length >= 1, 'should inline at least 1 stylesheet');
		assert.ok(
			transformed.artifact.emailHtml.includes(`https://${SENDER_DOMAIN}/i/${issueSlug}/media/hero.png`),
			`emailHtml must rewrite local PNG to absolute newsletter host URL; img tags=${JSON.stringify(transformed.artifact.emailHtml.match(/<img[^>]+>/gi))}`,
		);
		assert.ok(
			transformed.artifact.emailHtml.includes('{{subscriber.name}}'),
			'Goldmark auto-link restoration must preserve {{subscriber.name}}',
		);
		assert.ok(
			transformed.artifact.emailHtml.includes('{{mdf_open_pixel}}'),
			'emailHtml must contain open pixel placeholder',
		);
		assert.ok(
			!readFileSync(path.join(publicDir, 'index.html'), 'utf8').includes('{{mdf_open_pixel}}'),
			'hosted web index.html must strip email-only open pixel',
		);

		const previewHtml = renderPreviewEmail(transformed.artifact.emailHtml, {
			subscriberName: 'Alex',
			siteName: 'Garden E2E Weekly',
			viewInBrowserUrl: transformed.artifact.webUrl,
		});
		assert.ok(previewHtml.includes('Hi Alex, welcome to issue'));

		builtArtifact = transformed.artifact;
		console.log(
			`  built essay@${essayTheme.version} bytes=${builtArtifact.bytes} inlinedCss=${transformed.inlinedStylesheets.length} links=${builtArtifact.links.length}`,
		);
	});

	it('4. publishes newsletter assets to R2 via ObsidianPublishService (kind=newsletter)', async () => {
		const nlProj = await newsletterSvc.createNewsletterProject({
			title: `Garden NL ${env.runId}`,
			workspaceId: `ws_e2e_${env.runId}`,
			sourcePath: '__newsletter__',
		});
		assert.equal(nlProj.success, true, `createNewsletterProject: ${nlProj.error}`);
		newsletterProjectId = nlProj.data!.id;

		const pubRes = await publishSvc.publish({
			workspacePath: workspaceDir,
			projectName: '_mdf_newsletter_e2e',
			method: 'cloudflare',
			authToken: creator.mdfKey,
			guest: false,
			force: true,
			kind: 'newsletter',
			hostingMode: 'custom',
			apiBaseUrl: creator.apiBase,
			config: {
				type: 'cloudflare',
				apiBaseUrl: creator.apiBase,
				projectId: newsletterProjectId,
				authToken: creator.mdfKey,
				hostingMode: 'custom',
				releaseTheme: { id: essayTheme.slug, version: essayTheme.version, mode: 'themed' },
				newsletter: { host: SENDER_DOMAIN, slug: issueSlug, visibility: 'public' },
			},
		});
		assert.equal(pubRes.success, true, `publish: ${pubRes.error}`);
		releaseId = pubRes.data!.releaseId!;
		newsletterUrl = pubRes.data!.newsletterUrl || pubRes.data!.url || '';
		assert.ok(releaseId, 'publish must return releaseId');
		assert.equal(newsletterUrl, `https://${SENDER_DOMAIN}/i/${issueSlug}/`);
		console.log(`  published release=${releaseId} url=${newsletterUrl} files=${pubRes.data!.filesUploaded}`);
	});

	it('5. creates draft, sends [TEST], dispatches to 2 subscribers, verifies real SES delivery + open/click/unsubscribe stats', async () => {
		const createRes = await newsletterSvc.createCampaign(newsletterProjectId, {
			senderId,
			releaseId,
			subject: `Garden Weekly ${env.runId}`,
			previewText: 'Testing real image + link + personalization end-to-end.',
			emailHtml: builtArtifact.emailHtml,
			emailText: builtArtifact.emailText,
			webVisibility: 'public',
			webUrl: newsletterUrl,
			audienceFilter: { sourceProjectIds: [sourceProjectId] },
			trackOpens: true,
			trackClicks: true,
		});
		assert.equal(createRes.success, true, `createCampaign: ${createRes.error}`);
		campaignId = createRes.data!.campaign.id;

		// Send [TEST]
		const testRes = await newsletterSvc.sendTest(newsletterProjectId, campaignId, [TEST_RECIPIENT]);
		assert.equal(testRes.success, true, `sendTest: ${testRes.error}`);
		assert.equal(testRes.data?.results[0]?.outcome, 'sent');

		// Formal send to 2 simulator subscribers
		const sendRes = await newsletterSvc.send(newsletterProjectId, campaignId);
		assert.equal(sendRes.success, true, `send: ${sendRes.error}`);
		assert.equal(sendRes.data?.totalRecipients, 2);

		// Wait for real SES + EventBridge delivery
		const deliveredDetail = await waitFor(
			'SES delivery via EventBridge (deliveredCount === 2)',
			async () => {
				const d = await newsletterSvc.getCampaign(newsletterProjectId, campaignId);
				if (!d.success || !d.data) return null;
				if (d.data.campaign.deliveredCount >= 2) return d.data;
				return null;
			},
			180_000,
			4000,
		);
		assert.equal(deliveredDetail.campaign.deliveredCount, 2);
		console.log(`  delivered=2/2 campaign=${campaignId}`);

		// Look up message IDs & tracked link ID in D1 to fire real open (human + Apple MPP), click, unsubscribe
		const msgs = d1Select<{ id: string; to_email_norm: string; subscriber_id: string }>(
			creator.accountId,
			`SELECT id, to_email_norm, subscriber_id FROM email_messages WHERE campaign_id = ${sqlStr(campaignId)} AND template_id IS NULL ORDER BY to_email_norm`,
		);
		assert.equal(msgs.length, 2);
		const links = d1Select<{ id: string; url: string }>(
			creator.accountId,
			`SELECT id, url FROM email_campaign_links WHERE campaign_id = ${sqlStr(campaignId)}`,
		);
		const targetLink = links.find((l) => l.url.includes('mdfriday.com/docs/newsletter'));
		assert.ok(targetLink, `expected tracked link in ${JSON.stringify(links)}`);

		const msgA = msgs[0]!;
		const msgB = msgs[1]!;

		// Human open (msgA) — wait 2.2s so occurred_at - delivered_at >= 2s
		await new Promise((r) => setTimeout(r, 2200));
		const openTokA = signToken(trackingSecret, { k: 'o', m: msgA.id, c: campaignId });
		const openResA = await fetch(`${creator.apiBase}/_mdf/t/o/${openTokA}.gif`, {
			headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/120.0' },
		});
		assert.equal(openResA.status, 200);
		assert.equal(openResA.headers.get('content-type'), 'image/gif');

		// Machine open (msgB, Apple Mail Privacy Protection UA — bare Mozilla/5.0)
		const openTokB = signToken(trackingSecret, { k: 'o', m: msgB.id, c: campaignId });
		const openResB = await fetch(`${creator.apiBase}/_mdf/t/o/${openTokB}.gif`, {
			headers: { 'User-Agent': 'Mozilla/5.0' },
		});
		assert.equal(openResB.status, 200);

		// Click redirect (msgA -> targetLink)
		const clickTokA = signToken(trackingSecret, { k: 'c', m: msgA.id, c: campaignId, l: targetLink.id });
		const clickResA = await fetch(`${creator.apiBase}/_mdf/t/c/${clickTokA}`, {
			redirect: 'manual',
		});
		assert.equal(clickResA.status, 302);
		assert.equal(clickResA.headers.get('location'), targetLink.url);

		// One-click RFC 8058 unsubscribe (msgB)
		const unsubTokB = signToken(trackingSecret, {
			m: msgB.id,
			c: campaignId,
			p: sourceProjectId,
			u: creator.userId,
			s: msgB.subscriber_id,
			e: msgB.to_email_norm,
		});
		const unsubRes = await fetch(
			`${creator.apiBase}/v1/public/newsletter/unsubscribe?token=${encodeURIComponent(unsubTokB)}`,
			{
				method: 'POST',
				headers: { 'content-type': 'application/x-www-form-urlencoded' },
				body: 'List-Unsubscribe=One-Click',
			},
		);
		assert.equal(unsubRes.status, 200);

		// Poll ObsidianNewsletterService.getCampaign until all waitUntil engagement writes land
		const finalDetail = await waitFor(
			'engagement stats rollup in ObsidianNewsletterService.getCampaign',
			async () => {
				const d = await newsletterSvc.getCampaign(newsletterProjectId, campaignId);
				if (!d.success || !d.data) return null;
				const c = d.data.campaign;
				if (
					c.openCount >= 2 &&
					c.uniqueOpenCount >= 2 &&
					c.machineOpenCount >= 1 &&
					c.clickCount >= 1 &&
					c.unsubscribeCount >= 1
				) {
					return d.data;
				}
				return null;
			},
			30_000,
			2000,
		);

		const rates = computeCampaignRates(finalDetail);
		assert.equal(finalDetail.campaign.deliveredCount, 2);
		assert.ok(finalDetail.campaign.openCount >= 2);
		assert.ok(finalDetail.campaign.uniqueOpenCount >= 2);
		assert.ok(finalDetail.campaign.machineOpenCount >= 1);
		assert.ok(finalDetail.campaign.clickCount >= 1);
		assert.ok(finalDetail.campaign.uniqueClickCount >= 1);
		assert.equal(finalDetail.campaign.unsubscribeCount, 1);
		assert.ok(finalDetail.topLinks.some((l) => l.url === targetLink.url && l.clickCount >= 1));
		assert.equal(rates.deliveredPct, '100%');
		assert.equal(rates.uniqueOpenPct, '100%');
		assert.equal(rates.humanUniqueOpens, 1);

		// Audience estimate shrinks from 2 -> 1 after unsubscribe
		const postEst = await newsletterSvc.estimateAudience([sourceProjectId]);
		assert.equal(postEst.success, true);
		assert.equal(postEst.data?.recipients, 1);

		console.log(
			`  FULL LOOP GREEN: delivered=${finalDetail.campaign.deliveredCount} opens=${finalDetail.campaign.openCount} (human~${rates.humanUniqueOpens}, machine=${finalDetail.campaign.machineOpenCount}) clicks=${finalDetail.campaign.clickCount} unsub=${finalDetail.campaign.unsubscribeCount}`,
		);
	});
});

/**
 * Journey 3 — publish target decides `baseURL`.
 *
 * The plugin (not core) owns `baseURL`: local preview and publish need different values and
 * core cannot know the target. Right before a publish the plugin writes
 *   share hosting  → `/s/<siteId>/`  (host stays on canonicalHost)
 *   custom domain  → `/`
 * through the config service's single-field `set`. These tests pin the values and prove, with
 * real core, that a site built with each value serves working links under its own prefix —
 * including a later local preview of an already-published project.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { buildInitialProjectConfig } from '../src/services/initial-project-config.ts';
import {
	computeCanonicalHost,
	computeCustomBaseUrl,
	computeCustomPublicUrl,
	computeShareBaseUrl,
} from '../src/services/publish-base-url.ts';
import {
	createProject,
	createServices,
	createTestVault,
	installLocalLayouts,
	loadCore,
	previewAndCheckLinks,
	readConfigFromDisk,
	type Core,
	type TestVault,
} from './helpers/garden-journey.ts';

const PROJECT = 'notes';
const PUBLIC_BASE = 'https://share.mdfriday.com';

describe('publish base URL helpers (pure)', () => {
	it('share hosting uses a /s/<siteId>/ path prefix', () => {
		assert.equal(computeShareBaseUrl(PUBLIC_BASE, 'abc123'), '/s/abc123/');
	});

	it('custom domain stays root-relative whatever the hostname', () => {
		assert.equal(computeCustomBaseUrl(), '/');
		assert.equal(computeCustomBaseUrl('blog.example.com'), '/');
		assert.equal(computeCustomPublicUrl('blog.example.com'), 'https://blog.example.com/');
		assert.equal(computeCustomPublicUrl('https://blog.example.com/'), 'https://blog.example.com/');
	});

	it('canonical host is origin only; non-URLs give empty', () => {
		assert.equal(computeCanonicalHost(PUBLIC_BASE), PUBLIC_BASE);
		assert.equal(computeCanonicalHost('https://share.mdfriday.com/s/x/'), PUBLIC_BASE);
		assert.equal(computeCanonicalHost('share.mdfriday.com'), PUBLIC_BASE);
		assert.equal(computeCanonicalHost(''), '');
		assert.equal(computeCanonicalHost('/relative'), '');
		assert.equal(computeCanonicalHost('ftp://x.example'), '');
	});
});

describe('publish target → baseURL → working site', () => {
	let core: Core;
	let vault: TestVault;

	beforeEach(async () => {
		core = await loadCore();
		vault = createTestVault();
	});
	afterEach(() => vault.cleanup());

	async function newProject() {
		const services = createServices(core);
		const { projectDir } = await createProject(services, vault, PROJECT);
		await services.projectConfig.setAll(vault.workspace, PROJECT, {
			...buildInitialProjectConfig({
				projectName: PROJECT,
				publishMethod: 'cloudflare',
				defaultEntry: null,
				useInternalRenderer: true,
			}),
			languages: { en: { contentDir: 'content', weight: 1 } },
		});
		installLocalLayouts(projectDir);
		return { services, projectDir };
	}

	it('share: baseURL /s/<siteId>/ — links stay under the prefix and resolve', async () => {
		const { services, projectDir } = await newProject();
		const siteId = 'abc123';

		// What ensureShareBaseUrl persists before the build.
		const baseURL = computeShareBaseUrl(PUBLIC_BASE, siteId);
		assert.equal((await services.projectConfig.set(vault.workspace, PROJECT, 'baseURL', baseURL)).success, true);
		assert.equal(
			(await services.projectConfig.set(vault.workspace, PROJECT, 'canonicalHost', computeCanonicalHost(PUBLIC_BASE))).success,
			true,
		);

		const onDisk = readConfigFromDisk(projectDir);
		assert.equal(onDisk.baseURL, '/s/abc123/');
		assert.equal(onDisk.canonicalHost, PUBLIC_BASE);

		const report = await previewAndCheckLinks(services, vault, PROJECT, { canonicalOrigin: PUBLIC_BASE });
		assert.deepEqual(report.broken, []);
		// canonicalHost makes the canonical tag absolute on the public host, under the share prefix.
		assert.equal(report.canonical, `${PUBLIC_BASE}/s/abc123/index.html`);
		assert.ok(report.url.endsWith('/s/abc123/'), `preview URL should carry the prefix: ${report.url}`);
		assert.ok(report.links.length >= 3);
		for (const link of report.links) {
			assert.ok(link.startsWith('/s/abc123/'), `link escapes the share prefix: ${link}`);
		}
	});

	it('custom domain: baseURL / — links are root-relative and resolve', async () => {
		const { services, projectDir } = await newProject();
		// First a share publish, then the user switches the project to a custom domain.
		await services.projectConfig.set(vault.workspace, PROJECT, 'baseURL', computeShareBaseUrl(PUBLIC_BASE, 'abc123'));
		await services.projectConfig.set(vault.workspace, PROJECT, 'baseURL', computeCustomBaseUrl('blog.example.com'));

		assert.equal(readConfigFromDisk(projectDir).baseURL, '/');

		const report = await previewAndCheckLinks(services, vault, PROJECT);
		assert.deepEqual(report.broken, []);
		for (const link of report.links) {
			assert.ok(link.startsWith('/') && !link.startsWith('/s/'), `unexpected link ${link}`);
		}
	});

	it('already-published project previews fine after reopen (preview reuses the stored baseURL)', async () => {
		const { projectDir } = await newProject();
		const reopened = createServices(core);
		await reopened.projectConfig.set(vault.workspace, PROJECT, 'baseURL', computeShareBaseUrl(PUBLIC_BASE, 'abc123'));

		const report = await previewAndCheckLinks(reopened, vault, PROJECT);

		assert.deepEqual(report.broken, []);
		assert.equal(readConfigFromDisk(projectDir).baseURL, '/s/abc123/');
	});
});

describe('ensureShareBaseUrl wiring (source contract)', () => {
	const project = readFileSync(new URL('../src/services/project.ts', import.meta.url), 'utf8');

	it('persists baseURL (and canonicalHost) through the config service before publish', () => {
		assert.match(project, /this\.saveConfig\(projectName, 'baseURL', baseURL\)/);
		assert.match(project, /this\.saveConfig\(projectName, 'canonicalHost', canonicalHost\)/);
	});

	it('derives the share baseURL from computeShareBaseUrl', () => {
		assert.match(project, /computeShareBaseUrl\(publicBaseUrl, binding\.siteId\)/);
	});

	it('project.ts re-exports the pure helpers (HistorySection imports them from here)', () => {
		assert.match(project, /export \{[^}]*computeShareBaseUrl[^}]*\}/);
	});

	it('createProject writes the initial config with a full-replace setAll', () => {
		const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
		assert.match(main, /buildInitialProjectConfig\(/);
		assert.match(project, /\.setAll\(/);
	});

	it('PublishDomainsSummaryModal does not shadow Obsidian Modal.selection', () => {
		// Obsidian Modal.open() overwrites `this.selection` with the saved DOM text selection
		// before calling onOpen(). Shadowing it makes `selection.domainIds` crash onOpen().
		const modal = readFileSync(
			new URL('../src/settings/domains/publish-domains-summary-modal.ts', import.meta.url),
			'utf8',
		).replace(/\/\/[^\n]*/g, '');
		assert.doesNotMatch(modal, /\b(?:private|public|protected)\s+selection\b/);
		assert.doesNotMatch(modal, /\bthis\.selection\b/);
	});
});

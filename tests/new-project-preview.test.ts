/**
 * Journey 2 — create a project → local preview on a random port.
 *
 * Regression guard for "preview links point at http://localhost/… (port 80) →
 * ERR_CONNECTION_REFUSED". The build derives absolute URLs from the project's `baseURL`; when it
 * is missing core falls back to `http://localhost` (no port). The plugin owns `baseURL`, so the
 * config it writes for a new project must make the preview work on ANY port.
 *
 * Real core end to end: project create → initial config → build → HTTP preview server.
 */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
	INITIAL_BASE_URL,
	buildInitialProjectConfig,
} from '../src/services/initial-project-config.ts';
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

/** Config as the plugin prepares it for a folder project: initial config + folder languages. */
function pluginInitialConfig(): Record<string, unknown> {
	return {
		...buildInitialProjectConfig({
			projectName: PROJECT,
			publishMethod: 'cloudflare',
			defaultEntry: null,
			useInternalRenderer: true,
		}),
		languages: { en: { contentDir: 'content', weight: 1 } },
	};
}

describe('new project → local preview', () => {
	let core: Core;
	let vault: TestVault;

	beforeEach(async () => {
		core = await loadCore();
		vault = createTestVault();
	});
	afterEach(() => vault.cleanup());

	it('initial config carries a root-relative baseURL (never empty)', () => {
		const config = pluginInitialConfig();
		assert.equal(config.baseURL, '/');
		assert.equal(INITIAL_BASE_URL, '/');
		assert.deepEqual(config.publish, { method: 'cloudflare' });
		assert.equal(config.title, PROJECT);
	});

	it('writes baseURL to disk through setAll, and previews with working links', async () => {
		const services = createServices(core);
		const { projectDir } = await createProject(services, vault, PROJECT);
		const set = await services.projectConfig.setAll(vault.workspace, PROJECT, pluginInitialConfig());
		assert.equal(set.success, true, set.error);
		installLocalLayouts(projectDir);

		assert.equal(readConfigFromDisk(projectDir).baseURL, '/');

		const report = await previewAndCheckLinks(services, vault, PROJECT);

		assert.ok(report.port > 0 && report.port !== 80, `random port expected, got ${report.port}`);
		assert.equal(report.url, `http://localhost:${report.port}/`);
		assert.ok(report.links.length >= 3, `home should list its pages, got ${report.links}`);
		assert.deepEqual(report.broken, [], 'every link must resolve on the preview server');
		assert.doesNotMatch(report.html, /http:\/\/localhost\//, 'no port-less localhost URL');
		// Root-relative baseURL → permalinks are root-relative too, so they follow whatever origin
		// serves them (random preview port, share host, custom domain).
		assert.match(report.canonical, /^\//, `canonical should be root-relative, got ${report.canonical}`);
	});

	it('works on a different port every time without re-saving the config', async () => {
		const services = createServices(core);
		const { projectDir } = await createProject(services, vault, PROJECT);
		await services.projectConfig.setAll(vault.workspace, PROJECT, pluginInitialConfig());
		installLocalLayouts(projectDir);

		const first = await previewAndCheckLinks(services, vault, PROJECT);
		const second = await previewAndCheckLinks(services, vault, PROJECT);

		assert.deepEqual(first.broken, []);
		assert.deepEqual(second.broken, []);
		assert.notEqual(first.port, second.port, 'preview port is random; baseURL must not bake it in');
	});

	it('survives close & reopen (fresh services) and single-field updates', async () => {
		const first = createServices(core);
		const { projectDir } = await createProject(first, vault, PROJECT);
		await first.projectConfig.setAll(vault.workspace, PROJECT, pluginInitialConfig());
		installLocalLayouts(projectDir);

		// Reopen Obsidian: new service instances over the same workspace on disk.
		const reopened = createServices(core);
		// A settings tweak goes through single-field `set`; it must not drop baseURL.
		const tweak = await reopened.projectConfig.set(vault.workspace, PROJECT, 'title', 'Renamed');
		assert.equal(tweak.success, true, tweak.error);

		const onDisk = readConfigFromDisk(projectDir);
		assert.equal(onDisk.baseURL, '/');
		assert.equal(onDisk.title, 'Renamed');

		const report = await previewAndCheckLinks(reopened, vault, PROJECT);
		assert.deepEqual(report.broken, []);
	});

	it('without baseURL, core falls back to the root path (/) so links stay reachable', async () => {
		const services = createServices(core);
		const { projectDir } = await createProject(services, vault, PROJECT);
		const { baseURL: _dropped, ...withoutBaseUrl } = pluginInitialConfig();
		await services.projectConfig.setAll(vault.workspace, PROJECT, withoutBaseUrl);
		installLocalLayouts(projectDir);

		const report = await previewAndCheckLinks(services, vault, PROJECT);

		// Core now defaults a missing baseURL to "/" instead of "http://localhost" (port-less
		// origin), so a config without baseURL still previews. The plugin's job is unchanged:
		// it must still write an explicit target-specific baseURL (see tests above).
		assert.deepEqual(report.broken, []);
		assert.doesNotMatch(report.html, /http:\/\/localhost\//);
	});
});

/**
 * Journey 1 — fresh install → Settings ▸ Projects lists the account's projects.
 *
 * Regression guard for `Could not load projects: Invalid URL [/v1/projects]`.
 *
 * Root cause: DEFAULT_SETTINGS ships the Cloudflare URLs empty, and the remote-project client
 * took its `apiBaseUrl` at construction (and has no hot-swap). Built before the env was applied,
 * it kept "" for the whole session, so `"" + "/v1/projects"` became a relative URL that
 * Obsidian's `requestUrl` rejects. A restart "fixed" it only because data.json then held URLs.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
	DEFAULT_CLOUDFLARE_ENV,
	applyEnvEndpointsToSettings,
	endpointsForEnv,
	type CloudflareEndpointSettings,
} from '../src/cloudflare-env.ts';
import { isGardenSettingsProject } from '../src/settings/projects/project-list-filter.ts';
import { createStrictHttpClient, loadCore } from './helpers/garden-journey.ts';

const VAULT_WORKSPACE_ID = 'workspace-this-vault';

/** What `loadSettings()` yields on a first install: nothing saved, URLs empty. */
function freshInstallSettings(): CloudflareEndpointSettings {
	return {
		cloudflareApiBaseUrl: '',
		cloudflarePublicBaseUrl: '',
		cloudflareAccountBaseUrl: '',
	};
}

const PROJECTS_REPLY = {
	projects: [
		{ id: 'p_garden', kind: 'folder', title: 'Notes', workspaceId: VAULT_WORKSPACE_ID, status: 'active' },
		{ id: 'p_note', kind: 'note', title: 'A shared note', workspaceId: VAULT_WORKSPACE_ID, status: 'active' },
		{ id: 'p_other', kind: 'folder', title: 'Other vault', workspaceId: 'workspace-other', status: 'active' },
		{ id: 'p_gone', kind: 'folder', title: 'Deleted', workspaceId: VAULT_WORKSPACE_ID, status: 'deleted' },
	],
};

/** Build the same chain `initializeWorkspace` builds: control plane → session → remote projects. */
async function buildRemoteProjects(apiBaseUrl: string, key: string | null) {
	const core = await loadCore();
	const http = createStrictHttpClient({ 'GET /v1/projects': { body: PROJECTS_REPLY } });
	const controlPlane = new core.MdfridayControlPlaneClient(apiBaseUrl, http);
	const session = new core.CloudflareSession(controlPlane);
	if (key) session.setKey(key, 'guest');
	const remote = core.createObsidianRemoteProjectService(http, { apiBaseUrl, session });
	return { remote, http };
}

describe('fresh install: applyEnvEndpointsToSettings', () => {
	it('fills every endpoint from the compile-time env', () => {
		const settings = freshInstallSettings();
		const endpoints = applyEnvEndpointsToSettings(settings);
		const expected = endpointsForEnv(DEFAULT_CLOUDFLARE_ENV);

		assert.equal(settings.cloudflareApiBaseUrl, expected.apiBaseUrl);
		assert.equal(settings.cloudflarePublicBaseUrl, expected.publicBaseUrl);
		assert.equal(settings.cloudflareAccountBaseUrl, expected.accountBaseUrl);
		assert.equal(settings.cloudflareEnv, DEFAULT_CLOUDFLARE_ENV);
		assert.equal(settings.cloudflareResolvedEnv, DEFAULT_CLOUDFLARE_ENV);
		assert.deepEqual(endpoints, expected);
		assert.match(settings.cloudflareApiBaseUrl, /^https?:\/\//, 'API base must be absolute');
	});

	it('overrides stale saved URLs (upgrade / env switch) and is idempotent', () => {
		const settings = freshInstallSettings();
		settings.cloudflareApiBaseUrl = 'https://stale.example';
		applyEnvEndpointsToSettings(settings, 'staging');
		const once = { ...settings };
		applyEnvEndpointsToSettings(settings, 'staging');
		assert.deepEqual(settings, once);
		assert.equal(settings.cloudflareApiBaseUrl, endpointsForEnv('staging').apiBaseUrl);
	});
});

describe('fresh install → Settings ▸ Projects', () => {
	it('lists the account projects once endpoints are applied before the client is built', async () => {
		const settings = freshInstallSettings();
		const endpoints = applyEnvEndpointsToSettings(settings);
		const { remote, http } = await buildRemoteProjects(endpoints.apiBaseUrl, 'MDF_test_key');

		const res = await remote.list();

		assert.equal(res.success, true, res.error);
		assert.equal(http.requests.length, 1);
		assert.equal(http.requests[0].url, `${endpoints.apiBaseUrl}/v1/projects`);
		assert.deepEqual(
			res.data.map((p: { id: string }) => p.id),
			['p_garden', 'p_note', 'p_other', 'p_gone'],
		);
	});

	it('shows only this vault’s live Garden folders (same filter as the Projects tab)', async () => {
		const endpoints = applyEnvEndpointsToSettings(freshInstallSettings());
		const { remote } = await buildRemoteProjects(endpoints.apiBaseUrl, 'MDF_test_key');

		const res = await remote.list();
		const shown = res.data.filter((p: Parameters<typeof isGardenSettingsProject>[0]) =>
			isGardenSettingsProject(p, VAULT_WORKSPACE_ID),
		);

		assert.deepEqual(
			shown.map((p: { id: string }) => p.id),
			['p_garden'],
		);
	});

	it('detector: a client built from the empty default URL fails with "Invalid URL"', async () => {
		// This is the exact state the bug produced. If it ever starts passing, this suite no
		// longer proves anything about the fix.
		const { remote } = await buildRemoteProjects('', 'MDF_test_key');

		const res = await remote.list();

		assert.equal(res.success, false);
		assert.match(String(res.error), /Invalid URL/);
		assert.match(String(res.error), /\/v1\/projects/);
	});
});

describe('initializeWorkspace wiring (source contract)', () => {
	const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
	const start = main.indexOf('async initializeWorkspace(');
	assert.ok(start >= 0, 'initializeWorkspace not found — update this contract test');
	const next = main.indexOf('\n\tasync ', start + 10);
	const body = main.slice(start, next > 0 ? next : undefined);

	it('applies env endpoints before building any service that takes a base URL', () => {
		const apply = body.indexOf('applyEnvEndpointsToSettings(this.settings)');
		assert.ok(apply >= 0, 'initializeWorkspace must call applyEnvEndpointsToSettings(this.settings)');

		for (const ctor of [
			'createObsidianServeService(',
			'createObsidianPublishService(',
			'new MdfridayControlPlaneClient(',
			'createObsidianCustomDomainService(',
			'createObsidianRemoteProjectService(',
		]) {
			const at = body.indexOf(ctor);
			assert.ok(at >= 0, `${ctor} not found in initializeWorkspace`);
			assert.ok(apply < at, `${ctor} is built before endpoints are applied`);
		}
	});

	it('never feeds a service the raw (possibly empty) settings URL', () => {
		assert.doesNotMatch(
			body,
			/apiBaseUrl:\s*this\.settings\.cloudflareApiBaseUrl/,
			'use the endpoints returned by applyEnvEndpointsToSettings instead',
		);
	});

	it('applyCloudflareEnv uses the same helper as initializeWorkspace', () => {
		const at = main.indexOf('async applyCloudflareEnv(');
		assert.ok(at >= 0);
		const fn = main.slice(at, main.indexOf('\n\t}\n', at));
		assert.match(fn, /applyEnvEndpointsToSettings\(this\.settings/);
	});
});

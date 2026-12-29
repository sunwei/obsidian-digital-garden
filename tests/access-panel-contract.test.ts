/**
 * Access contract (no Obsidian runtime):
 * Studio manage pages own access keys and resources; access-service keeps remote registration.
 * Resource lists omit page counts. The old sidebar UI is gone.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function read(rel: string): string {
	return readFileSync(join(root, rel), 'utf8');
}

describe('Studio access contract', () => {
	it('old access panel and modals are removed', () => {
		assert.equal(existsSync(join(root, 'src/svelte/AccessSection.svelte')), false);
		assert.equal(existsSync(join(root, 'src/svelte/publish/PublishPanel.svelte')), false);
		assert.equal(existsSync(join(root, 'src/access/create-scope-modal.ts')), false);
		assert.equal(existsSync(join(root, 'src/access/access-keys-list-modal.ts')), false);
	});

	it('Studio agent page opens Manage access', () => {
		const page = read('src/studio/app/pages/AgentAppPage.svelte');
		assert.match(page, /ManageAccessPage/);
		const home = read('src/studio/app/StudioApp.svelte');
		assert.match(home, /AccessHomePage/);
	});

	it('access-service resolves remote id and can register + create scopes', () => {
		const svc = read('src/access/access-service.ts');
		assert.match(svc, /resolveRemoteProjectId/);
		assert.match(svc, /ensureProjectRegistered/);
		assert.match(svc, /createScope/);
		assert.match(svc, /dashboard\/access\//);
	});

	it('legacy local preview is removed', () => {
		assert.equal(existsSync(join(root, 'src/obsidian-local-preview')), false);
	});

	it('resource metadata omits page counts', () => {
		const uiRoot = join(root, 'node_modules/@mdfriday/ui');
		const access = readFileSync(join(uiRoot, 'dist/patterns/access-shared/types.js'), 'utf8');
		const store = readFileSync(join(uiRoot, 'dist/patterns/store-shared/types.js'), 'utf8');
		const resources = readFileSync(join(uiRoot, 'dist/patterns/manage-resources/manage-resources.svelte'), 'utf8');
		const accessMeta = access.slice(access.indexOf('export function accessResourceMeta'));
		const storeMeta = store.slice(store.indexOf('export function productResourceMeta'));
		assert.doesNotMatch(accessMeta.split('\n}')[0], /pageCount/);
		assert.doesNotMatch(storeMeta.split('\n}')[0], /pageCount/);
		assert.doesNotMatch(resources, /pagesLabel/);
	});

	it('scope slug normalization (page frontmatter convention)', () => {
		const normalize = (v: string) => v.trim().toLowerCase().replace(/[^a-z0-9-]/g, '-');
		assert.equal(normalize('Skill Pack'), 'skill-pack');
		assert.equal(normalize('book_new'), 'book-new');
	});
});

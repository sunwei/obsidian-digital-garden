/**
 * Store contract (no Obsidian runtime):
 * Studio owns store and payment management. Settings keeps only Profile and Workspace.
 * commerce-service keeps account connections and project offer/settings writes.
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

describe('Studio store contract', () => {
	it('old store panel and payment settings UI are removed', () => {
		assert.equal(existsSync(join(root, 'src/svelte/SalesSection.svelte')), false);
		assert.equal(existsSync(join(root, 'src/settings/payments')), false);
		assert.equal(existsSync(join(root, 'src/commerce/create-offer-modal.ts')), false);
		assert.equal(existsSync(join(root, 'src/commerce/contact-email-modal.ts')), false);
		assert.equal(existsSync(join(root, 'src/commerce/store-list-modal.ts')), false);
	});

	it('Studio opens store pages from the top navigation and from Manage', () => {
		const home = read('src/studio/app/StudioApp.svelte');
		assert.match(home, /StoreHomePage/);
		const page = read('src/studio/app/pages/AgentAppPage.svelte');
		assert.match(page, /ManageStorePage/);
		assert.equal(existsSync(join(root, 'src/studio/app/pages/CreateProductPage.svelte')), true);
	});

	it('Settings keeps Profile and Workspace', () => {
		const setting = read('src/setting.ts');
		assert.doesNotMatch(setting, /getPaymentsSettingDefinitions/);
		assert.match(setting, /profile/i);
		assert.match(setting, /workspace/i);
		assert.equal(existsSync(join(root, 'src/settings/profile/ProfileEditorHost.svelte')), true);
		assert.match(read('src/settings/profile/ProfileEditorHost.svelte'), /@mdfriday\/ui\/profile-editor/);
	});

	it('commerce-service exposes account connections + project offer/settings writes', () => {
		const svc = read('src/commerce/commerce-service.ts');
		assert.match(svc, /ensureProjectRegistered/);
		assert.match(svc, /putCommerceSettings/);
		assert.match(svc, /listPaymentConnections/);
		assert.match(svc, /disconnectPaymentConnection/);
		assert.match(svc, /connectCreem/);
		assert.match(svc, /POST.*\/v1\/commerce\/connections|\/v1\/commerce\/connections/);
		assert.match(svc, /createOffer/);
		assert.match(svc, /listOfferScopeChoices/);
		assert.match(svc, /verify:\s*true/);
	});

	it('Studio store copy is available in English and Chinese', () => {
		const en = read('src/i18n/locales/studio-en.ts');
		const zh = read('src/i18n/locales/studio-zh-cn.ts');
		assert.match(en, /manage_store/);
		assert.match(zh, /manage_store/);
	});
});

/**
 * Digital Garden: folder-only menu actions connected to the Studio agent page.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function read(rel: string): string {
	return readFileSync(join(root, rel), 'utf8');
}

describe('Garden folder-only Studio actions', () => {
	it('old publish panel and site view are removed', () => {
		assert.equal(existsSync(join(root, 'src/svelte')), false);
		assert.equal(existsSync(join(root, 'src/server.ts')), false);
		assert.equal(existsSync(join(root, 'src/site.ts')), false);
	});

	it('context menu registers folders only', () => {
		const main = read('src/main.ts');
		assert.match(main, /file instanceof TFolder/);
		assert.equal(/else if \(file instanceof TFile && file\.extension === 'md'\)\s*\{\s*this\.addPublishMenuItems/.test(main), false);
	});

	it('folder open and publish go to the Studio agent page', () => {
		const main = read('src/main.ts');
		assert.match(main, /await this\.openStudioAppFromFolder\(folder\);/);
		assert.match(main, /await this\.openStudioAppFromFolder\(folder, \{ publish: true \}\);/);
		assert.match(main, /ensureStudioAppForFolder\(folder\)/);
		const agent = read('src/studio/app/pages/AgentAppPage.svelte');
		assert.match(agent, /if \(autoPublish\) \{[\s\S]*await run\('publish'\);/);
	});

	it('newsletter and subscriber export commands are removed', () => {
		const main = read('src/main.ts');
		assert.doesNotMatch(main, /send-as-newsletter|newsletter-settings|export-subscribers/);
		assert.doesNotMatch(main, /NewsletterComposerModal|NewsletterSetupModal|openSubscriberExportPicker/);
	});

	it('publishing uses the themed release', () => {
		const project = read('src/services/project.ts');
		assert.match(project, /releaseMode: 'themed'/);
	});

	it('i18n drops publish_method / as-is mode strings; keeps garden_folder_only', () => {
		const en = read('src/i18n/locales/en.ts');
		const zh = read('src/i18n/locales/zh-cn.ts');
		assert.equal(en.includes('publish_method:'), false);
		assert.equal(zh.includes('publish_method:'), false);
		assert.equal(en.includes('mode_faithful:'), false);
		assert.equal(zh.includes('mode_faithful:'), false);
		assert.match(en, /garden_folder_only:/);
		assert.match(zh, /garden_folder_only:/);
	});
});

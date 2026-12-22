/**
 * Lock Guest plan marketing + first-paint fallbacks to current product:
 * 100 MB · unlimited sites · 7-day rolling expiry (no UTC midnight).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function read(rel: string): string {
	return readFileSync(join(root, rel), 'utf8');
}

describe('Guest plan copy and fallbacks', () => {
	it('old guest plan sheet copy is removed with the old UI', () => {
		const en = read('src/i18n/locales/en.ts');
		const zh = read('src/i18n/locales/zh-cn.ts');
		assert.equal(en.includes('plan_guest_note:'), false);
		assert.equal(zh.includes('plan_guest_note:'), false);
	});

	it('guest mint does not hardcode maxProjects to 1', () => {
		const src = read('src/services/project.ts');
		assert.equal(src.includes('mdfQuotaMaxProjects ?? 1'), false);
		assert.match(src, /mdfQuotaMaxProjects \?\? null/);
		assert.match(src, /mdfQuotaStorageBytes \?\?\s*100 \* 1024 \* 1024/);
	});
});

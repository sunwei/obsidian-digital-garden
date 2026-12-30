import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
	resolveDomainEntitlement,
	selectedDomainIds,
	shareHostingPlan,
	type DomainEntitlementDeps,
} from '../src/services/publish-base-url.ts';

function harness(over: Partial<DomainEntitlementDeps> = {}) {
	const calls: string[] = [];
	const deps: DomainEntitlementDeps = {
		selectedIds: ['dom_1'],
		refreshAccount: async () => void calls.push('refresh'),
		canUseCustomDomains: () => false,
		lookupHostnames: async () => ['blog.example.com'],
		confirm: async (hosts) => {
			calls.push(`confirm:${hosts.join(',')}`);
			return true;
		},
		selectShare: async () => void calls.push('selectShare'),
		...over,
	};
	return { calls, deps };
}

describe('custom domain fallback after a downgrade', () => {
	it('uses the share address for the build and the release', () => {
		assert.deepEqual(shareHostingPlan('https://share.example.com/', 'abc'), {
			mode: 'share',
			baseURL: '/s/abc/',
			canonicalHost: 'https://share.example.com',
			publicUrl: 'https://share.example.com/s/abc/',
			hosting: { mode: 'share' },
		});
	});

	it('reads stored selections', () => {
		assert.deepEqual(selectedDomainIds({ domainIds: ['a', 3, ''] }), ['a']);
		assert.deepEqual(selectedDomainIds(undefined), []);
	});

	it('asks first, then switches to share', async () => {
		const { calls, deps } = harness();
		assert.equal(await resolveDomainEntitlement(deps), 'share');
		assert.deepEqual(calls, ['refresh', 'confirm:blog.example.com', 'selectShare']);
	});

	it('keeps the selection when the user cancels', async () => {
		const { calls, deps } = harness({ confirm: async () => false });
		assert.equal(await resolveDomainEntitlement(deps), 'cancelled');
		assert.deepEqual(calls, ['refresh']);
	});

	it('decides on the refreshed plan', async () => {
		let allowed = true;
		const { deps } = harness({
			refreshAccount: async () => void (allowed = false),
			canUseCustomDomains: () => allowed,
		});
		assert.equal(await resolveDomainEntitlement(deps), 'share');
	});

	it('leaves entitled plans and share sites alone', async () => {
		const paid = harness({ canUseCustomDomains: () => true });
		assert.equal(await resolveDomainEntitlement(paid.deps), 'unchanged');
		const none = harness({ selectedIds: [] });
		assert.equal(await resolveDomainEntitlement(none.deps), 'unchanged');
		assert.deepEqual(none.calls, []);
	});

	it('still falls back when hostnames cannot be loaded', async () => {
		const { calls, deps } = harness({ lookupHostnames: async () => null });
		assert.equal(await resolveDomainEntitlement(deps), 'share');
		assert.ok(calls.includes('confirm:'));
	});

	it('does not change the selection outside a publish', async () => {
		const { calls, deps } = harness({ confirm: undefined });
		assert.equal(await resolveDomainEntitlement(deps), 'share');
		assert.deepEqual(calls, ['refresh']);
	});

	it('is wired into every publish path', () => {
		const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
		const project = read('../src/services/project.ts');
		assert.equal(project.match(/ensureShareBaseUrl\(projectName, \{ confirmDomainFallback: true \}\)/g)?.length, 2);
		assert.match(read('../src/main.ts'), /openStudioAppFromFolder\(folder, \{ publish: true \}\)/);
		assert.match(read('../src/studio/app/pages/AgentAppPage.svelte'), /await run\('publish'\)/);
		assert.match(read('../src/studio/app/adapters/project-run.ts'), /buildAndPublishCloudflare/);
		const keys = read('../src/services/domain-fallback.ts').match(/domain_fallback_[a-z_]+/g) ?? [];
		for (const locale of ['studio-en', 'studio-zh-cn']) {
			const text = read(`../src/i18n/locales/${locale}.ts`);
			for (const key of keys) assert.match(text, new RegExp(`\\b${key}:`));
		}
	});
});

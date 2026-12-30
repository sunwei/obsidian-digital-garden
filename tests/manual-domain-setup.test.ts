import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
	checkManualCertificate,
	checkManualOwnership,
	startManualSetup,
	type ManualEmailDomain,
	type ManualSetupDeps,
	type ManualWebsiteSetup,
} from '../src/services/manual-domain-setup.ts';

const ok = <T>(data: T) => ({ success: true, data });
const t = (key: string) => key;

const ownership = [
	{ type: 'TXT', name: '_mdfriday-verify.blog.example.com', value: 'mdf_1', purpose: 'ownership' },
	{ type: 'CNAME', name: 'blog.example.com', value: 'edge.example.net', purpose: 'routing' },
];
const dcv = [
	{ type: 'TXT', name: '_acme-challenge.blog.example.com', value: 'acme', purpose: 'dcv' },
	{ type: 'CNAME', name: '_acme-challenge.blog.example.com', value: 'x.dcv.example.net', purpose: 'dcv' },
];

function site(over: Partial<ManualWebsiteSetup['domain']> = {}, ready = false, records = ownership): ManualWebsiteSetup {
	return {
		domainId: 'dom_1',
		ready,
		records: ready ? [] : records,
		domain: { ownershipVerified: false, certStatus: 'pending', status: 'pending', ...over },
	};
}

describe('manual website domain setup', () => {
	it('walks from registration to ready, holding each step until its check passes', async () => {
		let next: { success: boolean; data?: ManualWebsiteSetup; code?: string; error?: string } = {
			success: false,
			code: 'verify_failed',
			error: 'TXT ownership record not found or mismatch',
		};
		const deps: ManualSetupDeps = {
			t,
			website: { addManual: async () => ok(site()), checkManual: async () => next },
		};
		const started = await startManualSetup(deps, 'website', 'blog.example.com');
		assert.equal(started.skipToReady, false);
		assert.deepEqual(started.ownership.map((r) => r.value), ['mdf_1', 'edge.example.net']);

		assert.equal((await checkManualOwnership(deps, started.state)).error, 'add_domain_ownership_pending');

		next = ok(site({ ownershipVerified: true, certStatus: 'provisioning' }, false, [...ownership, ...dcv]));
		const verified = await checkManualOwnership(deps, started.state);
		assert.equal(verified.error, '');
		assert.equal(verified.ready, false);
		assert.deepEqual(verified.ssl.map((r) => [r.type, r.value]), [['CNAME', 'x.dcv.example.net']]);

		const pending = await checkManualCertificate(deps, started.state);
		assert.equal(pending.error, 'add_domain_cert_pending');
		assert.equal(pending.ssl.length, 1);

		next = ok(site({ ownershipVerified: true, certStatus: 'failed' }));
		assert.equal((await checkManualCertificate(deps, started.state)).error, 'add_domain_cert_retry');

		next = { success: false, error: 'network down' };
		await assert.rejects(checkManualCertificate(deps, started.state), /network down/);

		next = ok(site({ ownershipVerified: true, certStatus: 'active', status: 'unbound' }, true));
		const ready = await checkManualCertificate(deps, started.state);
		assert.equal(ready.ready, true);
		assert.equal(ready.error, '');
		assert.equal(started.state.ready, true);
	});

	it('surfaces registration errors', async () => {
		const deps: ManualSetupDeps = {
			t,
			website: {
				addManual: async () => ({ success: false, error: 'Custom domain limit reached' }),
				checkManual: async () => ok(site()),
			},
		};
		await assert.rejects(startManualSetup(deps, 'website', 'a.example.com'), /limit reached/);
	});
});

describe('manual email domain setup', () => {
	it('is ready only when the backend reports verified, and refreshes records', async () => {
		const dkim = { type: 'CNAME', name: 'a._domainkey.news.example.com', value: 'a.dkim.example.net', purpose: 'dkim' };
		const cert = { type: 'TXT', name: '_acme-challenge.news.example.com', value: 'acme', purpose: 'cert' };
		let current: ManualEmailDomain & { verifiedAt: number | null } = {
			id: 'edom_1',
			verificationStatus: 'pending',
			verifiedAt: 123,
			dnsRecords: [dkim],
		};
		const deps: ManualSetupDeps = {
			t,
			email: { registerDomain: async () => ok(current), verifyDomain: async () => ok(current) },
		};
		const started = await startManualSetup(deps, 'email', 'news.example.com');
		assert.equal(started.ownership[0]?.purpose, 'mail');

		current = { ...current, dnsRecords: [dkim, cert] };
		const pending = await checkManualOwnership(deps, started.state);
		assert.equal(pending.ready, false);
		assert.equal(pending.error, 'add_domain_email_pending');
		assert.equal(pending.records.length, 2);

		current = { ...current, verificationStatus: 'failed' };
		assert.equal((await checkManualOwnership(deps, started.state)).error, 'add_domain_email_failed');

		current = { ...current, verificationStatus: 'verified' };
		const ready = await checkManualOwnership(deps, started.state);
		assert.equal(ready.ready, true);
		assert.equal(ready.error, '');
	});
});

describe('manual setup strings', () => {
	it('exist in English and Chinese', () => {
		const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
		const keys = read('../src/services/manual-domain-setup.ts').match(/add_domain_[a-z_]+/g) ?? [];
		assert.ok(keys.length > 5);
		for (const locale of ['studio-en', 'studio-zh-cn']) {
			const text = read(`../src/i18n/locales/${locale}.ts`);
			for (const key of keys) assert.match(text, new RegExp(`\\b${key}:`));
		}
	});
});

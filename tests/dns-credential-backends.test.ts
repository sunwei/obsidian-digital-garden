import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createDnsCredentialBackends } from '../src/dns/dns-credential-backends.ts';
import {
	deleteObsidianSecret,
	readObsidianSecret,
	writeObsidianSecret,
	type ObsidianSecretStorage,
} from '../src/secrets/obsidian-secret-storage.ts';

function memoryStorage(): ObsidianSecretStorage & { values: Map<string, string> } {
	const values = new Map<string, string>();
	return {
		values,
		getSecret: (id) => values.get(id) ?? null,
		setSecret: (id, secret) => {
			values.set(id, secret);
		},
		deleteSecret: (id) => values.delete(id),
	};
}

describe('DNS credential backends', () => {
	it('stores secret values in Obsidian SecretStorage and keeps the index in settings', async () => {
		const storage = memoryStorage();
		let saved = 0;
		const host = {
			app: { secretStorage: storage },
			settings: { dnsCredentialIndex: [] as Array<{ id: string; provider: 'cloudflare'; label: string; createdAt: number }> },
			saveSettings: async () => {
				saved += 1;
			},
		};
		const backends = createDnsCredentialBackends(host);
		await backends.secretBackend.set('dns-cred-cred-1', '{"fields":{"apiToken":"tok"}}');
		assert.equal(await backends.secretBackend.get('dns-cred-cred-1'), '{"fields":{"apiToken":"tok"}}');
		assert.equal(storage.values.get('dns-cred-cred-1'), '{"fields":{"apiToken":"tok"}}');
		await backends.indexBackend.save([
			{ id: 'cred-1', provider: 'cloudflare', label: 'Cloudflare', createdAt: 1 },
		]);
		assert.equal(saved, 1);
		assert.equal(host.settings.dnsCredentialIndex[0]?.id, 'cred-1');
		await backends.secretBackend.delete('dns-cred-cred-1');
		assert.equal(await backends.secretBackend.get('dns-cred-cred-1'), null);
	});

	it('treats an empty secret as missing', () => {
		const storage = memoryStorage();
		writeObsidianSecret(storage, 'mdfriday-payment-api-key', 'creem_test_key');
		assert.equal(readObsidianSecret(storage, 'mdfriday-payment-api-key'), 'creem_test_key');
		deleteObsidianSecret(storage, 'mdfriday-payment-api-key');
		assert.equal(readObsidianSecret(storage, 'mdfriday-payment-api-key'), null);
	});
});

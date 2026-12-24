import {
	deleteObsidianSecret,
	readObsidianSecret,
	writeObsidianSecret,
	type ObsidianSecretStorage,
} from '../secrets/obsidian-secret-storage.ts';

// Structural copies of core's SecretBackend / IndexBackend (see obsidian-dns-transport.ts for why).
interface SecretBackend {
	get(key: string): Promise<string | null>;
	set(key: string, value: string): Promise<void>;
	delete(key: string): Promise<void>;
}

interface IndexBackend {
	load(): Promise<DnsCredentialIndexEntry[]>;
	save(index: DnsCredentialIndexEntry[]): Promise<void>;
}

/** Index entry: summary only, never any secret field. */
export interface DnsCredentialIndexEntry {
	id: string;
	provider: 'cloudflare' | 'aliyun' | 'dnspod' | 'godaddy';
	label: string;
	createdAt: number;
}

/** The slice of plugin state the DNS credential backends need. */
export interface DnsCredentialHost {
	app: { secretStorage: ObsidianSecretStorage };
	settings: {
		dnsCredentialIndex: DnsCredentialIndexEntry[];
	};
	saveSettings(): Promise<void>;
}

/**
 * Secret values live in Obsidian SecretStorage. The index (summaries only) stays in data.json.
 */
export function createDnsCredentialBackends(host: DnsCredentialHost): {
	secretBackend: SecretBackend;
	indexBackend: IndexBackend;
} {
	const secretBackend: SecretBackend = {
		get: async (key) => readObsidianSecret(host.app.secretStorage, key),
		set: async (key, value) => {
			writeObsidianSecret(host.app.secretStorage, key, value);
		},
		delete: async (key) => {
			deleteObsidianSecret(host.app.secretStorage, key);
		},
	};
	const indexBackend: IndexBackend = {
		load: async () => host.settings.dnsCredentialIndex.map((e) => ({ ...e })),
		save: async (index) => {
			host.settings.dnsCredentialIndex = index.map((e) => ({ ...e }));
			await host.saveSettings();
		},
	};
	return { secretBackend, indexBackend };
}

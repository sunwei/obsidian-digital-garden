#!/usr/bin/env node
/**
 * Open tests/smoke-vault in Obsidian.
 *
 *   npm run open:smoke-vault              # open as-is (whatever is in data.json)
 *   npm run open:smoke-vault:personal     # mint staging Personal + seed data.json, then open
 *   npm run open:smoke-vault:pro          # mint staging Pro + seed data.json, then open
 *   npm run open:smoke-vault:guest        # clear Key → Guest path, then open
 *
 * Personal / Pro mint needs sibling cloudflare/.staging.vars + wrangler (same as e2e).
 * data.json is gitignored under the plugin dir.
 *
 * If Obsidian already has this vault open, reload the plugin (or restart Obsidian)
 * so it re-reads data.json.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vault = path.join(root, 'tests', 'smoke-vault');
const pluginDir = path.join(vault, '.obsidian', 'plugins', 'mdfriday-garden');
const dataPath = path.join(pluginDir, 'data.json');

/** Stable staging smoke accounts. Re-open reuses the same D1 user. */
const SMOKE_ACCOUNTS = {
	personal: {
		runId: 'vault_personal',
		plan: 'personal',
		maxCustomDomains: 3,
		storageBytes: 5 * 1024 * 1024 * 1024,
	},
	pro: {
		runId: 'vault_pro',
		plan: 'pro',
		maxCustomDomains: 25,
		storageBytes: 10 * 1024 * 1024 * 1024,
	},
};

const args = new Set(process.argv.slice(2));
const wantPersonal =
	args.has('--personal') || process.env.SMOKE_ACCOUNT === 'personal';
const wantPro = args.has('--pro') || process.env.SMOKE_ACCOUNT === 'pro';
const wantGuest = args.has('--guest') || process.env.SMOKE_ACCOUNT === 'guest';
const wantOpen = !args.has('--no-open');

const selected = [wantPersonal, wantPro, wantGuest].filter(Boolean).length;
if (selected > 1) {
	console.error('Use only one of --personal / --pro / --guest');
	process.exit(2);
}

if (!existsSync(vault)) {
	console.error('Missing smoke vault at', vault);
	process.exit(1);
}

function readData() {
	if (!existsSync(dataPath)) return {};
	try {
		return JSON.parse(readFileSync(dataPath, 'utf8'));
	} catch {
		return {};
	}
}

function writeData(next) {
	mkdirSync(pluginDir, { recursive: true });
	writeFileSync(dataPath, JSON.stringify(next, null, 2) + '\n');
}

function seedStagingEndpoints(prev) {
	return {
		...prev,
		cloudflareEnv: 'staging',
		cloudflareResolvedEnv: 'staging',
		cloudflareApiBaseUrl: 'https://api.fsky.top',
		cloudflarePublicBaseUrl: 'https://share.fsky.top',
		cloudflareAccountBaseUrl: 'https://fsky.top/account',
	};
}

async function fetchAccountQuota(apiBase, mdfKey) {
	try {
		const res = await fetch(`${apiBase}/v1/account`, {
			headers: {
				Accept: 'application/json',
				Authorization: `Bearer ${mdfKey}`,
				'User-Agent': 'Mozilla/5.0',
				'X-MDFriday-Client': 'obsidian-garden/smoke-vault',
			},
		});
		if (!res.ok) return null;
		return await res.json();
	} catch {
		return null;
	}
}

async function seedPlan(planName) {
	const spec = SMOKE_ACCOUNTS[planName];
	const creatorMod = await import(
		pathToFileURL(path.join(root, 'tests/e2e/staging-creator.ts')).href
	);
	const pre = creatorMod.stagingCreatorPrereqs();
	if (!pre.ok) {
		console.error(`Cannot mint staging ${planName} account. Missing:`);
		for (const m of pre.missing) console.error(`  - ${m}`);
		process.exit(1);
	}

	const creator = await creatorMod.createStagingCreator('smoke', spec.runId, {
		plan: spec.plan,
		reuse: true,
	});
	const account = await fetchAccountQuota(creator.apiBase, creator.mdfKey);

	const prev = readData();
	const pathConfigs =
		prev.pathConfigs && typeof prev.pathConfigs === 'object' ? prev.pathConfigs : {};
	const quota = account?.quota && typeof account.quota === 'object' ? account.quota : {};
	writeData(
		seedStagingEndpoints({
			...prev,
			mdfKey: creator.mdfKey,
			mdfKeyKind: 'user',
			mdfKeyPlan: account?.plan || spec.plan,
			mdfKeyEnv: 'staging',
			mdfAccountEmail: account?.email || creator.email,
			mdfAccountSignedOut: false,
			mdfStorageBytes:
				typeof account?.storageBytes === 'number' ? account.storageBytes : 0,
			mdfQuotaStorageBytes:
				typeof quota.storageBytes === 'number' ? quota.storageBytes : spec.storageBytes,
			mdfContentExpiresAt:
				typeof account?.contentExpiresAt === 'number' ? account.contentExpiresAt : null,
			mdfProjectCount: typeof account?.projectCount === 'number' ? account.projectCount : 0,
			mdfQuotaMaxProjects:
				quota.maxProjects === null
					? null
					: typeof quota.maxProjects === 'number'
						? quota.maxProjects
						: null,
			mdfQuotaRetentionDays:
				quota.retentionDays === null
					? null
					: typeof quota.retentionDays === 'number'
						? quota.retentionDays
						: null,
			mdfQuotaMaxCustomDomains:
				typeof quota.maxCustomDomains === 'number'
					? quota.maxCustomDomains
					: spec.maxCustomDomains,
			mdfQuotaFeatures: Array.isArray(quota.features)
				? quota.features
				: [
						'commerce',
						'custom_domain',
						'ai',
						'rollback',
						'permanent_retention',
						'unlimited_projects',
					],
			pathConfigs: {
				...pathConfigs,
				Garden: {
					...(pathConfigs.Garden && typeof pathConfigs.Garden === 'object'
						? pathConfigs.Garden
						: {}),
					mode: 'themed',
					themeSlug:
						pathConfigs.Garden &&
						typeof pathConfigs.Garden === 'object' &&
						typeof pathConfigs.Garden.themeSlug === 'string'
							? pathConfigs.Garden.themeSlug
							: 'canopy',
					hasPasswordFlag: false,
					updatedAt: Date.now(),
				},
			},
		}),
	);

	const label = spec.plan === 'pro' ? 'Pro' : 'Personal';
	console.log(`✓ Seeded smoke-vault as staging ${label}`);
	console.log(`  email: ${creator.email}`);
	console.log(`  user:  ${creator.userId}`);
	console.log(`  plan:  ${account?.plan || creator.plan}`);
	console.log(
		`  domains: ${
			typeof quota.maxCustomDomains === 'number'
				? quota.maxCustomDomains
				: spec.maxCustomDomains
		}`,
	);
	console.log(`  api:   ${creator.apiBase}`);
	console.log('  (MDF_ key written to data.json — gitignored)');
}

function seedGuest() {
	const prev = readData();
	writeData(
		seedStagingEndpoints({
			...prev,
			mdfKey: null,
			mdfKeyKind: null,
			mdfKeyPlan: null,
			mdfKeyEnv: 'staging',
			mdfAccountEmail: null,
			mdfAccountSignedOut: false,
			mdfContentExpiresAt: null,
			mdfQuotaFeatures: [],
			mdfQuotaMaxCustomDomains: 0,
		}),
	);
	console.log('✓ Cleared smoke-vault Key → Guest (mint on first publish)');
}

function openVault() {
	const encoded = encodeURIComponent(vault);
	const uri = `obsidian://open?path=${encoded}`;
	console.log('Opening:', vault);
	console.log('URI:', uri);
	if (wantPersonal || wantPro || wantGuest) {
		console.log(
			'If Obsidian already has this vault open: reload MDFriday Digital Garden (or restart Obsidian) so data.json is re-read.',
		);
	}

	const child = spawn('open', [uri], { stdio: 'inherit' });
	child.on('exit', (code) => {
		if (code !== 0) {
			console.warn('URI open failed; trying open -a Obsidian …');
			spawn('open', ['-a', 'Obsidian', vault], { stdio: 'inherit' });
		}
	});
}

if (wantPersonal) {
	await seedPlan('personal');
} else if (wantPro) {
	await seedPlan('pro');
} else if (wantGuest) {
	seedGuest();
} else {
	const prev = readData();
	const kind = prev.mdfKeyKind || (prev.mdfKey ? 'unknown' : 'guest');
	const plan = prev.mdfKeyPlan || '—';
	const email = prev.mdfAccountEmail || '—';
	console.log(`Opening smoke-vault as-is (kind=${kind}, plan=${plan}, email=${email})`);
}

if (wantOpen) {
	openVault();
}

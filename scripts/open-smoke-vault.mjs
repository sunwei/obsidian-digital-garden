#!/usr/bin/env node
/**
 * Open tests/smoke-vault in Obsidian.
 *
 *   npm run open:smoke-vault              # open as-is (whatever is in data.json)
 *   npm run open:smoke-vault:personal     # mint staging Personal + seed data.json, then open
 *   npm run open:smoke-vault:guest        # clear Key → Guest path, then open
 *
 * Personal mint needs sibling cloudflare/.staging.vars + wrangler (same as e2e).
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

const args = new Set(process.argv.slice(2));
const wantPersonal =
	args.has('--personal') || process.env.SMOKE_ACCOUNT === 'personal';
const wantGuest = args.has('--guest') || process.env.SMOKE_ACCOUNT === 'guest';

if (wantPersonal && wantGuest) {
	console.error('Use only one of --personal / --guest');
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

async function seedPersonal() {
	const creatorMod = await import(
		pathToFileURL(path.join(root, 'tests/e2e/staging-creator.ts')).href
	);
	const pre = creatorMod.stagingCreatorPrereqs();
	if (!pre.ok) {
		console.error('Cannot mint staging Personal account. Missing:');
		for (const m of pre.missing) console.error(`  - ${m}`);
		process.exit(1);
	}

	// Stable id so re-open replaces the same D1 user instead of minting forever.
	const creator = await creatorMod.createStagingCreator('smoke', 'vault_personal', {
		plan: 'personal',
	});

	const prev = readData();
	const pathConfigs =
		prev.pathConfigs && typeof prev.pathConfigs === 'object' ? prev.pathConfigs : {};
	writeData(
		seedStagingEndpoints({
			...prev,
			mdfKey: creator.mdfKey,
			mdfKeyKind: 'user',
			mdfKeyPlan: 'personal',
			mdfKeyEnv: 'staging',
			mdfAccountEmail: creator.email,
			mdfQuotaFeatures: [
				'commerce',
				'custom_domain',
				'ai',
				'rollback',
				'permanent_retention',
				'unlimited_projects',
			],
			mdfQuotaMaxCustomDomains: 1,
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

	console.log('✓ Seeded smoke-vault as staging Personal');
	console.log(`  email: ${creator.email}`);
	console.log(`  user:  ${creator.userId}`);
	console.log(`  plan:  ${creator.plan}`);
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
	if (wantPersonal || wantGuest) {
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
	await seedPersonal();
} else if (wantGuest) {
	seedGuest();
} else {
	const prev = readData();
	const kind = prev.mdfKeyKind || (prev.mdfKey ? 'unknown' : 'guest');
	const plan = prev.mdfKeyPlan || '—';
	console.log(`Opening smoke-vault as-is (kind=${kind}, plan=${plan})`);
}

openVault();

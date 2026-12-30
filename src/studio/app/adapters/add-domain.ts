/**
 * Studio Add Domain adapter — website custom domains and newsletter sending domains.
 * DNS credentials stay on this device.
 */
import {
	automaticPhasesFor,
	type DomainAutoPhase,
	type DomainDnsRecord,
	type DomainPurpose
} from '@mdfriday/ui/domains-shared';
import type { AddDomainChoice } from '@mdfriday/ui/add-domain-flow';
import type {
	ObsidianDnsChangePlan,
	ObsidianDnsCredentialInput,
	ObsidianDnsProviderKind
} from '@mdfriday/core';
import type { DomainCredentialDraft, DomainDnsProvider } from '@mdfriday/ui/domains-shared';
import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';
import { getNewsletterService } from '../../../newsletter/newsletter-service';
import { confirmModal } from '../../../settings/domains/confirm-modal';
import {
	checkManualCertificate,
	checkManualOwnership,
	isEmailDomainReady,
	startManualSetup,
	type ManualCheckResult,
	type ManualSetupDeps,
	type ManualSetupState
} from '../../../services/manual-domain-setup';

type SetupState = ManualSetupState;

let lastSetup: SetupState | null = null;

export function lastStudioDomainSetup(): SetupState | null {
	return lastSetup;
}

function manualDeps(plugin: FridayPlugin): ManualSetupDeps {
	plugin.syncCloudflareSession();
	return {
		t: (key) => studioT(plugin, key),
		website: plugin.foundryCustomDomainService,
		email: getNewsletterService(plugin)
	};
}

function providerKind(choice: AddDomainChoice): ObsidianDnsProviderKind {
	if (choice.provider === 'tencent') return 'dnspod';
	if (choice.provider === 'aliyun') return 'aliyun';
	return 'cloudflare';
}

function credentialInput(choice: AddDomainChoice): ObsidianDnsCredentialInput | null {
	const values = choice.credential.values ?? {};
	const provider = providerKind(choice);
	if (provider === 'cloudflare') {
		const apiToken = (values.apiToken ?? '').trim();
		if (!apiToken) return null;
		return { provider, fields: { apiToken }, label: choice.credential.label || 'Cloudflare' };
	}
	if (provider === 'dnspod') {
		const secretId = (values.secretId ?? '').trim();
		const secretKey = (values.secretKey ?? '').trim();
		if (!secretId || !secretKey) return null;
		return { provider, fields: { secretId, secretKey }, label: choice.credential.label || 'Tencent' };
	}
	const accessKeyId = (values.accessKeyId ?? '').trim();
	const accessKeySecret = (values.accessKeySecret ?? '').trim();
	if (!accessKeyId || !accessKeySecret) return null;
	return { provider, fields: { accessKeyId, accessKeySecret }, label: choice.credential.label || 'Aliyun' };
}

function uiProvider(kind: ObsidianDnsProviderKind): DomainDnsProvider | null {
	if (kind === 'dnspod') return 'tencent';
	if (kind === 'aliyun') return 'aliyun';
	if (kind === 'cloudflare') return 'cloudflare';
	return null;
}

async function rememberDnsCredential(
	plugin: FridayPlugin,
	input: ObsidianDnsCredentialInput
): Promise<{ id: string }> {
	const service = plugin.foundryCustomDomainService;
	if (!service) throw new Error(studioT(plugin, 'add_domain_verify_failed'));
	const saved = await service.saveCredential(input);
	if (!saved.success || !saved.data) {
		throw new Error(saved.error || studioT(plugin, 'add_domain_verify_failed'));
	}
	const listed = await service.listCredentials();
	for (const item of listed.data ?? []) {
		if (item.provider === input.provider && item.id !== saved.data.id) {
			await service.removeCredential(item.id);
		}
	}
	return { id: saved.data.id };
}

/** Latest saved DNS credential for each provider, restored from local secret storage. */
export async function loadSavedDomainCredentials(
	plugin: FridayPlugin
): Promise<Partial<Record<DomainDnsProvider, DomainCredentialDraft>>> {
	const service = plugin.foundryCustomDomainService;
	if (!service) return {};
	const listed = await service.listCredentials();
	const latest = new Map<DomainDnsProvider, { id: string; createdAt: number; label: string }>();
	for (const item of listed.data ?? []) {
		const provider = uiProvider(item.provider);
		if (!provider) continue;
		const current = latest.get(provider);
		if (!current || item.createdAt >= current.createdAt) {
			latest.set(provider, { id: item.id, createdAt: item.createdAt, label: item.label });
		}
	}
	const saved: Partial<Record<DomainDnsProvider, DomainCredentialDraft>> = {};
	for (const [provider, item] of latest) {
		const loaded = await service.loadCredential(item.id);
		if (!loaded.success || !loaded.data) continue;
		saved[provider] = { label: loaded.data.label || item.label, values: { ...loaded.data.fields } };
	}
	return saved;
}

export function fakeOwnershipRecords(hostname: string): DomainDnsRecord[] {
	return lastSetup?.hostname === hostname.trim().toLowerCase() ? [] : [];
}

export function fakeSslRecords(_hostname: string): DomainDnsRecord[] {
	return [];
}

export async function fakeVerifyCredential(choice: AddDomainChoice): Promise<void> {
	await verifyDomainCredential(null, choice);
}

export async function verifyDomainCredential(plugin: FridayPlugin, choice: AddDomainChoice): Promise<void> {
	if (choice.method !== 'automatic') return;
	const input = credentialInput(choice);
	if (!input) throw new Error(studioT(plugin, 'add_domain_verify_failed'));
	const service = plugin.foundryCustomDomainService;
	if (!service) throw new Error(studioT(plugin, 'add_domain_verify_failed'));
	plugin.syncCloudflareSession();
	await rememberDnsCredential(plugin, input);
}

export async function registerStudioDomain(
	plugin: FridayPlugin,
	hostname: string,
	choice: AddDomainChoice
): Promise<{ ownership: DomainDnsRecord[]; ssl: DomainDnsRecord[]; skipToReady: boolean }> {
	const host = hostname.trim().toLowerCase();
	lastSetup = null;
	const { state, ...records } = await startManualSetup(manualDeps(plugin), choice.purpose, host);
	lastSetup = state;
	return records;
}

export async function fakeRegisterDomain(
	hostname: string,
	choice: AddDomainChoice
): Promise<{ ownership: DomainDnsRecord[]; ssl: DomainDnsRecord[] }> {
	void hostname;
	void choice;
	return { ownership: [], ssl: [] };
}

export async function verifyStudioOwnership(plugin: FridayPlugin): Promise<ManualCheckResult> {
	if (!lastSetup) throw new Error(studioT(plugin, 'add_domain_ownership_failed'));
	return checkManualOwnership(manualDeps(plugin), lastSetup);
}

export async function fakeVerifyOwnership(): Promise<void> {
	throw new Error('Domain service is not connected');
}

function sleep(ms: number): Promise<void> {
	return new Promise((resolve) => window.setTimeout(resolve, ms));
}

const emailDomainReady = isEmailDomainReady;

function dnsRecordKey(record: { type: string; name: string; value: string }): string {
	return `${record.type}|${record.name.trim().toLowerCase()}|${record.value.trim()}`;
}

function preferDelegatedDcv(
	records: Array<{ type: string; name: string; value: string; purpose?: string }>
): Array<{ type: string; name: string; value: string; purpose?: string }> {
	const delegated = new Set(
		records
			.filter((record) => record.type === 'CNAME' && (record.purpose === 'dcv' || record.purpose === 'cert'))
			.map((record) => record.name.trim().toLowerCase())
	);
	return records.filter((record) => {
		if (record.type !== 'TXT') return true;
		if (record.purpose !== 'cert' && record.purpose !== 'dcv' && record.purpose !== 'ssl') return true;
		return !delegated.has(record.name.trim().toLowerCase());
	});
}

function confirmDnsPlan(plugin: FridayPlugin, plan: ObsidianDnsChangePlan): Promise<boolean> {
	const t = (key: string, params?: Record<string, string | number>) => plugin.i18n.t(`ui.${key}`, params);
	const lines: string[] = [t('domains_conflict_intro')];
	for (const conflict of plan.conflicts) {
		lines.push(
			t('domains_conflict_replace', {
				name: conflict.record.name,
				existing: conflict.existing.map((row) => `${row.type} ${row.value}`).join(', '),
				type: conflict.record.type,
				value: conflict.record.value
			})
		);
	}
	for (const update of plan.updates) {
		lines.push(
			t('domains_conflict_update', {
				type: update.record.type,
				name: update.record.name,
				value: update.record.value
			})
		);
	}
	return confirmModal(plugin.app, {
		title: t('domains_conflict_title'),
		message: lines,
		confirmText: t('domains_conflict_overwrite'),
		cancelText: t('domains_cancel'),
		warning: true
	});
}

async function applyEmailDnsRecords(
	plugin: FridayPlugin,
	hostname: string,
	records: Array<{ type: string; name: string; value: string; purpose?: string }>,
	savedId: string
): Promise<void> {
	const service = plugin.foundryCustomDomainService;
	if (!service) throw new Error(studioT(plugin, 'add_domain_register_failed'));
	const writable = preferDelegatedDcv(records).filter(
		(record): record is { type: 'TXT' | 'CNAME'; name: string; value: string; purpose?: string } =>
			(record.type === 'TXT' || record.type === 'CNAME') && Boolean(record.name) && Boolean(record.value)
	);
	if (writable.length === 0) return;
	const res = await service.applyDnsRecords(hostname, writable, { savedId }, {
		confirm: (plan) => confirmDnsPlan(plugin, plan)
	});
	if (!res.success) throw new Error(res.error || studioT(plugin, 'add_domain_register_failed'));
}

export async function issueStudioCertificate(plugin: FridayPlugin): Promise<ManualCheckResult> {
	if (!lastSetup) throw new Error(studioT(plugin, 'add_domain_cert_failed'));
	return checkManualCertificate(manualDeps(plugin), lastSetup);
}

export async function fakeIssueCertificate(): Promise<void> {
	throw new Error('Domain service is not connected');
}

export type FakeAutoProgressHandlers = {
	onProgress: (state: {
		phases: DomainAutoPhase[];
		percentage: number;
		message: string;
	}) => void;
};

function phaseState(
	purpose: DomainPurpose,
	current: DomainAutoPhase['id'],
	failed = false
): DomainAutoPhase[] {
	const phases = automaticPhasesFor(purpose);
	const idx = phases.findIndex((p) => p.id === current);
	return phases.map((phase, index) => ({
		...phase,
		status:
			failed && index === idx
				? 'failed'
				: index < idx
					? 'complete'
					: index === idx
						? current === 'ready'
							? 'complete'
							: 'running'
						: 'pending'
	}));
}

export async function runStudioAutomaticSetup(
	plugin: FridayPlugin,
	purpose: DomainPurpose,
	hostname: string,
	choice: AddDomainChoice,
	handlers: FakeAutoProgressHandlers
): Promise<void> {
	const host = hostname.trim().toLowerCase();
	plugin.syncCloudflareSession();
	if (purpose === 'email') {
		const domainService = plugin.foundryCustomDomainService;
		if (!domainService) throw new Error(studioT(plugin, 'add_domain_register_failed'));
		const input = credentialInput(choice);
		if (!input) throw new Error(studioT(plugin, 'add_domain_verify_failed'));
		const saved = await rememberDnsCredential(plugin, input);

		handlers.onProgress({
			phases: phaseState('email', 'register'),
			percentage: 15,
			message: studioT(plugin, 'add_domain_progress_register', { hostname: host })
		});
		const svc = getNewsletterService(plugin);
		if (!svc) throw new Error(studioT(plugin, 'add_domain_register_failed'));
		const registered = await svc.registerDomain(host);
		if (!registered.success || !registered.data) {
			throw new Error(registered.error || studioT(plugin, 'add_domain_register_failed'));
		}
		lastSetup = {
			purpose: 'email',
			hostname: host,
			domainId: registered.data.id,
			ready: emailDomainReady(registered.data)
		};

		handlers.onProgress({
			phases: phaseState('email', 'records'),
			percentage: 35,
			message: studioT(plugin, 'add_domain_progress_records')
		});
		handlers.onProgress({
			phases: phaseState('email', 'apply'),
			percentage: 55,
			message: studioT(plugin, 'add_domain_progress_apply')
		});
		const applied = new Set((registered.data.dnsRecords ?? []).map(dnsRecordKey));
		await applyEmailDnsRecords(plugin, host, registered.data.dnsRecords ?? [], saved.id);

		handlers.onProgress({
			phases: phaseState('email', 'verify'),
			percentage: 75,
			message: studioT(plugin, 'add_domain_progress_verify')
		});
		await sleep(8000);
		let latest = registered.data;
		for (let attempt = 0; attempt < 20; attempt++) {
			const verified = await svc.verifyDomain(registered.data.id);
			if (!verified.success || !verified.data) {
				throw new Error(verified.error || studioT(plugin, 'add_domain_ownership_failed'));
			}
			latest = verified.data;
			const pending = preferDelegatedDcv(latest.dnsRecords ?? []).filter(
				(record) => !applied.has(dnsRecordKey(record))
			);
			if (pending.length > 0) {
				await applyEmailDnsRecords(plugin, host, pending, saved.id);
				for (const record of pending) applied.add(dnsRecordKey(record));
			}
			if (emailDomainReady(latest) && latest.ownershipVerified !== false) break;
			if (attempt < 19) await sleep(Math.min(15000, 2000 * 2 ** Math.min(attempt, 3)));
		}
		lastSetup.ready = emailDomainReady(latest);
		if (!lastSetup.ready) {
			throw new Error(
				latest.ownershipVerified
					? studioT(plugin, 'add_domain_register_failed')
					: studioT(plugin, 'add_domain_ownership_failed')
			);
		}
		handlers.onProgress({
			phases: automaticPhasesFor('email').map((phase) => ({ ...phase, status: 'complete' as const })),
			percentage: 100,
			message: studioT(plugin, 'add_domain_progress_ready')
		});
		return;
	}
	const service = plugin.foundryCustomDomainService;
	if (!service) throw new Error(studioT(plugin, 'add_domain_register_failed'));
	const input = credentialInput(choice);
	if (!input) throw new Error(studioT(plugin, 'add_domain_verify_failed'));
	const saved = await rememberDnsCredential(plugin, input);
	const res = await service.addAutomatic(
		host,
		{ savedId: saved.id },
		{
			onProgress: (progress) => {
				handlers.onProgress({
					phases: phaseState(purpose, progress.phase),
					percentage: progress.percentage,
					message: progress.message || studioT(plugin, `add_domain_progress_${progress.phase}`)
				});
			},
			confirm: (plan) => confirmDnsPlan(plugin, plan)
		}
	);
	if (!res.success || !res.data) throw new Error(res.error || studioT(plugin, 'add_domain_register_failed'));
	lastSetup = {
		purpose: 'website',
		hostname: host,
		domainId: res.data.id,
		ready: res.data.usable
	};
	handlers.onProgress({
		phases: automaticPhasesFor(purpose).map((phase) => ({ ...phase, status: 'complete' as const })),
		percentage: 100,
		message: studioT(plugin, 'add_domain_progress_ready')
	});
}

export async function runFakeAutomaticSetup(
	plugin: FridayPlugin,
	purpose: DomainPurpose,
	hostname: string,
	handlers: FakeAutoProgressHandlers
): Promise<void> {
	await runStudioAutomaticSetup(
		plugin,
		purpose,
		hostname,
		{
			purpose,
			method: 'automatic',
			provider: 'cloudflare',
			credential: { label: '', values: {} },
			credentialVerified: true
		},
		handlers
	);
}

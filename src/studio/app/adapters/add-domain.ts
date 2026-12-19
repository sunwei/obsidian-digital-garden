/**
 * Fake Add Domain adapter for Studio UI development.
 * Swap these helpers for real custom-domain / newsletter APIs later.
 */
import {
	automaticPhasesFor,
	type DomainAutoPhase,
	type DomainDnsRecord,
	type DomainPurpose
} from '@mdfriday/ui/domains-shared';
import type { AddDomainChoice } from '@mdfriday/ui/add-domain-flow';
import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function fakeOwnershipRecords(hostname: string): DomainDnsRecord[] {
	const host = hostname.trim().toLowerCase() || 'example.com';
	return [
		{
			type: 'TXT',
			name: `_mdfriday-challenge.${host}`,
			value: `mdfriday-site-verification=fake-${host.replace(/\./g, '-')}`,
			purpose: 'ownership'
		},
		{
			type: 'CNAME',
			name: host,
			value: 'sites.mdfriday.com',
			purpose: 'ownership'
		}
	];
}

export function fakeSslRecords(hostname: string): DomainDnsRecord[] {
	const host = hostname.trim().toLowerCase() || 'example.com';
	return [
		{
			type: 'CNAME',
			name: `_acme-challenge.${host}`,
			value: `${host}.acme.mdfriday.com`,
			purpose: 'ssl'
		}
	];
}

export async function fakeVerifyCredential(_choice: AddDomainChoice): Promise<void> {
	await sleep(450);
}

export async function fakeRegisterDomain(
	hostname: string,
	_choice: AddDomainChoice
): Promise<{ ownership: DomainDnsRecord[]; ssl: DomainDnsRecord[] }> {
	await sleep(350);
	return {
		ownership: fakeOwnershipRecords(hostname),
		ssl: fakeSslRecords(hostname)
	};
}

export async function fakeVerifyOwnership(): Promise<void> {
	await sleep(500);
}

export async function fakeIssueCertificate(): Promise<void> {
	await sleep(650);
}

export type FakeAutoProgressHandlers = {
	onProgress: (state: {
		phases: DomainAutoPhase[];
		percentage: number;
		message: string;
	}) => void;
};

/** Drive automatic setup phases with fake timings for UI development. */
export async function runFakeAutomaticSetup(
	plugin: FridayPlugin,
	purpose: DomainPurpose,
	hostname: string,
	handlers: FakeAutoProgressHandlers
): Promise<void> {
	const phases = automaticPhasesFor(purpose);
	const messages: Record<string, string> = {
		register: studioT(plugin, 'add_domain_progress_register', { hostname }),
		records: studioT(plugin, 'add_domain_progress_records'),
		apply: studioT(plugin, 'add_domain_progress_apply'),
		verify: studioT(plugin, 'add_domain_progress_verify'),
		cert: studioT(plugin, 'add_domain_progress_cert'),
		ready: studioT(plugin, 'add_domain_progress_ready')
	};

	for (let i = 0; i < phases.length; i++) {
		const running = phases.map((phase, index) => ({
			...phase,
			status:
				index < i
					? ('complete' as const)
					: index === i
						? ('running' as const)
						: ('pending' as const)
		}));
		handlers.onProgress({
			phases: running,
			percentage: Math.round((i / phases.length) * 100),
			message: messages[phases[i].id] ?? studioT(plugin, 'add_domain_working_generic')
		});
		await sleep(phases[i].id === 'cert' ? 700 : 420);
	}

	handlers.onProgress({
		phases: phases.map((phase) => ({ ...phase, status: 'complete' as const })),
		percentage: 100,
		message: messages.ready
	});
}

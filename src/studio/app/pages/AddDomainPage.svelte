<script lang="ts">
	import {
		AddDomainFlow,
		type AddDomainChoice,
		type AddDomainResult,
		type AddDomainStage,
		type AddDomainStepOutcome
	} from '@mdfriday/ui/add-domain-flow';
	import {
		automaticPhasesFor,
		type DomainAutoPhase,
		type DomainDnsRecord,
		type DomainPurpose
	} from '@mdfriday/ui/domains-shared';
	import {
		issueStudioCertificate,
		registerStudioDomain,
		runStudioAutomaticSetup,
		loadSavedDomainCredentials,
		verifyDomainCredential,
		verifyStudioOwnership
	} from '../adapters/add-domain';
	import type { DomainCredentialDraft, DomainDnsProvider } from '@mdfriday/ui/domains-shared';

	import type FridayPlugin from '../../../main';
	import { studioT } from '../i18n';
	import { addDomainFlowCopy } from '../copy';

	interface Props {
		plugin?: FridayPlugin;
		i18nTick?: number;
		/** Lock purpose when reused (e.g. newsletter email-domain flow). */
		lockedPurpose?: DomainPurpose | null;
		backLabel?: string;
		onBack: () => void;
		onComplete?: (result: AddDomainResult) => void;
	}

	let { plugin, i18nTick = 0, lockedPurpose = null, backLabel, onBack, onComplete }: Props = $props();
	const t = $derived.by(() => {
		void i18nTick;
		return (key: string, params?: Record<string, string | number>) =>
			plugin ? studioT(plugin, key, params) : key;
	});
	const domainCopy = $derived({
		...addDomainFlowCopy(t),
		...(backLabel ? { back: backLabel } : {})
	});

	let stage = $state<AddDomainStage>('choose');
	let hostname = $state('');
	let choice = $state<AddDomainChoice | null>(null);
	let ownershipRecords = $state<DomainDnsRecord[]>([]);
	let sslRecords = $state<DomainDnsRecord[]>([]);
	let autoPhases = $state<DomainAutoPhase[]>([]);
	let autoPercentage = $state(0);
	let autoMessage = $state('');
	let verifyingCredential = $state(false);
	let busy = $state(false);
	let error = $state('');
	let savedCredentials = $state<Partial<Record<DomainDnsProvider, DomainCredentialDraft>>>({});

	$effect(() => {
		if (!plugin) return;
		let cancelled = false;
		void loadSavedDomainCredentials(plugin).then((next) => {
			if (!cancelled) savedCredentials = next;
		});
		return () => {
			cancelled = true;
		};
	});

	function onContinue(next: AddDomainChoice) {
		choice = next;
		error = '';
		autoPhases = [];
		autoPercentage = 0;
		autoMessage = '';
		ownershipRecords = [];
		sslRecords = [];
	}

	async function onVerifyCredential(next: AddDomainChoice) {
		if (!plugin) throw new Error(t('add_domain_verify_failed'));
		verifyingCredential = true;
		error = '';
		try {
			await verifyDomainCredential(plugin, next);
			choice = { ...next, credentialVerified: true };
		} catch (err) {
			error = err instanceof Error ? err.message : t('add_domain_verify_failed');
			throw err;
		} finally {
			verifyingCredential = false;
		}
	}

	async function onRegisterDomain(host: string, next: AddDomainChoice): Promise<AddDomainStepOutcome> {
		if (!plugin) {
			error = t('add_domain_register_failed');
			return false;
		}
		busy = true;
		error = '';
		choice = next;
		hostname = host;
		try {
			if (next.method === 'automatic') {
				autoPhases = automaticPhasesFor(next.purpose);
				await runStudioAutomaticSetup(plugin, next.purpose, host, next, {
					onProgress: (state) => {
						autoPhases = state.phases;
						autoPercentage = state.percentage;
						autoMessage = state.message;
					}
				});
				return;
			}
			const records = await registerStudioDomain(plugin, host, next);
			ownershipRecords = records.ownership;
			sslRecords = records.ssl;
			return records.skipToReady ? 'ready' : true;
		} catch (err) {
			error = err instanceof Error ? err.message : t('add_domain_register_failed');
			return false;
		} finally {
			busy = false;
		}
	}

	async function onVerifyOwnership(): Promise<AddDomainStepOutcome> {
		if (!plugin) return false;
		busy = true;
		error = '';
		try {
			const result = await verifyStudioOwnership(plugin);
			if (result.records.length > 0) ownershipRecords = result.records;
			if (result.error) {
				error = result.error;
				return false;
			}
			if (result.ready) return 'ready';
			sslRecords = result.ssl;
			return true;
		} catch (err) {
			error = err instanceof Error ? err.message : t('add_domain_ownership_failed');
			return false;
		} finally {
			busy = false;
		}
	}

	async function onIssueCertificate(): Promise<AddDomainStepOutcome> {
		if (!plugin) return false;
		busy = true;
		error = '';
		try {
			const result = await issueStudioCertificate(plugin);
			if (result.ready) return 'ready';
			if (result.ssl.length > 0) sslRecords = result.ssl;
			error = result.error || t('add_domain_cert_failed');
			return false;
		} catch (err) {
			error = err instanceof Error ? err.message : t('add_domain_cert_failed');
			return false;
		} finally {
			busy = false;
		}
	}

	function onDone(result: AddDomainResult) {
		onComplete?.(result);
	}
</script>

<AddDomainFlow
	copy={domainCopy}
	{lockedPurpose}
	bind:stage
	bind:hostname
	{ownershipRecords}
	{sslRecords}
	{autoPhases}
	{autoPercentage}
	{autoMessage}
	{verifyingCredential}
	{busy}
	{error}
	{savedCredentials}
	{onBack}
	{onVerifyCredential}
	{onContinue}
	{onRegisterDomain}
	{onVerifyOwnership}
	{onIssueCertificate}
	{onDone}
/>

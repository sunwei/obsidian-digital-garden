<script lang="ts">
	import {
		AddDomainFlow,
		type AddDomainChoice,
		type AddDomainResult,
		type AddDomainStage
	} from '@mdfriday/ui/add-domain-flow';
	import {
		automaticPhasesFor,
		type DomainAutoPhase,
		type DomainDnsRecord,
		type DomainPurpose
	} from '@mdfriday/ui/domains-shared';
	import {
		fakeIssueCertificate,
		fakeRegisterDomain,
		fakeVerifyCredential,
		fakeVerifyOwnership,
		runFakeAutomaticSetup
	} from '../adapters/add-domain';

	interface Props {
		/** Lock purpose when reused (e.g. newsletter email-domain flow). */
		lockedPurpose?: DomainPurpose | null;
		onBack: () => void;
		onComplete?: (result: AddDomainResult) => void;
	}

	let { lockedPurpose = null, onBack, onComplete }: Props = $props();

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
		verifyingCredential = true;
		error = '';
		try {
			await fakeVerifyCredential(next);
			choice = { ...next, credentialVerified: true };
		} catch (err) {
			error = err instanceof Error ? err.message : 'Credential verification failed.';
			throw err;
		} finally {
			verifyingCredential = false;
		}
	}

	async function onRegisterDomain(host: string, next: AddDomainChoice) {
		busy = true;
		error = '';
		choice = next;
		hostname = host;
		try {
			if (next.method === 'automatic') {
				autoPhases = automaticPhasesFor(next.purpose);
				await runFakeAutomaticSetup(next.purpose, host, {
					onProgress: (state) => {
						autoPhases = state.phases;
						autoPercentage = state.percentage;
						autoMessage = state.message;
					}
				});
				return;
			}
			const records = await fakeRegisterDomain(host, next);
			ownershipRecords = records.ownership;
			sslRecords = records.ssl;
		} catch (err) {
			error = err instanceof Error ? err.message : 'Could not register domain.';
		} finally {
			busy = false;
		}
	}

	async function onVerifyOwnership() {
		busy = true;
		error = '';
		try {
			await fakeVerifyOwnership();
		} catch (err) {
			error = err instanceof Error ? err.message : 'Ownership verification failed.';
		} finally {
			busy = false;
		}
	}

	async function onIssueCertificate() {
		busy = true;
		error = '';
		try {
			await fakeIssueCertificate();
		} catch (err) {
			error = err instanceof Error ? err.message : 'Certificate issuance failed.';
		} finally {
			busy = false;
		}
	}

	function onDone(result: AddDomainResult) {
		onComplete?.(result);
	}
</script>

<AddDomainFlow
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
	{onBack}
	{onVerifyCredential}
	{onContinue}
	{onRegisterDomain}
	{onVerifyOwnership}
	{onIssueCertificate}
	{onDone}
/>

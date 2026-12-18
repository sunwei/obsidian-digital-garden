<script lang="ts">
	import { Notice } from 'obsidian';
	import {
		CampaignComposer,
		type CampaignComposerMode
	} from '@mdfriday/ui/campaign-composer';
	import { AddSendingAddressDialog } from '@mdfriday/ui/add-sending-address-dialog';
	import type { AddDomainChoice, AddDomainStage } from '@mdfriday/ui/add-domain-flow';
	import type {
		CampaignComposerOptions,
		CampaignDeliveryStats,
		CampaignDraft,
		CampaignJobDetail,
		CampaignSendPhase,
		CampaignSenderOption
	} from '@mdfriday/ui/campaigns-shared';
	import type { DomainAutoPhase, DomainDnsRecord } from '@mdfriday/ui/domains-shared';
	import {
		addStudioSender,
		fakeCampaignTestSend,
		getCampaignJob,
		loadCampaignComposerOptions,
		registerSenderDomain,
		runFakeEmailPreviewBuild,
		runSenderAutomaticSetup,
		startCampaignSendJob,
		subscribeCampaignJob,
		verifySenderCredential,
		verifySenderOwnership
	} from '../adapters/campaigns';

	interface Props {
		onBack: () => void;
		onComplete?: () => void;
		/** Resume watching an in-flight job after returning from the list. */
		resumeJobId?: string | null;
	}

	let { onBack, onComplete, resumeJobId = null }: Props = $props();

	let options = $state<CampaignComposerOptions>({
		forms: [],
		themes: [],
		files: [],
		senders: []
	});
	let loading = $state(true);
	let draft = $state<CampaignDraft>({
		name: '',
		subject: '',
		formId: '',
		fileId: '',
		themeId: '',
		senderId: '',
		replyTo: '',
		testEmail: ''
	});
	let mode = $state<CampaignComposerMode>('edit');
	let activeJobId = $state<string | null>(null);
	let sendPhases = $state<CampaignSendPhase[]>([]);
	let sendPercentage = $state(0);
	let sendMessage = $state('');
	let sendDelivery = $state<CampaignDeliveryStats | null>(null);
	let busy = $state(false);
	let testing = $state(false);
	let error = $state('');

	let previewSrc = $state('');
	let previewBuilding = $state(false);
	let previewPercentage = $state(0);
	let previewMessage = $state('');
	let previewError = $state('');
	let previewToken = 0;

	let senderOpen = $state(false);
	let domainStage = $state<AddDomainStage>('choose');
	let domainHostname = $state('');
	let ownershipRecords = $state<DomainDnsRecord[]>([]);
	let autoPhases = $state<DomainAutoPhase[]>([]);
	let autoPercentage = $state(0);
	let autoMessage = $state('');
	let verifyingCredential = $state(false);
	let domainBusy = $state(false);
	let domainError = $state('');

	function applyJob(job: CampaignJobDetail) {
		activeJobId = job.id;
		sendPhases = job.phases;
		sendPercentage = job.percentage;
		sendMessage = job.message;
		sendDelivery = job.delivery;
		mode = job.status === 'sending' ? 'sending' : 'done';
		if (job.status === 'delivered' || job.status === 'failed') {
			busy = false;
		}
	}

	$effect(() => {
		let cancelled = false;
		loading = true;
		void loadCampaignComposerOptions()
			.then((next) => {
				if (cancelled) return;
				options = next;
				if (!draft.senderId && next.senders[0]) {
					draft = {
						...draft,
						senderId: next.senders[0].id,
						replyTo: next.senders[0].replyTo || draft.replyTo
					};
				}
				if (!draft.themeId && next.themes[0]) {
					draft = { ...draft, themeId: next.themes[0].id };
				}
			})
			.catch((err) => {
				console.log('[studio]', 'campaign-composer-load-failed', err);
			})
			.finally(() => {
				if (!cancelled) loading = false;
			});
		return () => {
			cancelled = true;
		};
	});

	$effect(() => {
		const id = resumeJobId;
		if (!id) return;
		const existing = getCampaignJob(id);
		if (existing) applyJob(existing);
		return subscribeCampaignJob(id, (job) => {
			applyJob(job);
		});
	});

	/** Rebuild local preview when note or theme changes (Agent preview pipeline). */
	$effect(() => {
		const fileId = draft.fileId;
		const themeId = draft.themeId;
		const subject = draft.subject;
		const senderId = draft.senderId;
		const files = options.files;
		const themes = options.themes;
		const senders = options.senders;
		if (files.length === 0 || !fileId || !themeId) {
			previewSrc = '';
			previewBuilding = false;
			previewError = '';
			return;
		}

		const snapshot: CampaignDraft = {
			name: draft.name,
			subject,
			formId: draft.formId,
			fileId,
			themeId,
			senderId,
			replyTo: draft.replyTo,
			testEmail: draft.testEmail
		};
		const optsSnap: CampaignComposerOptions = { forms: options.forms, themes, files, senders };

		const token = ++previewToken;
		previewBuilding = true;
		previewError = '';
		previewPercentage = 4;
		previewMessage = '';
		previewSrc = '';

		let cancelled = false;
		void runFakeEmailPreviewBuild(snapshot, optsSnap, (pct, message) => {
			if (cancelled || token !== previewToken) return;
			previewPercentage = pct;
			previewMessage = message;
		})
			.then((result) => {
				if (cancelled || token !== previewToken) return;
				previewSrc = result.url;
				previewBuilding = false;
			})
			.catch((err) => {
				if (cancelled || token !== previewToken) return;
				previewBuilding = false;
				previewError = err instanceof Error ? err.message : 'Preview build failed.';
			});

		return () => {
			cancelled = true;
		};
	});

	async function onTestSend() {
		testing = true;
		error = '';
		try {
			await fakeCampaignTestSend(draft);
			new Notice(`Test email sent to ${draft.testEmail}`);
		} catch (err) {
			error = err instanceof Error ? err.message : 'Test send failed.';
		} finally {
			testing = false;
		}
	}

	function onSend() {
		error = '';
		busy = true;
		const job = startCampaignSendJob(draft, options);
		applyJob(job);
		subscribeCampaignJob(job.id, (next) => {
			applyJob(next);
			if (next.status !== 'sending') busy = false;
		});
	}

	function onRunInBackground() {
		new Notice('Campaign continues in the background. Open it from the list to watch progress.');
		onBack();
	}

	async function onVerifyCredential(choice: AddDomainChoice) {
		verifyingCredential = true;
		domainError = '';
		try {
			await verifySenderCredential(choice);
		} catch (err) {
			domainError = err instanceof Error ? err.message : 'Credential verification failed.';
			throw err;
		} finally {
			verifyingCredential = false;
		}
	}

	async function onRegisterDomain(hostname: string, choice: AddDomainChoice) {
		domainBusy = true;
		domainError = '';
		domainHostname = hostname;
		try {
			if (choice.method === 'automatic') {
				await runSenderAutomaticSetup(hostname, {
					onProgress: (state) => {
						autoPhases = state.phases;
						autoPercentage = state.percentage;
						autoMessage = state.message;
					}
				});
				return;
			}
			const records = await registerSenderDomain(hostname, choice);
			ownershipRecords = records.ownership;
		} catch (err) {
			domainError = err instanceof Error ? err.message : 'Could not register domain.';
		} finally {
			domainBusy = false;
		}
	}

	async function onVerifyOwnership() {
		domainBusy = true;
		domainError = '';
		try {
			await verifySenderOwnership();
		} catch (err) {
			domainError = err instanceof Error ? err.message : 'Ownership verification failed.';
		} finally {
			domainBusy = false;
		}
	}

	function onSenderComplete(sender: CampaignSenderOption) {
		addStudioSender(sender);
		options = { ...options, senders: [sender, ...options.senders] };
		draft = {
			...draft,
			senderId: sender.id,
			replyTo: sender.replyTo || draft.replyTo
		};
		new Notice(`Sending address ready: ${sender.fromEmail}`);
	}
</script>

{#if loading}
	<p class="campaign-composer-loading">Loading composer…</p>
{:else}
	<CampaignComposer
		bind:draft
		bind:mode
		forms={options.forms}
		themes={options.themes}
		files={options.files}
		senders={options.senders}
		{previewSrc}
		{previewBuilding}
		{previewPercentage}
		{previewMessage}
		{previewError}
		{sendPhases}
		{sendPercentage}
		{sendMessage}
		{sendDelivery}
		{busy}
		{testing}
		{error}
		onBack={mode === 'sending' ? onRunInBackground : onBack}
		{onRunInBackground}
		{onTestSend}
		{onSend}
		onAddSender={() => {
			senderOpen = true;
			domainStage = 'choose';
			domainHostname = '';
			ownershipRecords = [];
			autoPhases = [];
			domainError = '';
		}}
		onDone={() => {
			onComplete?.();
			onBack();
		}}
	/>
{/if}

<AddSendingAddressDialog
	bind:open={senderOpen}
	bind:domainStage
	bind:hostname={domainHostname}
	{ownershipRecords}
	{autoPhases}
	{autoPercentage}
	{autoMessage}
	{verifyingCredential}
	busy={domainBusy}
	error={domainError}
	{onVerifyCredential}
	{onRegisterDomain}
	{onVerifyOwnership}
	onComplete={onSenderComplete}
/>

<style>
	.campaign-composer-loading {
		margin: 0;
		font-size: 0.9375rem;
		color: var(--muted-foreground, #64748b);
	}
</style>

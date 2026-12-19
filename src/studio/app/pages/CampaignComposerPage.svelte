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

	import type FridayPlugin from '../../../main';
	import { studioT } from '../i18n';
	import {
		addDomainFlowCopy,
		addSendingAddressDialogCopy,
		campaignSendProgressCopy,
		emailPreviewPanelCopy
	} from '../copy';

	interface Props {
		plugin: FridayPlugin;
		i18nTick?: number;
		onBack: () => void;
		onComplete?: () => void;
		/** Resume watching an in-flight job after returning from the list. */
		resumeJobId?: string | null;
	}

	let { plugin, i18nTick = 0, onBack, onComplete, resumeJobId = null }: Props = $props();
	const t = $derived.by(() => {
		void i18nTick;
		return (key: string, params?: Record<string, string | number>) => studioT(plugin, key, params);
	});
	const composerCopy = $derived({
		ariaLabel: t('campaigns_new_campaign'),
		back: t('campaigns_back'),
		titleNew: t('campaigns_new_campaign'),
		titleSending: t('campaigns_sending_title'),
		titleDone: t('campaigns_sent_title'),
		descriptionEdit: t('campaigns_edit_desc'),
		descriptionSending: t('campaigns_sending_desc'),
		descriptionDone: t('campaigns_done_desc'),
		campaignFallback: t('campaigns_fallback'),
		continueInBackground: t('campaigns_continue_bg'),
		backToCampaigns: t('campaigns_back_to'),
		detailsTitle: t('campaigns_step_details'),
		detailsDescription: t('campaigns_step_details_desc'),
		campaignName: t('campaigns_name'),
		campaignNamePlaceholder: t('campaigns_name_ph'),
		emailSubject: t('campaigns_email_subject'),
		emailSubjectPlaceholder: t('campaigns_subject_ph'),
		recipientsTitle: t('campaigns_step_recipients'),
		recipientsDescription: t('campaigns_step_recipients_desc'),
		audienceForm: t('campaigns_audience_form'),
		selectForm: t('campaigns_select_form'),
		recipientsFrom: t('campaigns_recipients_from'),
		contentTitle: t('campaigns_step_content'),
		contentDescription: t('campaigns_step_content_desc'),
		markdownNote: t('campaigns_note'),
		noNoteSelected: t('campaigns_no_note'),
		chooseNote: t('campaigns_choose_note'),
		theme: t('campaigns_theme'),
		selectTheme: t('campaigns_select_theme'),
		identityTitle: t('campaigns_step_identity'),
		identityDescription: t('campaigns_step_identity_desc'),
		fromAddress: t('campaigns_from_address'),
		selectSender: t('campaigns_select_sender'),
		addSendingAddress: t('campaigns_add_sender'),
		replyTo: t('campaigns_reply_to'),
		replyToPlaceholder: t('campaigns_reply_ph'),
		testSendTitle: t('campaigns_step_test'),
		testSendDescription: t('campaigns_step_test_desc'),
		testEmail: t('campaigns_test_email'),
		testEmailPlaceholder: t('campaigns_test_ph'),
		sending: t('campaigns_sending'),
		sendTest: t('campaigns_send_test'),
		starting: t('campaigns_starting'),
		sendTo: t('campaigns_send_to'),
		previewFromFallback: t('campaigns_preview_from'),
		previewToFallback: t('campaigns_preview_to'),
		previewSubjectFallback: t('campaigns_preview_subject'),
		previewWaiting: t('campaigns_preview_wait'),
		previewEmpty: t('campaigns_preview_need'),
		chooseNoteTitle: t('campaigns_choose_note_title'),
		chooseNoteDescription: t('campaigns_choose_note_desc'),
		searchNotes: t('campaigns_search_notes'),
		noNotes: t('campaigns_no_notes'),
		noNotesMatch: t('campaigns_no_notes_match')
	});
	const senderCopy = $derived(addSendingAddressDialogCopy(t));
	const domainCopy = $derived(addDomainFlowCopy(t));
	const previewCopy = $derived(emailPreviewPanelCopy(t));
	const progressCopy = $derived(campaignSendProgressCopy(t));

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
		const existing = getCampaignJob(plugin, id);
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
		void runFakeEmailPreviewBuild(plugin, snapshot, optsSnap, (pct, message) => {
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
				previewError = err instanceof Error ? err.message : t('campaigns_preview_failed');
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
			new Notice(t('campaigns_test_sent', { email: draft.testEmail }));
		} catch (err) {
			error = err instanceof Error ? err.message : t('campaigns_test_failed');
		} finally {
			testing = false;
		}
	}

	function onSend() {
		error = '';
		busy = true;
		const job = startCampaignSendJob(plugin, draft, options);
		applyJob(job);
		subscribeCampaignJob(job.id, (next) => {
			applyJob(next);
			if (next.status !== 'sending') busy = false;
		});
	}

	function onRunInBackground() {
		new Notice(t('campaigns_continued'));
		onBack();
	}

	async function onVerifyCredential(choice: AddDomainChoice) {
		verifyingCredential = true;
		domainError = '';
		try {
			await verifySenderCredential(choice);
		} catch (err) {
			domainError = err instanceof Error ? err.message : t('add_domain_verify_failed');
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
				await runSenderAutomaticSetup(plugin, hostname, {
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
			domainError = err instanceof Error ? err.message : t('add_domain_register_failed');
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
			domainError = err instanceof Error ? err.message : t('add_domain_ownership_failed');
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
		new Notice(t('campaigns_sender_ready', { email: sender.fromEmail }));
	}
</script>

{#if loading}
	<p class="campaign-composer-loading">{t('campaigns_loading_composer')}</p>
{:else}
	<CampaignComposer
		copy={composerCopy}
		{previewCopy}
		{progressCopy}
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
	copy={senderCopy}
	addDomainCopy={domainCopy}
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
		color: var(--mdf-muted-foreground);
	}
</style>

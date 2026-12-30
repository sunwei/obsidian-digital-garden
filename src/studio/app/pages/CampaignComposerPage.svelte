<script lang="ts">
	import { Notice } from 'obsidian';
	import { untrack } from 'svelte';
	import {
		CampaignComposer,
		type CampaignComposerMode
	} from '@mdfriday/ui/campaign-composer';
	import { AddSendingAddressDialog } from '@mdfriday/ui/add-sending-address-dialog';
	import type {
		AddDomainChoice,
		AddDomainResult,
		AddDomainStage
	} from '@mdfriday/ui/add-domain-flow';
	import type {
		CampaignComposerOptions,
		CampaignDeliveryStats,
		CampaignDraft,
		CampaignJobDetail,
		CampaignSendPhase
	} from '@mdfriday/ui/campaigns-shared';
	import type {
		DomainAutoPhase,
		DomainCredentialDraft,
		DomainDnsProvider,
		DomainDnsRecord
	} from '@mdfriday/ui/domains-shared';
	import { loadSavedDomainCredentials } from '../adapters/add-domain';
	import {
		campaignAuthorDefaults,
		campaignAvatarSrc,
		campaignNoteDefaults,
		campaignSiteDefaults,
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
	import { uiT } from '../../../settings/domains/domain-view';
	import { listVaultImageChoices } from '../../../branding/pick-vault-image';
	import {
		NEWSLETTER_DRAFT_FIELDS,
		applyNewsletterDefaults,
		editedNewsletterFields,
		type NewsletterDraftDefaults,
		type NewsletterDraftField
	} from '../../../newsletter/newsletter-core';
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
		metaTitle: t('campaigns_step_meta'),
		metaDescription: t('campaigns_step_meta_desc'),
		siteName: t('campaigns_site_name'),
		siteNamePlaceholder: t('campaigns_site_name_ph'),
		siteUrl: t('campaigns_site_url'),
		siteUrlPlaceholder: t('campaigns_site_url_ph'),
		siteUrlInvalid: t('campaigns_site_url_invalid'),
		emailDescription: t('campaigns_description'),
		emailDescriptionPlaceholder: t('campaigns_description_ph'),
		authorName: t('campaigns_author_name'),
		authorNamePlaceholder: t('campaigns_author_name_ph'),
		emailDate: t('campaigns_date'),
		address: t('campaigns_address'),
		addressPlaceholder: t('campaigns_address_ph'),
		audienceForm: t('campaigns_audience_form'),
		selectForm: t('campaigns_select_form'),
		recipientsFrom: t('campaigns_recipients_from'),
		markdownNote: t('campaigns_note'),
		noNoteSelected: t('campaigns_no_note'),
		chooseNote: t('campaigns_choose_note'),
		theme: t('campaigns_theme'),
		selectTheme: t('campaigns_select_theme'),
		identityTitle: t('campaigns_step_identity'),
		identityDescription: t('campaigns_step_identity_desc'),
		fromAddress: t('campaigns_from_address'),
		emailDomain: t('campaigns_email_domain'),
		selectDomain: t('campaigns_select_domain'),
		mailbox: t('campaigns_mailbox'),
		mailboxPlaceholder: t('campaigns_mailbox_ph'),
		addEmailDomain: t('campaigns_add_domain'),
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
		senders: [],
		emailDomains: []
	});
	let loading = $state(true);
	let draft = $state<CampaignDraft>({
		name: '',
		subject: '',
		formId: '',
		fileId: '',
		themeId: '',
		senderId: '',
		senderDomainId: '',
		senderLocalPart: 'newsletter',
		replyTo: '',
		testEmail: '',
		siteName: '',
		siteUrl: '',
		description: '',
		...untrack(() => campaignAuthorDefaults(plugin))
	});
	/** Fields the user edited by hand; defaults no longer overwrite them. */
	const edited = new Set<NewsletterDraftField>();
	let lastDraft: CampaignDraft = untrack(() => ({ ...draft }));
	let noteDefaultsPending = $state(false);

	const avatarImages = untrack(() => listVaultImageChoices(plugin.app));
	const avatarSrc = $derived(campaignAvatarSrc(plugin, draft.authorAvatar ?? ''));
	const avatarCopy = $derived.by(() => {
		void i18nTick;
		const ui = uiT(plugin);
		const label = t('campaigns_author_avatar');
		return {
			label,
			chooseLabel: draft.authorAvatar ? ui('profile_replace_photo') : ui('profile_add_photo'),
			clearLabel: ui('brand_clear'),
			emptyLabel: t('manage_not_set'),
			dialogTitle: label,
			dialogDescription: t('search_images'),
			dialogPlaceholder: ui('brand_pick_placeholder'),
			dialogEmpty: ui('brand_pick_empty'),
			dialogNoMatch: ui('brand_pick_no_match')
		};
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
	let previewWarning = $state('');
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
	let savedCredentials = $state<Partial<Record<DomainDnsProvider, DomainCredentialDraft>>>({});

	$effect(() => {
		let cancelled = false;
		void loadSavedDomainCredentials(plugin).then((next) => {
			if (!cancelled) savedCredentials = next;
		});
		return () => {
			cancelled = true;
		};
	});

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

	function setDraft(next: CampaignDraft) {
		draft = next;
		lastDraft = { ...next };
	}

	function applyDefaults(defaults: NewsletterDraftDefaults) {
		setDraft(applyNewsletterDefaults({ ...draft }, defaults, edited));
	}

	async function loadNoteDefaults(fileId: string) {
		noteDefaultsPending = true;
		try {
			const defaults = await campaignNoteDefaults(plugin, fileId);
			if (draft.fileId === fileId) applyDefaults(defaults);
		} catch (err) {
			console.log('[studio]', 'campaign-note-defaults-failed', err);
		} finally {
			if (draft.fileId === fileId) noteDefaultsPending = false;
		}
	}

	function onDraftChange(next: CampaignDraft) {
		const previous = lastDraft;
		for (const field of editedNewsletterFields(previous, next)) edited.add(field);
		lastDraft = { ...next };
		if (next.formId !== previous.formId) applyDefaults(campaignSiteDefaults(next.formId, options));
		if (next.fileId !== previous.fileId) void loadNoteDefaults(next.fileId);
	}

	function applyOptions(next: CampaignComposerOptions) {
		options = next;
		if (draft.formId) applyDefaults(campaignSiteDefaults(draft.formId, next));
		if (!draft.senderDomainId && next.emailDomains[0]) {
			setDraft({
				...draft,
				senderDomainId: next.emailDomains[0].id,
				senderLocalPart: draft.senderLocalPart || 'newsletter'
			});
		}
		if (!draft.themeId && next.themes[0]) {
			setDraft({ ...draft, themeId: next.themes[0].id });
		}
	}

	$effect(() => {
		let cancelled = false;
		let refreshed = false;
		loading = true;
		void loadCampaignComposerOptions(plugin, { cachedOnly: true }).then((cached) => {
			if (cancelled || refreshed || !cached) return;
			applyOptions(cached);
			loading = false;
		});
		void loadCampaignComposerOptions(plugin)
			.then((next) => {
				if (cancelled || !next) return;
				refreshed = true;
				applyOptions(next);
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

	/** Everything that changes the rendered email. */
	const previewKey = $derived(
		options.files.length === 0 || !draft.fileId || !draft.themeId
			? ''
			: JSON.stringify([
					draft.fileId,
					draft.themeId,
					options.emailDomains.find((row) => row.id === draft.senderDomainId)?.domain ?? '',
					draft.subject.trim() ? '' : draft.name,
					...NEWSLETTER_DRAFT_FIELDS.map((field) => draft[field] ?? '')
				])
	);

	/** Rebuild the local preview shortly after the user stops editing. */
	$effect(() => {
		const key = previewKey;
		if (noteDefaultsPending) return;
		const token = ++previewToken;
		previewError = '';
		if (!key) {
			previewSrc = '';
			previewWarning = '';
			previewBuilding = false;
			return;
		}

		const snapshot: CampaignDraft = untrack(() => ({ ...draft, senderLocalPart: 'newsletter' }));
		const optsSnap: CampaignComposerOptions = untrack(() => ({ ...options }));
		let cancelled = false;
		const isStale = () => cancelled || token !== previewToken;
		const refreshing = Boolean(untrack(() => previewSrc));
		if (!refreshing) {
			previewBuilding = true;
			previewPercentage = 4;
			previewMessage = '';
		}

		const timer = window.setTimeout(
			() => {
				void runFakeEmailPreviewBuild(
					plugin,
					snapshot,
					optsSnap,
					(pct, message) => {
						if (isStale()) return;
						previewPercentage = pct;
						previewMessage = message;
					},
					isStale
				)
					.then((result) => {
						if (isStale()) return;
						previewSrc = result.url;
						previewWarning = result.warning;
						previewBuilding = false;
					})
					.catch((err) => {
						if (isStale()) return;
						previewSrc = '';
						previewWarning = '';
						previewBuilding = false;
						previewError = err instanceof Error ? err.message : t('campaigns_preview_failed');
					});
			},
			refreshing ? 450 : 0
		);

		return () => {
			cancelled = true;
			window.clearTimeout(timer);
		};
	});

	async function onTestSend() {
		testing = true;
		error = '';
		try {
			await fakeCampaignTestSend(draft, plugin);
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
			await verifySenderCredential(choice, plugin);
		} catch (err) {
			domainError = err instanceof Error ? err.message : t('add_domain_verify_failed');
			throw err;
		} finally {
			verifyingCredential = false;
		}
	}

	async function onRegisterDomain(hostname: string, choice: AddDomainChoice): Promise<boolean> {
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
				}, choice);
				return true;
			}
			const records = await registerSenderDomain(hostname, choice, plugin);
			ownershipRecords = records.ownership;
			return true;
		} catch (err) {
			domainError = err instanceof Error ? err.message : t('add_domain_register_failed');
			return false;
		} finally {
			domainBusy = false;
		}
	}

	async function onVerifyOwnership(): Promise<'ready' | false> {
		domainBusy = true;
		domainError = '';
		try {
			const result = await verifySenderOwnership(plugin);
			if (result.records.length > 0) ownershipRecords = result.records;
			if (result.ready) return 'ready';
			domainError = result.error || t('add_domain_ownership_failed');
			return false;
		} catch (err) {
			domainError = err instanceof Error ? err.message : t('add_domain_ownership_failed');
			return false;
		} finally {
			domainBusy = false;
		}
	}

	async function onEmailDomainReady(result: AddDomainResult) {
		try {
			const next = await loadCampaignComposerOptions(plugin);
			if (!next) return;
			options = next;
			const host = result.hostname.trim().toLowerCase();
			const match =
				next.emailDomains.find((row) => row.domain === host) || next.emailDomains[0];
			if (match) {
				setDraft({
					...draft,
					senderDomainId: match.id,
					senderLocalPart: draft.senderLocalPart || 'newsletter'
				});
			}
			new Notice(t('campaigns_domain_ready', { domain: host || result.hostname }));
		} catch (err) {
			console.log('[studio]', 'campaign-domain-refresh-failed', err);
		}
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
		{onDraftChange}
		{avatarSrc}
		{avatarImages}
		{avatarCopy}
		bind:mode
		forms={options.forms}
		themes={options.themes}
		files={options.files}
		emailDomains={options.emailDomains}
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
		error={error || (mode === 'edit' ? previewWarning : '')}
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
	{savedCredentials}
	{onVerifyCredential}
	{onRegisterDomain}
	{onVerifyOwnership}
	finishOnDomainReady
	onDomainDone={onEmailDomainReady}
/>

<style>
	.campaign-composer-loading {
		margin: 0;
		font-size: 0.9375rem;
		color: var(--mdf-muted-foreground);
	}
</style>

<script lang="ts">
	import { Notice } from 'obsidian';
	import { AccessHome, type AccessHomeCopy } from '@mdfriday/ui/access-home';
	import { AccessKeyEditorSheet } from '@mdfriday/ui/access-key-editor-sheet';
	import type {
		AccessGrantRow,
		AccessKeyAction,
		AccessKeyChoice,
		AccessKeyEditorDraft,
		AccessKeyEditorMode,
		AccessKeyRow,
		AccessMetric,
		AccessPersonSuggestion,
		AccessResourceChoice,
		AccessViewTab
	} from '@mdfriday/ui/access-shared';
	import {
		copyAccessKey,
		extendAccessKey,
		loadAccessOverview,
		loadCachedAccessOverview,
		reissueAccessKey,
		revokeAccessKey,
		setAccessKeySuspended
	} from '../adapters/access';
	import {
		loadGrantEditor,
		loadKeyEditor,
		saveAccessKeyEditor
	} from '../adapters/grant-access';

	import type FridayPlugin from '../../../main';
	import { studioT } from '../i18n';
	import {
		accessKeyEditorCopy,
		accessKeyEditorSheetCopy,
		productResourceChecklistCopy
	} from '../copy';

	interface Props {
		plugin: FridayPlugin;
		i18nTick?: number;
		onGrantAccess?: () => void;
	}

	let { plugin, i18nTick = 0, onGrantAccess }: Props = $props();
	const t = $derived.by(() => {
		void i18nTick;
		return (key: string, params?: Record<string, string | number>) => studioT(plugin, key, params);
	});
	const editorCopy = $derived(accessKeyEditorCopy(t));
	const sheetCopy = $derived({ ...editorCopy, ...accessKeyEditorSheetCopy(t) });
	const checklistCopy = $derived(productResourceChecklistCopy(t));

	const homeCopy = $derived<Partial<AccessHomeCopy>>({
		title: t('access_title'),
		description: t('access_desc'),
		grantAccess: t('access_grant'),
		views: t('access_views'),
		tabGrants: t('access_tab_grants'),
		tabKeys: t('access_tab_keys'),
		grants: t('access_grants'),
		grantsDescription: t('access_grants_desc'),
		grantsSearch: t('access_grants_search'),
		grantsSearchPlaceholder: t('access_grants_search_ph'),
		grantsLoading: t('access_grants_loading'),
		grantsEmpty: t('access_grants_empty'),
		grantsNoMatch: t('access_grants_no_match'),
		keys: t('access_keys'),
		keysDescription: t('access_keys_desc'),
		keysSearch: t('access_keys_search'),
		keysSearchPlaceholder: t('access_keys_search_ph'),
		keysLoading: t('access_keys_loading'),
		keysEmpty: t('access_keys_empty'),
		keysNoMatch: t('access_keys_no_match'),
		person: t('access_col_person'),
		resources: t('access_col_resources'),
		keysCol: t('access_col_keys'),
		source: t('access_col_source'),
		granted: t('access_col_granted'),
		open: t('access_open'),
		key: t('access_col_key'),
		assigned: t('access_col_assigned'),
		status: t('access_col_status'),
		scopes: t('access_col_scopes'),
		expires: t('access_col_expires'),
		actions: t('access_col_actions'),
		unassigned: t('access_unassigned'),
		copy: t('access_copy'),
		never: t('access_never'),
		suspend: t('access_suspend'),
		resume: t('access_resume'),
		extend: t('access_extend'),
		reissue: t('access_reissue'),
		revoke: t('access_revoke'),
		keysOne: t('access_keys_one'),
		keysMany: t('access_keys_many'),
		openGrant: t('access_open_grant'),
		more: t('access_more'),
		extendTitle: t('access_extend_title'),
		extendDescription: t('access_extend_description'),
		expiresOn: t('access_expires_on'),
		extendConfirm: t('access_extend'),
		extendDateInvalid: t('access_extend_date_invalid'),
		reissueTitle: t('access_reissue_title'),
		reissueDescription: t('access_reissue_description'),
		reissueConfirm: t('access_reissue'),
		revokeTitle: t('access_revoke_title'),
		revokeDescription: t('access_revoke_description'),
		revokeConfirm: t('access_revoke'),
		issuedTitle: t('access_issued_title'),
		issuedDescription: t('access_issued_description'),
		copyKey: t('access_copy_key'),
		copied: t('access_copied_short'),
		done: t('access_done'),
		cancel: t('cancel'),
		working: t('access_action_working'),
		actionFailed: t('access_action_failed'),
		copyFailed: t('access_copy_failed'),
		statusActive: t('access_status_active'),
		statusPending: t('access_status_pending'),
		statusExpired: t('access_status_expired'),
		statusRevoked: t('access_status_revoked'),
		statusExpiring: t('access_status_expiring'),
		statusPaused: t('access_status_paused')
	});

	let metrics = $state<AccessMetric[]>([]);
	let grants = $state<AccessGrantRow[]>([]);
	let keys = $state<AccessKeyRow[]>([]);
	let loading = $state(true);
	let tab = $state<AccessViewTab>('grants');

	let editorOpen = $state(false);
	let editorMode = $state<Exclude<AccessKeyEditorMode, 'create'>>('edit-grant');
	let editorPeople = $state<AccessPersonSuggestion[]>([]);
	let editorResources = $state<AccessResourceChoice[]>([]);
	let editorKeys = $state<AccessKeyChoice[]>([]);
	let editorInitial = $state<Partial<AccessKeyEditorDraft> | null>(null);
	let editorBusy = $state(false);
	let editorError = $state('');

	async function reloadOverview() {
		const overview = await loadAccessOverview(plugin);
		metrics = overview.metrics;
		grants = overview.grants;
		keys = overview.keys;
	}

	$effect(() => {
		void i18nTick;
		let cancelled = false;
		let refreshed = false;
		loading = true;
		void loadCachedAccessOverview(plugin).then((overview) => {
			if (cancelled || refreshed || !overview) return;
			metrics = overview.metrics;
			grants = overview.grants;
			keys = overview.keys;
			loading = false;
		});
		void loadAccessOverview(plugin)
			.then((overview) => {
				if (cancelled) return;
				refreshed = true;
				metrics = overview.metrics;
				grants = overview.grants;
				keys = overview.keys;
			})
			.catch((error) => {
				console.log('[studio]', 'access-load-failed', error);
				if (cancelled || refreshed) return;
				metrics = [];
				grants = [];
				keys = [];
			})
			.finally(() => {
				if (!cancelled) loading = false;
			});
		return () => {
			cancelled = true;
		};
	});

	async function onKeyAction(action: AccessKeyAction, key: AccessKeyRow) {
		try {
			if (action === 'copy') {
				const result = await copyAccessKey(plugin, key.id);
				if (result.ok === false) new Notice(result.message, 4000);
				return;
			}
			if (action === 'pause' || action === 'resume') {
				const result = await setAccessKeySuspended(plugin, key.id, action === 'pause');
				if (result.ok === false) {
					new Notice(result.message, 4000);
					return;
				}
				await reloadOverview();
			}
		} catch (error) {
			new Notice(error instanceof Error ? error.message : t('access_action_failed'), 4000);
		}
	}

	async function onExtendKey(key: AccessKeyRow, expiresOn: string) {
		const result = await extendAccessKey(plugin, key.id, expiresOn);
		if (result.ok) await reloadOverview();
		return result;
	}

	async function onReissueKey(key: AccessKeyRow) {
		const result = await reissueAccessKey(plugin, key.id);
		if (result.ok) await reloadOverview();
		return result;
	}

	async function onRevokeKey(key: AccessKeyRow) {
		const result = await revokeAccessKey(plugin, key.id);
		if (result.ok) await reloadOverview();
		return result;
	}

	async function onSelectGrant(grant: AccessGrantRow) {
		editorError = '';
		editorBusy = false;
		editorMode = 'edit-grant';
		editorOpen = true;
		try {
			const bundle = await loadGrantEditor(plugin, grant.id);
			editorPeople = [];
			editorResources = bundle.resources;
			editorKeys = bundle.keys;
			editorInitial = {
				personEmail: bundle.person.email,
				personName: bundle.person.name ?? '',
				keyId: bundle.keys[0]?.id ?? '',
				resourceIds: bundle.keys[0] ? [...bundle.keys[0].resourceIds] : []
			};
		} catch (error) {
			console.log('[studio]', 'grant-editor-failed', error);
			editorError = error instanceof Error ? error.message : t('access_load_grant_failed');
		}
	}

	async function onSelectKey(key: AccessKeyRow) {
		editorError = '';
		editorBusy = false;
		editorMode = 'edit-key';
		editorOpen = true;
		try {
			const bundle = await loadKeyEditor(plugin, key.id);
			editorPeople = bundle.people;
			editorResources = bundle.resources;
			editorKeys = [bundle.key];
			editorInitial = {
				keyId: bundle.key.id,
				personEmail: bundle.personEmail,
				personName: bundle.personName,
				resourceIds: [...bundle.key.resourceIds]
			};
		} catch (error) {
			console.log('[studio]', 'key-editor-failed', error);
			editorError = error instanceof Error ? error.message : t('access_load_key_failed');
		}
	}

	async function onEditorSubmit(draft: AccessKeyEditorDraft) {
		editorBusy = true;
		editorError = '';
		try {
			const saved = await saveAccessKeyEditor(plugin, editorMode, draft);
			if (saved.ok === false) {
				editorError = saved.message;
				return;
			}
			console.log('[studio]', 'access-key-updated', saved.result.keyId);
			editorOpen = false;
			void reloadOverview();
		} catch (error) {
			editorError = error instanceof Error ? error.message : t('access_save_failed');
		} finally {
			editorBusy = false;
		}
	}
</script>

<AccessHome
	{metrics}
	{grants}
	{keys}
	{loading}
	bind:tab
	copy={homeCopy}
	{onGrantAccess}
	{onSelectGrant}
	{onSelectKey}
	{onKeyAction}
	{onExtendKey}
	{onReissueKey}
	{onRevokeKey}
/>

<AccessKeyEditorSheet
	copy={sheetCopy}
	{checklistCopy}
	bind:open={editorOpen}
	mode={editorMode}
	people={editorPeople}
	resources={editorResources}
	keys={editorKeys}
	initial={editorInitial}
	busy={editorBusy}
	error={editorError}
	onSubmit={onEditorSubmit}
/>

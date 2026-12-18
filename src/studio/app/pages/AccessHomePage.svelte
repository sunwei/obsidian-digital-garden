<script lang="ts">
	import { AccessHome } from '@mdfriday/ui/access-home';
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
	import { loadAccessOverview } from '../adapters/access';
	import {
		loadGrantEditor,
		loadKeyEditor,
		saveAccessKeyEditor
	} from '../adapters/grant-access';

	interface Props {
		onGrantAccess?: () => void;
		onKeyAction?: (action: AccessKeyAction, key: AccessKeyRow) => void;
	}

	let { onGrantAccess, onKeyAction }: Props = $props();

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
		const overview = await loadAccessOverview();
		metrics = overview.metrics;
		grants = overview.grants;
		keys = overview.keys;
	}

	$effect(() => {
		let cancelled = false;
		loading = true;
		void loadAccessOverview()
			.then((overview) => {
				if (cancelled) return;
				metrics = overview.metrics;
				grants = overview.grants;
				keys = overview.keys;
			})
			.catch((error) => {
				console.log('[studio]', 'access-load-failed', error);
				if (cancelled) return;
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

	async function onSelectGrant(grant: AccessGrantRow) {
		editorError = '';
		editorBusy = false;
		editorMode = 'edit-grant';
		editorOpen = true;
		try {
			const bundle = await loadGrantEditor(grant.id);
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
			editorError = error instanceof Error ? error.message : 'Failed to load grant.';
		}
	}

	async function onSelectKey(key: AccessKeyRow) {
		editorError = '';
		editorBusy = false;
		editorMode = 'edit-key';
		editorOpen = true;
		try {
			const bundle = await loadKeyEditor(key.id);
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
			editorError = error instanceof Error ? error.message : 'Failed to load key.';
		}
	}

	async function onEditorSubmit(draft: AccessKeyEditorDraft) {
		editorBusy = true;
		editorError = '';
		try {
			const saved = await saveAccessKeyEditor(editorMode, draft);
			if (saved.ok === false) {
				editorError = saved.message;
				return;
			}
			console.log('[studio]', 'access-key-updated', saved.result.keyId);
			editorOpen = false;
			void reloadOverview();
		} catch (error) {
			editorError = error instanceof Error ? error.message : 'Could not save changes.';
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
	{onGrantAccess}
	{onSelectGrant}
	{onSelectKey}
	{onKeyAction}
/>

<AccessKeyEditorSheet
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

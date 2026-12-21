<script lang="ts">
	import { ManagePanel } from '@mdfriday/ui/manage-panel';
	import {
		ManageResources,
		type ManageResourceDraft,
		type ManageResourceItem
	} from '@mdfriday/ui/manage-resources';
	import { Notice } from 'obsidian';
	import type FridayPlugin from '../../../main';
	import type { StudioAppItem } from '../adapters/projects';
	import { loadCachedStudioResources, loadStudioResources, saveStudioResource } from '../adapters/resources';
	import { studioT } from '../i18n';
	import { manageResourcesCopy } from '../copy';

	interface Props {
		plugin: FridayPlugin;
		i18nTick?: number;
		app: StudioAppItem;
		onClose: () => void;
		onBackToHub: () => void;
	}

	let { plugin, i18nTick = 0, app, onClose, onBackToHub }: Props = $props();
	const t = $derived.by(() => {
		void i18nTick;
		return (key: string, params?: Record<string, string | number>) => studioT(plugin, key, params);
	});
	const resourcesCopy = $derived(manageResourcesCopy(t));

	let resources = $state<ManageResourceItem[]>([]);
	let loading = $state(true);
	let saving = $state(false);
	let error = $state('');

	const appId = $derived(app.id);
	const appName = $derived(app.name);

	async function reload() {
		resources = await loadStudioResources(plugin, app.name);
	}

	$effect(() => {
		const id = appId;
		const projectName = appName;
		let cancelled = false;
		loading = true;
		error = '';
		let refreshed = false;
		void loadCachedStudioResources(plugin, projectName).then((items) => {
			if (cancelled || id !== appId || refreshed || !items) return;
			resources = items;
			loading = false;
		});
		void loadStudioResources(plugin, projectName)
			.then((items) => {
				if (cancelled || id !== appId) return;
				refreshed = true;
				resources = items;
			})
			.catch((err) => {
				console.log('[studio]', 'resources-load-failed', err);
				if (cancelled || id !== appId) return;
				resources = [];
				error = t('manage_resources_load_failed');
			})
			.finally(() => {
				if (!cancelled && id === appId) loading = false;
			});
		return () => {
			cancelled = true;
		};
	});

	async function onSave(draft: ManageResourceDraft) {
		saving = true;
		error = '';
		try {
			const result = await saveStudioResource(plugin, app.name, draft);
			if (result.ok === false) {
				error = result.message;
				return false;
			}
			await reload();
			console.log('[studio]', draft.id ? 'resource-save' : 'resource-create', app.name, result.resource.slug);
			return true;
		} finally {
			saving = false;
		}
	}

	function onCopyId(slug: string) {
		void navigator.clipboard.writeText(slug).then(
			() => new Notice(t('manage_resources_id_copied')),
			() => new Notice(t('manage_resources_id_copy_failed'))
		);
	}
</script>

<ManagePanel
	title={t('manage_resources')}
	showIntro={false}
	showSearch={false}
	breadcrumbs={[
		{ label: t('manage'), onclick: onBackToHub },
		{ label: t('manage_resources') }
	]}
	closeLabel={t('manage_close')}
	searchPlaceholder={t('manage_search')}
	{onClose}
>
	<ManageResources
		copy={resourcesCopy}
		{resources}
		{loading}
		{saving}
		{error}
		{onSave}
		{onCopyId}
	/>
</ManagePanel>

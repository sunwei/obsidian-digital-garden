<script lang="ts">
	import {
		ManageResources,
		type ManageResourceDraft,
		type ManageResourceItem
	} from '@mdfriday/ui/manage-resources';
	import { Notice } from 'obsidian';
	import type FridayPlugin from '../../../main';
	import type { StudioAppItem } from '../adapters/projects';
	import { loadStudioResources, saveStudioResource } from '../adapters/resources';

	interface Props {
		plugin: FridayPlugin;
		app: StudioAppItem;
		onClose: () => void;
		onBackToHub: () => void;
	}

	let { plugin, app, onClose, onBackToHub }: Props = $props();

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
		void loadStudioResources(plugin, projectName)
			.then((items) => {
				if (cancelled || id !== appId) return;
				resources = items;
			})
			.catch((err) => {
				console.log('[studio]', 'resources-load-failed', err);
				if (cancelled || id !== appId) return;
				resources = [];
				error = 'Failed to load resources.';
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
			() => new Notice('Resource id copied'),
			() => new Notice('Could not copy resource id')
		);
	}
</script>

<ManageResources
	{resources}
	{loading}
	{saving}
	{error}
	{onClose}
	{onBackToHub}
	{onSave}
	{onCopyId}
/>

<script lang="ts">
	import { ManageForms, type ManageFormDraft, type ManageFormItem } from '@mdfriday/ui/manage-forms';
	import { Notice } from 'obsidian';
	import type FridayPlugin from '../../../main';
	import type { StudioAppItem } from '../adapters/projects';
	import { loadStudioForms, saveStudioForm } from '../adapters/forms';

	interface Props {
		plugin: FridayPlugin;
		app: StudioAppItem;
		onClose: () => void;
		onBackToHub: () => void;
	}

	let { plugin, app, onClose, onBackToHub }: Props = $props();

	let forms = $state<ManageFormItem[]>([]);
	let loading = $state(true);
	let saving = $state(false);

	const appId = $derived(app.id);
	const appName = $derived(app.name);

	async function reload() {
		forms = await loadStudioForms(plugin, app.name);
	}

	$effect(() => {
		const id = appId;
		const projectName = appName;
		let cancelled = false;
		loading = true;
		void loadStudioForms(plugin, projectName)
			.then((items) => {
				if (cancelled || id !== appId) return;
				forms = items;
			})
			.catch((error) => {
				console.log('[studio]', 'forms-load-failed', error);
				if (cancelled || id !== appId) return;
				forms = [];
			})
			.finally(() => {
				if (!cancelled && id === appId) loading = false;
			});
		return () => {
			cancelled = true;
		};
	});

	async function onSave(draft: ManageFormDraft) {
		saving = true;
		try {
			const ok = await saveStudioForm(plugin, app.name, draft);
			if (!ok) return false;
			await reload();
			return true;
		} finally {
			saving = false;
		}
	}

	function onCopyId(id: string) {
		void navigator.clipboard.writeText(id).then(
			() => new Notice('Form ID copied'),
			() => new Notice('Could not copy form ID')
		);
	}
</script>

<ManageForms
	{forms}
	{loading}
	{saving}
	{onClose}
	{onBackToHub}
	{onSave}
	{onCopyId}
/>

<script lang="ts">
	import { ManagePanel } from '@mdfriday/ui/manage-panel';
	import { ManageForms, type ManageFormDraft, type ManageFormItem } from '@mdfriday/ui/manage-forms';
	import { Notice } from 'obsidian';
	import type FridayPlugin from '../../../main';
	import type { StudioAppItem } from '../adapters/projects';
	import { loadCachedStudioForms, loadStudioForms, saveStudioForm } from '../adapters/forms';
	import { studioT } from '../i18n';
	import { manageFormsCopy } from '../copy';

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
	const formsCopy = $derived(manageFormsCopy(t));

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
		let refreshed = false;
		void loadCachedStudioForms(plugin, projectName).then((items) => {
			if (cancelled || id !== appId || refreshed || !items) return;
			forms = items;
			loading = false;
		});
		void loadStudioForms(plugin, projectName)
			.then((items) => {
				if (cancelled || id !== appId) return;
				refreshed = true;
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
			() => new Notice(t('manage_forms_id_copied')),
			() => new Notice(t('manage_forms_id_copy_failed'))
		);
	}
</script>

<ManagePanel
	title={t('manage_forms')}
	showIntro={false}
	showSearch={false}
	breadcrumbs={[
		{ label: t('manage'), onclick: onBackToHub },
		{ label: t('manage_forms') }
	]}
	closeLabel={t('manage_close')}
	searchPlaceholder={t('manage_search')}
	{onClose}
>
	<ManageForms
		copy={formsCopy}
		{forms}
		{loading}
		{saving}
		{onSave}
		{onCopyId}
	/>
</ManagePanel>

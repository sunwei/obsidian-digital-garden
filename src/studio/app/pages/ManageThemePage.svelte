<script lang="ts">
	import {
		ManageTheme,
		type ManageThemeFilter,
		type ManageThemeItem
	} from '@mdfriday/ui/manage-theme';
	import type FridayPlugin from '../../../main';
	import type { StudioAppItem } from '../adapters/projects';
	import {
		applyStudioTheme,
		loadStudioThemes,
		previewStudioTheme
	} from '../adapters/theme';

	interface Props {
		plugin: FridayPlugin;
		app: StudioAppItem;
		onClose: () => void;
		onBackToHub: () => void;
	}

	let { plugin, app, onClose, onBackToHub }: Props = $props();

	let themes = $state<ManageThemeItem[]>([]);
	let filters = $state<ManageThemeFilter[]>([{ id: 'all', label: 'All' }]);
	let selectedId = $state('');
	let loading = $state(true);
	let applyingId = $state<string | null>(null);

	const appId = $derived(app.id);
	const appName = $derived(app.name);

	async function reload() {
		const catalog = await loadStudioThemes(plugin, app.name);
		themes = catalog.themes;
		filters = catalog.filters;
		selectedId = catalog.selectedId;
	}

	$effect(() => {
		const id = appId;
		const projectName = appName;
		let cancelled = false;
		loading = true;
		void loadStudioThemes(plugin, projectName)
			.then((catalog) => {
				if (cancelled || id !== appId) return;
				themes = catalog.themes;
				filters = catalog.filters;
				selectedId = catalog.selectedId;
			})
			.catch((error) => {
				console.log('[studio]', 'theme-load-failed', error);
				if (cancelled || id !== appId) return;
				themes = [];
				selectedId = '';
			})
			.finally(() => {
				if (!cancelled && id === appId) loading = false;
			});
		return () => {
			cancelled = true;
		};
	});

	async function onSelect(id: string) {
		applyingId = id;
		try {
			const ok = await applyStudioTheme(plugin, app.name, id);
			if (ok) await reload();
		} finally {
			applyingId = null;
		}
	}

	function onPreview(theme: ManageThemeItem) {
		previewStudioTheme(plugin, theme.id);
	}
</script>

<ManageTheme
	{themes}
	{filters}
	{selectedId}
	{loading}
	{applyingId}
	{onClose}
	{onBackToHub}
	{onSelect}
	{onPreview}
/>

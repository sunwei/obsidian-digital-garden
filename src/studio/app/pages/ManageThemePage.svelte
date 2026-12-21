<script lang="ts">
	import { ManagePanel } from '@mdfriday/ui/manage-panel';
	import {
		ManageTheme,
		type ManageThemeFilter,
		type ManageThemeItem
	} from '@mdfriday/ui/manage-theme';
	import type FridayPlugin from '../../../main';
	import type { StudioAppItem } from '../adapters/projects';
	import {
		applyStudioTheme,
		loadCachedStudioThemes,
		loadStudioThemes,
		previewStudioTheme
	} from '../adapters/theme';
	import { studioT } from '../i18n';
	import { manageThemeCopy } from '../copy';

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
	const themeCopy = $derived(manageThemeCopy(t));

	let themes = $state<ManageThemeItem[]>([]);
	let filters = $state<ManageThemeFilter[]>([]);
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
		let refreshed = false;
		void loadCachedStudioThemes(plugin, projectName).then((catalog) => {
			if (cancelled || id !== appId || refreshed || !catalog) return;
			themes = catalog.themes;
			filters = catalog.filters;
			selectedId = catalog.selectedId;
			loading = false;
		});
		void loadStudioThemes(plugin, projectName)
			.then((catalog) => {
				if (cancelled || id !== appId) return;
				refreshed = true;
				themes = catalog.themes;
				filters = catalog.filters;
				selectedId = catalog.selectedId;
			})
			.catch((error) => {
				console.log('[studio]', 'theme-load-failed', error);
				if (cancelled || id !== appId || themes.length > 0) return;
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

<ManagePanel
	title={t('manage_theme')}
	showIntro={false}
	showSearch={false}
	breadcrumbs={[
		{ label: t('manage'), onclick: onBackToHub },
		{ label: t('manage_theme') }
	]}
	closeLabel={t('manage_close')}
	searchPlaceholder={t('manage_search')}
	{onClose}
>
	<ManageTheme
		copy={themeCopy}
		{themes}
		{filters}
		{selectedId}
		{loading}
		{applyingId}
		{onSelect}
		{onPreview}
	/>
</ManagePanel>

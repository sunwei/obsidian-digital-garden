<script lang="ts">
	import { ManagePanel } from '@mdfriday/ui/manage-panel';
	import { ManageHub, type ManageHubCard, type ManageHubCardId } from '@mdfriday/ui/manage-hub';
	import type FridayPlugin from '../../../main';
	import type { StudioAppItem } from '../adapters/projects';
	import { loadStudioManageHub } from '../adapters/manage';
	import { studioT } from '../i18n';
	import { manageHubCopy } from '../copy';

	interface Props {
		plugin: FridayPlugin;
		i18nTick?: number;
		app: StudioAppItem;
		favorited?: boolean;
		onClose: () => void;
		onFavorite?: () => void;
		onOpen?: (id: ManageHubCardId) => void;
	}

	let { plugin, i18nTick = 0, app, favorited = false, onClose, onFavorite, onOpen }: Props = $props();
	const t = $derived.by(() => {
		void i18nTick;
		return (key: string, params?: Record<string, string | number>) => studioT(plugin, key, params);
	});
	const hubCopy = $derived(manageHubCopy(t));

	let name = $state('');
	let liveLabel = $state('');
	let folderPath = $state('');
	let cards = $state<ManageHubCard[] | undefined>(undefined);
	const appId = $derived(app.id);
	const appName = $derived(app.name);

	$effect(() => {
		const id = appId;
		const projectName = appName;
		void i18nTick;
		let cancelled = false;
		name = projectName;
		folderPath = `workspace/${projectName}`;
		liveLabel = t('manage_loading');
		cards = undefined;
		void loadStudioManageHub(plugin, projectName).then((hub) => {
			if (cancelled || id !== appId) return;
			name = hub.name;
			liveLabel = hub.liveLabel;
			folderPath = hub.folderPath;
			cards = hub.cards;
		});
		return () => {
			cancelled = true;
		};
	});

	function openCard(id: ManageHubCardId) {
		if (onOpen) {
			onOpen(id);
			return;
		}
		console.log('[studio]', 'manage-detail', id);
	}
</script>

<ManagePanel
	title={t('manage')}
	showIntro={false}
	showSearch={false}
	breadcrumbs={[{ label: t('manage') }]}
	closeLabel={t('manage_close')}
	searchPlaceholder={t('manage_search')}
	{onClose}
>
	<ManageHub
		{name}
		{liveLabel}
		{folderPath}
		{favorited}
		{cards}
		{onFavorite}
		onOpen={openCard}
		copy={hubCopy}
	/>
</ManagePanel>

<script lang="ts">
	import { ManageHub, type ManageHubCard, type ManageHubCardId } from '@mdfriday/ui/manage-hub';
	import type FridayPlugin from '../../../main';
	import type { StudioAppItem } from '../adapters/projects';
	import { loadStudioManageHub } from '../adapters/manage';

	interface Props {
		plugin: FridayPlugin;
		app: StudioAppItem;
		favorited?: boolean;
		onClose: () => void;
		onFavorite?: () => void;
		onOpen?: (id: ManageHubCardId) => void;
	}

	let { plugin, app, favorited = false, onClose, onFavorite, onOpen }: Props = $props();

	let name = $state('');
	let liveLabel = $state('Loading…');
	let folderPath = $state('');
	let cards = $state<ManageHubCard[] | undefined>(undefined);
	const appId = $derived(app.id);
	const appName = $derived(app.name);

	$effect(() => {
		const id = appId;
		const projectName = appName;
		let cancelled = false;
		name = projectName;
		folderPath = `workspace/${projectName}`;
		liveLabel = 'Loading…';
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

<ManageHub
	{name}
	{liveLabel}
	{folderPath}
	{favorited}
	{cards}
	{onClose}
	{onFavorite}
	onOpen={openCard}
/>

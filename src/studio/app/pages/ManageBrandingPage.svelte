<script lang="ts">
	import {
		ManageBranding,
		type ManageBrandingValue
	} from '@mdfriday/ui/manage-branding';
	import type { ImageSearchItem } from '@mdfriday/ui/image-search-dialog';
	import type { NavLinkItem } from '@mdfriday/ui/sortable-nav-links';
	import type FridayPlugin from '../../../main';
	import type { StudioAppItem } from '../adapters/projects';
	import {
		loadStudioBranding,
		resolveStudioBrandSrc,
		saveStudioBranding
	} from '../adapters/branding';

	interface Props {
		plugin: FridayPlugin;
		app: StudioAppItem;
		onClose: () => void;
		onBackToHub: () => void;
	}

	let { plugin, app, onClose, onBackToHub }: Props = $props();

	let title = $state('');
	let logoPath = $state('');
	let logoSrc = $state<string | null>(null);
	let faviconPath = $state('');
	let faviconSrc = $state<string | null>(null);
	let navLinks = $state<NavLinkItem[]>([]);
	let images = $state<ImageSearchItem[]>([]);
	let saving = $state(false);

	async function reload() {
		const branding = await loadStudioBranding(plugin, app.name);
		title = branding.title;
		logoPath = branding.logoPath;
		logoSrc = branding.logoSrc;
		faviconPath = branding.faviconPath;
		faviconSrc = branding.faviconSrc;
		navLinks = branding.navLinks;
		images = branding.images;
	}

	const appId = $derived(app.id);
	const appName = $derived(app.name);

	$effect(() => {
		const id = appId;
		const projectName = appName;
		let cancelled = false;
		void loadStudioBranding(plugin, projectName).then((branding) => {
			if (cancelled || id !== appId) return;
			title = branding.title;
			logoPath = branding.logoPath;
			logoSrc = branding.logoSrc;
			faviconPath = branding.faviconPath;
			faviconSrc = branding.faviconSrc;
			navLinks = branding.navLinks;
			images = branding.images;
		});
		return () => {
			cancelled = true;
		};
	});

	async function onSave(value: ManageBrandingValue) {
		saving = true;
		try {
			const ok = await saveStudioBranding(plugin, app.name, value);
			if (!ok) return false;
			await reload();
			return true;
		} finally {
			saving = false;
		}
	}
</script>

<ManageBranding
	{title}
	{logoPath}
	{logoSrc}
	{faviconPath}
	{faviconSrc}
	{navLinks}
	{images}
	{saving}
	{onClose}
	{onBackToHub}
	{onSave}
	resolveSrc={(path) => resolveStudioBrandSrc(plugin, path)}
/>

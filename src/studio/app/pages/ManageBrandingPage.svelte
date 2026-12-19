<script lang="ts">
	import { ManagePanel } from '@mdfriday/ui/manage-panel';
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
	import { studioT } from '../i18n';
	import { manageBrandingCopy } from '../copy';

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
	const brandingCopy = $derived(manageBrandingCopy(t));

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

<ManagePanel
	title={t('manage_branding')}
	showIntro={false}
	showSearch={false}
	breadcrumbs={[
		{ label: t('manage'), onclick: onBackToHub },
		{ label: t('manage_branding') }
	]}
	closeLabel={t('manage_close')}
	searchPlaceholder={t('manage_search')}
	{onClose}
>
	<ManageBranding
		copy={brandingCopy}
		{title}
		{logoPath}
		{logoSrc}
		{faviconPath}
		{faviconSrc}
		{navLinks}
		{images}
		{saving}
		{onSave}
		resolveSrc={(path) => resolveStudioBrandSrc(plugin, path)}
	/>
</ManagePanel>

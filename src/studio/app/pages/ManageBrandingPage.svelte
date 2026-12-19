<script lang="ts">
	import { ManagePanel } from '@mdfriday/ui/manage-panel';
	import {
		ManageBranding,
		type ManageBrandingValue
	} from '@mdfriday/ui/manage-branding';
	import { SettingsSection } from '@mdfriday/ui/settings-section';
	import { Button } from '@mdfriday/ui/button';
	import type { ImageSearchItem } from '@mdfriday/ui/image-search-dialog';
	import type { NavLinkItem } from '@mdfriday/ui/sortable-nav-links';
	import type { AddDomainResult } from '@mdfriday/ui/add-domain-flow';
	import type FridayPlugin from '../../../main';
	import type { StudioAppItem } from '../adapters/projects';
	import {
		loadStudioBranding,
		resolveStudioBrandSrc,
		saveStudioBranding
	} from '../adapters/branding';
	import {
		attachAddedStudioDomain,
		loadStudioBrandingDomains,
		setStudioBrandingPrimary,
		setStudioBrandingShare,
		toggleStudioBrandingDomain,
		type StudioBrandingDomains
	} from '../adapters/branding-domains';
	import AddDomainPage from './AddDomainPage.svelte';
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
	let addingDomain = $state(false);
	let domainBusy = $state(false);
	let domains = $state<StudioBrandingDomains>({
		allowed: false,
		lockedHint: '',
		loading: true,
		error: '',
		shareSelected: true,
		pendingPublish: false,
		needsRepublish: false,
		domains: []
	});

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

	async function reloadDomains() {
		domains = { ...domains, loading: true };
		domains = await loadStudioBrandingDomains(plugin, app.name);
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
		void loadStudioBrandingDomains(plugin, projectName).then((next) => {
			if (cancelled || id !== appId) return;
			domains = next;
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

	async function onShare() {
		if (domainBusy || domains.shareSelected) return;
		domainBusy = true;
		try {
			await setStudioBrandingShare(plugin, app.name);
			await reloadDomains();
		} finally {
			domainBusy = false;
		}
	}

	async function onToggle(domainId: string, hostname: string, on: boolean) {
		if (domainBusy) return;
		domainBusy = true;
		try {
			await toggleStudioBrandingDomain(plugin, app.name, domainId, hostname, on);
			await reloadDomains();
		} finally {
			domainBusy = false;
		}
	}

	async function onPrimary(domainId: string) {
		if (domainBusy) return;
		domainBusy = true;
		try {
			await setStudioBrandingPrimary(plugin, app.name, domainId);
			await reloadDomains();
		} finally {
			domainBusy = false;
		}
	}

	async function onDomainAdded(result: AddDomainResult) {
		addingDomain = false;
		await attachAddedStudioDomain(plugin, app.name, result.hostname);
		await reloadDomains();
	}
</script>

{#if addingDomain}
	<AddDomainPage
		{plugin}
		{i18nTick}
		lockedPurpose="website"
		backLabel={t('branding_domain_back')}
		onBack={() => (addingDomain = false)}
		onComplete={(result) => void onDomainAdded(result)}
	/>
{:else}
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

		<div class="branding-domains">
			<SettingsSection
				title={t('branding_domain_section')}
				description={t('branding_domain_desc')}
				gap="0.75rem"
			>
				{#snippet headerEnd()}
					{#if domains.allowed}
						<Button size="sm" variant="secondary" onclick={() => (addingDomain = true)}>
							{t('branding_domain_add')}
						</Button>
					{/if}
				{/snippet}

				{#if !domains.allowed}
					<p class="branding-domains__hint">{domains.lockedHint || t('branding_domain_locked')}</p>
				{:else if domains.loading}
					<p class="branding-domains__hint">{t('manage_loading')}</p>
				{:else}
					{#if domains.error}
						<p class="branding-domains__hint branding-domains__hint--warn">{domains.error}</p>
					{/if}

					<label class="branding-domains__row">
						<input
							type="radio"
							name="branding-domain-share"
							checked={domains.shareSelected}
							disabled={domainBusy}
							onchange={() => void onShare()}
						/>
						<span class="branding-domains__copy">
							<span class="branding-domains__host">{t('branding_domain_share')}</span>
							<span class="branding-domains__meta">{t('branding_domain_share_hint')}</span>
						</span>
					</label>

					{#if domains.domains.length === 0 && !domains.error}
						<p class="branding-domains__hint">{t('branding_domain_empty')}</p>
					{:else}
						<ul class="branding-domains__list">
							{#each domains.domains as domain (domain.id)}
								<li class="branding-domains__row">
									<label class="branding-domains__choice">
										<input
											type="checkbox"
											checked={domain.selected}
											disabled={domainBusy || !domain.usable}
											onchange={(event) =>
												void onToggle(domain.id, domain.hostname, event.currentTarget.checked)}
										/>
										<span class="branding-domains__copy">
											<span class="branding-domains__host">{domain.hostname}</span>
											<span class="branding-domains__meta">
												{domain.status}{#if domain.meta} · {domain.meta}{/if}
											</span>
										</span>
									</label>
									<label
										class="branding-domains__primary"
										class:is-disabled={!domain.selected || domain.apex}
										title={domain.apex ? t('branding_domain_apex') : t('branding_domain_set_primary')}
									>
										<input
											type="radio"
											name="branding-domain-primary"
											checked={domain.primary}
											disabled={domainBusy || !domain.selected || domain.apex}
											onchange={() => void onPrimary(domain.id)}
										/>
										{#if domain.primary}
											<span>{t('branding_domain_primary')}</span>
										{/if}
									</label>
								</li>
							{/each}
						</ul>
					{/if}

					{#if domains.pendingPublish}
						<p class="branding-domains__hint branding-domains__hint--accent">
							{t('branding_domain_pending')}
						</p>
					{/if}
				{/if}
			</SettingsSection>
		</div>
	</ManagePanel>
{/if}

<style>
	.branding-domains {
		margin-top: 1.5rem;
	}

	.branding-domains__list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.branding-domains__row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 0.85rem;
		padding: 0.7rem 0.8rem;
		border: 1px solid var(--mdf-border);
		border-radius: 0.7rem;
		background: var(--mdf-surface);
	}

	.branding-domains__choice,
	.branding-domains__primary {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		min-width: 0;
	}

	.branding-domains__choice {
		flex: 1 1 auto;
	}

	.branding-domains__copy {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		min-width: 0;
	}

	.branding-domains__host {
		color: var(--mdf-foreground);
		font-size: 0.875rem;
		overflow-wrap: anywhere;
	}

	.branding-domains__meta,
	.branding-domains__hint {
		color: var(--mdf-muted-foreground);
		font-size: 0.75rem;
	}

	.branding-domains__hint {
		margin: 0;
	}

	.branding-domains__hint--warn,
	.branding-domains__hint--accent {
		color: var(--mdf-foreground);
	}

	.branding-domains__primary {
		color: var(--mdf-muted-foreground);
		font-size: 0.75rem;
	}

	.branding-domains__primary.is-disabled {
		opacity: 0.5;
	}
</style>

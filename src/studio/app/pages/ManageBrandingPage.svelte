<script lang="ts">
	import { ManagePanel } from '@mdfriday/ui/manage-panel';
	import {
		ManageBranding,
		type ManageBrandingValue
	} from '@mdfriday/ui/manage-branding';
	import { SettingsSection } from '@mdfriday/ui/settings-section';
	import { SettingsCard } from '@mdfriday/ui/settings-card';
	import { Button } from '@mdfriday/ui/button';
	import type { ImageSearchItem } from '@mdfriday/ui/image-search-dialog';
	import type { NavLinkItem } from '@mdfriday/ui/sortable-nav-links';
	import type { AddDomainResult } from '@mdfriday/ui/add-domain-flow';
	import type FridayPlugin from '../../../main';
	import type { StudioAppItem } from '../adapters/projects';
	import {
		loadStudioBranding,
		resolveStudioBrandSrc,
		saveStudioBadge,
		saveStudioBranding
	} from '../adapters/branding';
	import {
		loadCachedStudioBrandingDomains,
		loadStudioBrandingDomains,
		saveStudioBrandingDomains,
		selectStudioShareFallback,
		type StudioBrandingDomain,
		type StudioBrandingDomains
	} from '../adapters/branding-domains';
	import AddDomainPage from './AddDomainPage.svelte';
	import { Notice } from 'obsidian';
	import { manageOperations, workspacePath } from '../adapters/manage-data';
	import { studioT } from '../i18n';
	import { canRemoveBranding } from '../../../settings/domains/domain-view';
	import { confirmMoveDomain } from '../../../settings/domains/move-domain-modal';
	import type { ObsidianMoveImpact } from '@mdfriday/core';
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
	let showBadge = $state(true);
	let badgeBusy = $state(false);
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
		showBadge = branding.showBadge;
	}

	async function reloadDomains() {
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
			showBadge = branding.showBadge;
		});
		let domainsRefreshed = false;
		void loadCachedStudioBrandingDomains(plugin, projectName).then((cached) => {
			if (cancelled || id !== appId || domainsRefreshed || cached.loading) return;
			domains = cached;
		});
		void loadStudioBrandingDomains(plugin, projectName).then((next) => {
			if (cancelled || id !== appId) return;
			domainsRefreshed = true;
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

	let domainMode = $state<'view' | 'edit'>('view');
	let draftDomainIds = $state<string[]>([]);
	let draftPrimaryId = $state<string | null>(null);
	let draftMoveIds = $state<string[]>([]);

	const viewDomains = $derived(domains.domains.filter((domain) => domain.selected));

	function beginDomainEdit() {
		draftDomainIds = domains.domains.filter((domain) => domain.selected).map((domain) => domain.id);
		draftPrimaryId = domains.domains.find((domain) => domain.primary)?.id ?? null;
		draftMoveIds = domains.domains.filter((domain) => domain.moveAllowed).map((domain) => domain.id);
	}

	function cancelDomainEdit() {
		beginDomainEdit();
	}

	function chooseShare() {
		draftDomainIds = [];
		draftPrimaryId = null;
	}

	function moveImpact(domain: StudioBrandingDomain): ObsidianMoveImpact {
		const others = domains.domains.filter(
			(item) => item.id !== domain.id && item.boundProjectId && item.boundProjectId === domain.boundProjectId
		);
		const remaining = others.map((item) => ({
			id: item.id,
			hostname: item.hostname,
			isPrimary: item.isPrimaryOnBoundProject,
			attachedAt: null
		}));
		const siteGoesOffline = remaining.length === 0;
		const nextPrimary = domain.isPrimaryOnBoundProject
			? (remaining.find((item) => item.isPrimary) ?? remaining[0] ?? null)
			: null;
		return {
			case: siteGoesOffline ? 'A' : domain.isPrimaryOnBoundProject ? 'B' : 'C',
			fromProject: {
				id: domain.boundProjectId,
				title: domain.boundProjectTitle,
				url: domain.boundProjectUrl,
				otherVault: false
			},
			wasPrimary: domain.isPrimaryOnBoundProject,
			remainingDomains: remaining,
			nextPrimary,
			siteGoesOffline,
			sellsOrProtects: false,
			notices: ['readers_redirected'],
			suggestsRepublish: siteGoesOffline || domain.isPrimaryOnBoundProject
		};
	}

	async function toggleDraftDomain(domain: StudioBrandingDomain, on: boolean) {
		if (!on) {
			draftDomainIds = draftDomainIds.filter((id) => id !== domain.id);
			draftMoveIds = draftMoveIds.filter((id) => id !== domain.id);
			if (draftPrimaryId === domain.id) {
				draftPrimaryId = draftDomainIds.find((id) => !domains.domains.find((item) => item.id === id)?.apex) ?? draftDomainIds[0] ?? null;
			}
			return;
		}
		if (domain.boundElsewhere && !draftMoveIds.includes(domain.id) && !domain.selected) {
			const confirmed = await confirmMoveDomain(plugin, domain.hostname, moveImpact(domain));
			if (!confirmed) {
				draftDomainIds = [...draftDomainIds];
				return;
			}
			draftMoveIds = [...draftMoveIds, domain.id];
		}
		if (!draftDomainIds.includes(domain.id)) draftDomainIds = [...draftDomainIds, domain.id];
		if (!draftPrimaryId && !domain.apex) draftPrimaryId = domain.id;
	}

	function chooseDraftPrimary(domainId: string) {
		if (!draftDomainIds.includes(domainId)) return;
		draftPrimaryId = domainId;
	}

	async function saveDomainEdit(): Promise<boolean> {
		if (domainBusy) return false;
		domainBusy = true;
		try {
			const ok = await saveStudioBrandingDomains(plugin, app.name, {
				domainIds: draftDomainIds,
				primaryDomainId: draftPrimaryId,
				allowMoveFrom: draftMoveIds
			});
			if (!ok) return false;
			const cached = await loadCachedStudioBrandingDomains(plugin, app.name);
			if (!cached.loading) {
				domains = cached;
			} else {
				const selected = new Set(draftDomainIds);
				const primaryId =
					draftPrimaryId && selected.has(draftPrimaryId) ? draftPrimaryId : (draftDomainIds[0] ?? null);
				domains = {
					...domains,
					shareSelected: selected.size === 0,
					domains: domains.domains.map((domain) => ({
						...domain,
						selected: selected.has(domain.id),
						primary: selected.has(domain.id) && primaryId === domain.id,
						moveAllowed: selected.has(domain.id) && draftMoveIds.includes(domain.id)
					}))
				};
			}
			return true;
		} finally {
			domainBusy = false;
		}
	}

	async function chooseShareFallback(input: HTMLInputElement) {
		domainBusy = true;
		const ok = await selectStudioShareFallback(plugin, app.name);
		domainBusy = false;
		if (!ok) {
			input.checked = false;
			return;
		}
		domains = { ...domains, shareSelected: true, pendingPublish: true };
	}

	async function onDomainAdded(result: AddDomainResult) {
		addingDomain = false;
		await manageOperations(plugin)?.invalidateDomains(workspacePath(plugin));
		await reloadDomains();
		const host = result.hostname.trim().toLowerCase();
		const added = domains.domains.find((domain) => domain.hostname.toLowerCase() === host);
		if (!added) return;
		if (!added.usable) {
			new Notice(studioT(plugin, 'branding_domain_pending_ready', { host: added.hostname }));
			return;
		}
		if (domainMode !== 'edit') {
			beginDomainEdit();
			domainMode = 'edit';
		}
		await toggleDraftDomain(added, true);
	}
</script>

{#if addingDomain}
	<ManagePanel
		title={t('branding_domain_add')}
		showIntro={false}
		showSearch={false}
		breadcrumbs={[
			{ label: t('manage'), onclick: onBackToHub },
			{ label: t('manage_branding'), onclick: () => (addingDomain = false) },
			{ label: t('branding_domain_add') }
		]}
		closeLabel={t('manage_close')}
		searchPlaceholder={t('manage_search')}
		{onClose}
	>
		<AddDomainPage
			{plugin}
			{i18nTick}
			lockedPurpose="website"
			backLabel={t('branding_domain_back')}
			onBack={() => (addingDomain = false)}
			onComplete={(result) => void onDomainAdded(result)}
		/>
	</ManagePanel>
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

		<div class="branding-badge">
			<SettingsSection gap="0.75rem">
				<SettingsCard title={t('branding_badge_title')}>
					{#if canRemoveBranding(plugin)}
						<label class="branding-badge__row">
							<input
								type="checkbox"
								checked={!showBadge}
								disabled={badgeBusy}
								onchange={async (event) => {
									const hide = (event.currentTarget as HTMLInputElement).checked;
									badgeBusy = true;
									const ok = await saveStudioBadge(plugin, app.name, !hide);
									badgeBusy = false;
									if (ok) showBadge = !hide;
								}}
							/>
							<span>{t('branding_badge_hide')}</span>
						</label>
					{:else}
						<p class="branding-domains__hint">{t('branding_badge_locked')}</p>
					{/if}
				</SettingsCard>
			</SettingsSection>
		</div>

		<div class="branding-domains">
			<SettingsSection gap="0.75rem">
				{#snippet headerEnd()}
					{#if domains.allowed}
						<Button size="sm" variant="secondary" onclick={() => (addingDomain = true)}>
							{t('branding_domain_add')}
						</Button>
					{/if}
				{/snippet}

				{#if !domains.allowed && domains.fallback}
					<section class="branding-domains__fallback">
						<h3 class="branding-domains__title">{t('branding_domain_section')}</h3>
						<div class="branding-domains__view">
							{#if !domains.shareSelected}
								<p class="branding-domains__hint branding-domains__hint--warn" role="status">
									{domains.fallback.message}
									{t('domain_fallback_kept')}
								</p>
							{:else}
								<p class="branding-domains__hint">{domains.lockedHint}</p>
							{/if}
							<label class="branding-domains__row">
								<input
									type="radio"
									name="branding-domain-fallback"
									checked={domains.shareSelected}
									disabled={domainBusy}
									onchange={(event) => void chooseShareFallback(event.currentTarget)}
								/>
								<span class="branding-domains__copy">
									<span class="branding-domains__host">{t('branding_domain_share')}</span>
									<span class="branding-domains__meta">
										{domains.fallback.shareUrl || t('branding_domain_share_hint')}
									</span>
								</span>
							</label>
							{#if domains.pendingPublish}
								<p class="branding-domains__hint branding-domains__hint--accent">
									{t('branding_domain_pending')}
								</p>
							{/if}
						</div>
					</section>
				{:else if !domains.allowed}
					<p class="branding-domains__hint">{domains.lockedHint || t('branding_domain_locked')}</p>
				{:else if domains.loading}
					<p class="branding-domains__hint">{t('manage_loading')}</p>
				{:else}
					<SettingsCard
						title={t('branding_domain_section')}
						description={t('branding_domain_desc')}
						editLabel={t('manage_edit_settings')}
						saveLabel={t('save')}
						savingLabel={t('manage_saving')}
						cancelLabel={t('cancel')}
						saving={domainBusy}
						bind:mode={domainMode}
						onEdit={beginDomainEdit}
						onSave={saveDomainEdit}
						onCancel={cancelDomainEdit}
					>
						{#snippet view()}
							<div class="branding-domains__view">
								{#if domains.error}
									<p class="branding-domains__hint branding-domains__hint--warn">{domains.error}</p>
								{/if}
								{#if domains.shareSelected || viewDomains.length === 0}
									<div class="branding-domains__row">
										<span class="branding-domains__copy">
											<span class="branding-domains__host">{t('branding_domain_share')}</span>
											<span class="branding-domains__meta">{t('branding_domain_share_hint')}</span>
										</span>
									</div>
								{:else}
									<ul class="branding-domains__list">
										{#each viewDomains as domain (domain.id)}
											<li class="branding-domains__row">
												<span class="branding-domains__copy">
													<span class="branding-domains__host">{domain.hostname}</span>
													<span class="branding-domains__meta">
														{domain.status}{#if domain.meta} · {domain.meta}{/if}
													</span>
												</span>
												{#if domain.primary}
													<span class="branding-domains__primary">{t('branding_domain_primary')}</span>
												{/if}
											</li>
										{/each}
									</ul>
								{/if}
								{#if domains.pendingPublish}
									<p class="branding-domains__hint branding-domains__hint--accent">
										{t('branding_domain_pending')}
									</p>
								{/if}
							</div>
						{/snippet}

						{#snippet edit()}
							<div class="branding-domains__view">
								{#if domains.error}
									<p class="branding-domains__hint branding-domains__hint--warn">{domains.error}</p>
								{/if}

								<label class="branding-domains__row">
									<input
										type="radio"
										name="branding-domain-share"
										checked={draftDomainIds.length === 0}
										disabled={domainBusy}
										onchange={chooseShare}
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
											{@const checked = draftDomainIds.includes(domain.id)}
											<li class="branding-domains__row">
												<label class="branding-domains__choice">
													<input
														type="checkbox"
														{checked}
														disabled={domainBusy || !domain.usable}
														onchange={(event) =>
															void toggleDraftDomain(domain, event.currentTarget.checked)}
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
													class:is-disabled={!checked || domain.apex}
													title={domain.apex ? t('branding_domain_apex') : t('branding_domain_set_primary')}
												>
													<input
														type="radio"
														name="branding-domain-primary"
														checked={draftPrimaryId === domain.id}
														disabled={domainBusy || !checked || domain.apex}
														onchange={() => chooseDraftPrimary(domain.id)}
													/>
													{#if draftPrimaryId === domain.id}
														<span>{t('branding_domain_primary')}</span>
													{/if}
												</label>
											</li>
										{/each}
									</ul>
								{/if}
							</div>
						{/snippet}
					</SettingsCard>
				{/if}
			</SettingsSection>
		</div>
	</ManagePanel>
{/if}

<style>
	.branding-domains {
		margin-top: 1.5rem;
	}

	.branding-domains__fallback {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		padding: 1rem;
		border: 1px solid var(--mdf-border);
		border-radius: 0.75rem;
		background: var(--mdf-background);
	}

	.branding-domains__title {
		margin: 0;
		font-size: 0.9375rem;
		font-weight: 600;
		color: var(--mdf-foreground);
	}

	.branding-domains__view {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.branding-domains__list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.branding-badge {
		margin-top: 1.25rem;
	}

	.branding-badge__row {
		display: flex;
		align-items: center;
		gap: 0.55rem;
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

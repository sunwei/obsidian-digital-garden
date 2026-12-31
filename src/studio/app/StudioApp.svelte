<script lang="ts">
	import { onMount } from 'svelte';
	import { MdfUI } from '@mdfriday/ui/root';
	import {
		StudioTopbar,
		type StudioTopbarAuth,
		type StudioTopbarBusinessNav,
		type StudioTopbarNav
	} from '@mdfriday/ui/studio-topbar';
	import type { ProfileAppearance } from '@mdfriday/ui/profile-menu';
	import type { DomainRow } from '@mdfriday/ui/domain-table';
	import type FridayPlugin from '../../main';
	import { STUDIO_NAVBAR_LOGO_SVG } from '../navbar-logo';
	import AppsHomePage from './pages/AppsHomePage.svelte';
	import DomainsHomePage from './pages/DomainsHomePage.svelte';
	import UsageBillingPage from './pages/UsageBillingPage.svelte';
	import AddDomainPage from './pages/AddDomainPage.svelte';
	import AudienceHomePage from './pages/AudienceHomePage.svelte';
	import AudiencePersonPage from './pages/AudiencePersonPage.svelte';
	import CampaignsHomePage from './pages/CampaignsHomePage.svelte';
	import CampaignComposerPage from './pages/CampaignComposerPage.svelte';
	import StoreHomePage from './pages/StoreHomePage.svelte';
	import CreateProductPage from './pages/CreateProductPage.svelte';
	import AccessHomePage from './pages/AccessHomePage.svelte';
	import GrantAccessPage from './pages/GrantAccessPage.svelte';
	import AgentAppPage from './pages/AgentAppPage.svelte';
	import { listStudioApps, type StudioAppItem } from './adapters/projects';
	import { setStudioProjectFavorite } from './adapters/project-state';
	import { captureStudioSitePreview } from './adapters/capture-site-preview';
	import { changeStudioDomain, listStudioDomains } from './adapters/domains';
	import { studioT } from './i18n';
	import PlanBanner from './PlanBanner.svelte';
	import { requiredPlan, type GatedArea } from '../../services/plan-status';
	import { studioApi } from './adapters/studio-api';
	import type { ProfileMenuGroupSpec } from '@mdfriday/ui/profile-menu';

	interface Props {
		plugin: FridayPlugin;
	}

	let { plugin }: Props = $props();

	type DomainsView = 'list' | 'add';
	type AudienceView = { name: 'list' } | { name: 'person'; personId: string };
	type CampaignsView = { name: 'list' } | { name: 'compose' };
	type StoreView = { name: 'list' } | { name: 'create' };
	type AccessView = { name: 'list' } | { name: 'grant' };

	function isBusinessNav(key: StudioTopbarNav): key is StudioTopbarBusinessNav {
		return key === 'audience' || key === 'campaigns' || key === 'store' || key === 'access';
	}

	let nav = $state<StudioTopbarNav>('apps');
	let billingOpen = $state(false);
	let billingRefresh = $state(0);
	let billingAddon = $state(false);
	let accountTick = $state(0);
	let lastAccountCheck = Date.now();
	let pendingBillingReturn = $state(false);
	let domainSlots = $state({ used: 0, max: 0 });
	let domainsView = $state<DomainsView>('list');
	let audienceView = $state<AudienceView>({ name: 'list' });
	let campaignsView = $state<CampaignsView>({ name: 'list' });
	let storeView = $state<StoreView>({ name: 'list' });
	let accessView = $state<AccessView>({ name: 'list' });
	let appearance = $state<ProfileAppearance>('system');
	let apps = $state<StudioAppItem[]>([]);
	let appsLoading = $state(true);
	let domains = $state<DomainRow[]>([]);
	let domainsLoading = $state(false);
	let domainActionBusy = $state(false);
	let domainsLoaded = $state(false);
	let activeAppId = $state<string | null>(null);
	let autoPreviewId = $state<string | null>(null);
	let autoPreviewToken = $state(0);
	let autoPublishId = $state<string | null>(null);
	const activeApp = $derived(apps.find((item) => item.id === activeAppId) ?? null);
	let authStatus = $state<StudioTopbarAuth>('guest');
	let userEmail = $state('');
	let userName = $state('Guest');
	let userInitials = $state('G');
	let claimPollTimer: ReturnType<typeof setInterval> | null = null;
	let claimPollUntil = 0;
	let i18nTick = $state(0);
	const t = $derived.by(() => {
		void i18nTick;
		return (key: string, params?: Record<string, string | number>) => studioT(plugin, key, params);
	});
	const topbarCopy = $derived({
		apps: t('nav_apps'),
		domains: t('nav_domains'),
		business: t('nav_business'),
		audience: t('nav_audience'),
		campaigns: t('nav_campaigns'),
		store: t('nav_store'),
		access: t('nav_access'),
		primaryNav: t('nav_primary'),
		activity: t('nav_activity'),
		search: t('nav_search'),
		login: t('nav_login'),
		upgrade: t('nav_upgrade'),
		profile: t('nav_profile'),
		brandHome: t('nav_brand_home')
	});
	const profileCopy = $derived({
		theme: t('theme'),
		system: t('theme_system'),
		light: t('theme_light'),
		dark: t('theme_dark'),
		appearance: t('theme_appearance'),
		menu: t('menu'),
		more: t('menu_more'),
		session: t('menu_session'),
		logout: t('logout'),
		userSettings: t('user_settings'),
		teamSettings: t('team_settings'),
		billing: t('billing'),
		keyboardShortcuts: t('keyboard_shortcuts'),
		gettingStarted: t('getting_started'),
		news: t('news'),
		docs: t('docs'),
		support: t('support')
	});

	function initialsFrom(name: string): string {
		return (
			(name || 'G')
				.split(/\s+/)
				.map((p) => p[0])
				.join('')
				.slice(0, 2)
				.toUpperCase() || 'G'
		);
	}

	const gatedArea = $derived.by((): GatedArea | null => {
		if (billingOpen) return null;
		if (nav === 'domains') return domainsView === 'list' ? 'domains' : null;
		if (nav === 'audience' || nav === 'campaigns' || nav === 'store' || nav === 'access') return nav;
		return null;
	});

	/** Run a create action, or send the user to sign in / upgrade first. */
	function gated(area: GatedArea, run: () => void) {
		if (authStatus !== 'authenticated') {
			void handleLogin();
			return;
		}
		const needed = requiredPlan(area, plugin.settings.mdfKeyPlan, plugin.settings.mdfQuotaFeatures);
		if (needed) void handleUpgrade(needed);
		else run();
	}

	async function recheckAccount(force = false) {
		const mgr = plugin.projectServiceManager;
		if (!mgr || !plugin.settings.mdfKey || plugin.settings.mdfAccountSignedOut) return;
		const status = plugin.settings.mdfPlanStatus;
		const expired = !!status?.trialActive && !!status.trialEndsAt && status.trialEndsAt <= Date.now();
		if (!force && !expired && Date.now() - lastAccountCheck < 10 * 60_000) return;
		lastAccountCheck = Date.now();
		const before = plugin.settings.mdfKeyPlan;
		await mgr.refreshCloudflareAccount();
		syncAuthFromPlugin();
		if (before !== plugin.settings.mdfKeyPlan) {
			billingRefresh += 1;
			await refreshCurrentPage();
		}
	}

	function syncAuthFromPlugin() {
		accountTick += 1;
		const signedIn = Boolean(
			plugin.settings.mdfKey &&
				plugin.settings.mdfKeyKind === 'user' &&
				!plugin.settings.mdfAccountSignedOut
		);
		authStatus = signedIn ? 'authenticated' : 'guest';
		if (signedIn) {
			userEmail = plugin.settings.mdfAccountEmail || '';
			userName = plugin.settings.storeProfile.displayName || userEmail || t('user');
			userInitials = initialsFrom(userName);
			return;
		}
		userEmail = '';
		userName = t('guest');
		userInitials = 'G';
	}

	async function ensureGuestSession() {
		const mgr = plugin.projectServiceManager;
		if (!mgr) return;
		await mgr.ensureMdfKey();
		if (plugin.settings.mdfKey && !plugin.settings.mdfAccountSignedOut) {
			await mgr.refreshCloudflareAccount();
		}
		syncAuthFromPlugin();
	}

	function sameApp(a: StudioAppItem, b: StudioAppItem): boolean {
		return (
			a.id === b.id &&
			a.name === b.name &&
			a.url === b.url &&
			a.path === b.path &&
			a.siteUrl === b.siteUrl &&
			a.published === b.published &&
			a.previewSrc === b.previewSrc &&
			a.status === b.status
		);
	}

	async function refreshApps(options?: { silent?: boolean }) {
		if (!options?.silent) appsLoading = true;
		const applyApps = (next: StudioAppItem[]) => {
			const prevById = new Map(apps.map((item) => [item.id, item]));
			apps = next.map((item) => {
				const prev = prevById.get(item.id);
				if (!prev) return item;
				const merged = {
					...item,
					previewSrc:
						prev.previewSrc && prev.siteUrl === item.siteUrl ? prev.previewSrc : item.previewSrc
				};
				return sameApp(prev, merged) && prev.favorited === merged.favorited ? prev : merged;
			});
		};
		applyApps(await listStudioApps(plugin, { cachedOnly: true }));
		appsLoading = false;
		applyApps(await listStudioApps(plugin));
		void fillAppPreviews();
	}

	async function fillAppPreviews() {
		for (const item of apps) {
			if (!item.siteUrl || item.previewSrc) continue;
			const previewSrc = await captureStudioSitePreview(item.siteUrl);
			if (!previewSrc) continue;
			apps = apps.map((app) =>
				app.id === item.id && app.siteUrl === item.siteUrl ? { ...app, previewSrc } : app
			);
		}
	}

	async function refreshDomains() {
		domainsLoading = true;
		domains = await listStudioDomains(plugin);
		const listed = await studioApi(plugin, 'GET', '/v1/domains');
		const quota = listed.json && typeof listed.json.quota === 'object' && listed.json.quota
			? (listed.json.quota as { used?: number; max?: number })
			: null;
		domainSlots = {
			used: typeof quota?.used === 'number' ? quota.used : 0,
			max: typeof quota?.max === 'number' ? quota.max : 0,
		};
		domainsLoading = false;
		domainsLoaded = true;
	}

	async function changeDomain(action: 'unbind' | 'delete', domainId: string) {
		if (domainActionBusy) return;
		domainActionBusy = true;
		try {
			if (!(await changeStudioDomain(plugin, action, domainId))) return;
			await refreshDomains();
			await refreshApps({ silent: true });
		} finally {
			domainActionBusy = false;
		}
	}

	async function refreshCurrentPage() {
		await refreshApps({ silent: true });
		if (nav === 'domains') await refreshDomains();
	}

	async function applyAccountUpdate() {
		stopClaimPoll();
		syncAuthFromPlugin();
		await refreshCurrentPage();
	}

	function stopClaimPoll() {
		if (claimPollTimer) {
			clearInterval(claimPollTimer);
			claimPollTimer = null;
		}
		claimPollUntil = 0;
	}

	function startClaimPoll() {
		stopClaimPoll();
		claimPollUntil = Date.now() + 3 * 60_000;
		claimPollTimer = setInterval(() => {
			void (async () => {
				if (Date.now() > claimPollUntil) {
					stopClaimPoll();
					return;
				}
				const mgr = plugin.projectServiceManager;
				if (mgr && plugin.settings.mdfKey) {
					await mgr.refreshCloudflareAccount();
				}
				syncAuthFromPlugin();
				// Upgrade returns through the protocol handler. Do not treat an
				// already signed-in plugin as a completed checkout.
				if (pendingBillingReturn) return;
				if (authStatus === 'authenticated') await applyAccountUpdate();
			})();
		}, 2500);
	}

	async function openAppWithPreview(request: { name: string; preview: boolean; publish?: boolean }) {
		await refreshApps({ silent: true });
		nav = 'apps';
		autoPreviewId = request.preview ? request.name : null;
		autoPublishId = request.publish ? request.name : null;
		autoPreviewToken += 1;
		activeAppId = request.name;
	}

	onMount(() => {
		plugin.studioComponent = {
			onAccountUpdated: () => applyAccountUpdate(),
			openBilling: () => openBillingAfterUpgrade(),
			openApp: (request) => openAppWithPreview(request)
		};
		const langRef = plugin.app.workspace.on('friday:language-changed', () => {
			i18nTick += 1;
			syncAuthFromPlugin();
		});
		const onFocus = () => void recheckAccount();
		window.addEventListener('focus', onFocus);
		const accountTimer = setInterval(onFocus, 5 * 60_000);
		nav = 'apps';
		activeAppId = null;
		void (async () => {
			await ensureGuestSession();
			await refreshApps();
			const pending = plugin.pendingStudioApp;
			if (pending) {
				plugin.pendingStudioApp = null;
				await openAppWithPreview(pending);
			}
		})();
		return () => {
			stopClaimPoll();
			window.removeEventListener('focus', onFocus);
			clearInterval(accountTimer);
			plugin.app.workspace.offref(langRef);
			if (plugin.studioComponent) {
				plugin.studioComponent = undefined;
			}
		};
	});

	function stub(action: string, detail?: unknown) {
		if (detail === undefined) console.log('[studio]', action);
		else console.log('[studio]', action, detail);
	}

	function navigate(key: StudioTopbarNav) {
		activeAppId = null;
		autoPreviewId = null;
		billingOpen = false;
		nav = key;
		void recheckAccount();
		if (key !== 'domains') domainsView = 'list';
		if (key !== 'audience') audienceView = { name: 'list' };
		if (key !== 'campaigns') campaignsView = { name: 'list' };
		if (key !== 'store') storeView = { name: 'list' };
		if (key !== 'access') accessView = { name: 'list' };
		if (key === 'domains' && !domainsLoaded && !domainsLoading) {
			void refreshDomains();
		}
		if (isBusinessNav(key)) stub('business-nav', key);
	}

	function openAddDomain() {
		domainsView = 'add';
		nav = 'domains';
	}

	function closeAddDomain() {
		domainsView = 'list';
		void refreshDomains();
	}

	function openApp(id: string) {
		autoPreviewId = null;
		activeAppId = id;
	}

	async function toggleFavorite(name: string) {
		const current = apps.find((item) => item.id === name);
		if (!current) return;
		const next = !current.favorited;
		apps = apps.map((item) => (item.id === name ? { ...item, favorited: next } : item));
		const result = await setStudioProjectFavorite(plugin, name, next);
		if (!result.ok) {
			apps = apps.map((item) => (item.id === name ? { ...item, favorited: current.favorited } : item));
			console.log('[studio]', 'favorite-failed', result.error);
		}
	}

	async function projectDisabled() {
		await refreshApps({ silent: true });
	}

	async function projectDeleted() {
		activeAppId = null;
		autoPreviewId = null;
		nav = 'apps';
		await refreshApps({ silent: true });
	}

	async function openCreatedApp(name: string) {
		await openAppWithPreview({ name, preview: true });
	}

	async function handleLogin() {
		await plugin.openAccountInBrowser({ purpose: 'claim', intent: 'claim' });
		startClaimPoll();
	}

	async function handleUpgrade(plan?: 'personal' | 'pro') {
		pendingBillingReturn = true;
		await plugin.openAccountInBrowser({
			purpose: 'upgrade',
			plan,
			returnTo: 'billing',
		});
		startClaimPoll();
	}

	function openBilling() {
		billingAddon = false;
		activeAppId = null;
		autoPreviewId = null;
		billingOpen = true;
		billingRefresh += 1;
	}

	async function openBillingAfterUpgrade() {
		pendingBillingReturn = false;
		stopClaimPoll();
		const mgr = plugin.projectServiceManager;
		if (mgr && plugin.settings.mdfKey) await mgr.refreshCloudflareAccount();
		syncAuthFromPlugin();
		openBilling();
		await refreshCurrentPage();
	}

	const signedInProfileGroups = $derived.by((): ProfileMenuGroupSpec[] | undefined => {
		if (authStatus !== 'authenticated') return undefined;
		return [
			{ id: 'settings', items: [{ id: 'user-settings' }, { id: 'billing' }] },
			{ id: 'resources', items: [{ id: 'docs' }, { id: 'support' }] }
		];
	});

	/** The billing page shows the price and billing period before checkout. */
	function addDomainSlot() {
		openBilling();
		billingAddon = true;
	}

	async function handleLogout() {
		stopClaimPoll();
		const mgr = plugin.projectServiceManager;
		if (mgr) await mgr.logoutCloudflareUser();
		else {
			plugin.settings.mdfAccountSignedOut = true;
			await plugin.saveSettings();
		}
		syncAuthFromPlugin();
		await refreshApps();
	}
</script>

<MdfUI theme="obsidian" class="studio-shell">
	{#if activeApp}
		{#key autoPreviewToken}
		<AgentAppPage
			{plugin}
			{i18nTick}
			app={activeApp}
			autoPreview={autoPreviewId === activeApp.id}
			autoPublish={autoPublishId === activeApp.id}
			onAutoPublishStarted={() => {
				autoPublishId = null;
			}}
			{apps}
			{authStatus}
			{userName}
			{userEmail}
			{userInitials}
			bind:appearance
			onBack={() => {
				activeAppId = null;
				autoPreviewId = null;
				nav = 'apps';
			}}
			onSelectProject={openApp}
			onToggleFavorite={(name) => void toggleFavorite(name)}
			onProjectDisabled={projectDisabled}
			onProjectDeleted={projectDeleted}
			onLogin={() => void handleLogin()}
			onLogout={() => void handleLogout()}
			onUpgrade={(plan) => void handleUpgrade(plan)}
			{accountTick}
			onUserSettings={() => plugin.openSettingsTab()}
			onBilling={openBilling}
			profileGroups={signedInProfileGroups}
			onAppearanceChange={(v) => stub('appearance', v)}
		/>
		{/key}
	{:else}
		<StudioTopbar
			brandSvg={STUDIO_NAVBAR_LOGO_SVG}
			activeNav={nav}
			{authStatus}
			{userName}
			{userEmail}
			{userInitials}
			copy={topbarCopy}
			{profileCopy}
			bind:appearance
			onBrandClick={() => navigate('apps')}
			onNavigate={navigate}
			onLogin={() => void handleLogin()}
			onLogout={() => void handleLogout()}
			onUserSettings={() => plugin.openSettingsTab()}
			onUpgrade={() => void handleUpgrade()}
			onBilling={openBilling}
			profileGroups={signedInProfileGroups}
		/>

		<PlanBanner
			{plugin}
			{i18nTick}
			{accountTick}
			signedIn={authStatus === 'authenticated'}
			hasPublished={apps.some((item) => item.published)}
			area={gatedArea}
			quiet={billingOpen}
			onLogin={() => void handleLogin()}
			onUpgrade={(plan) => void handleUpgrade(plan)}
			onBilling={openBilling}
		/>

		<main class="studio-main">
			{#if billingOpen}
				<UsageBillingPage
					{plugin}
					{i18nTick}
					signedIn={authStatus === 'authenticated'}
					refreshToken={billingRefresh}
					startWithAddon={billingAddon}
					onUpgrade={(plan) => void handleUpgrade(plan)}
					onChanged={() => void recheckAccount(true).then(() => refreshDomains())}
				/>
			{:else if nav === 'apps'}
				<AppsHomePage
					{plugin}
					{i18nTick}
					{apps}
					loading={appsLoading}
					onOpen={openApp}
					onCreated={openCreatedApp}
					onToggleFavorite={(name) => void toggleFavorite(name)}
				/>
			{:else if nav === 'domains' && domainsView === 'add'}
				<AddDomainPage
					{plugin}
					{i18nTick}
					onBack={closeAddDomain}
					onComplete={(result) => {
						stub('add-domain-done', result);
						closeAddDomain();
					}}
				/>
			{:else if nav === 'domains'}
				<DomainsHomePage
					{plugin}
					{i18nTick}
					{domains}
					usedSlots={domainSlots.used}
					maxSlots={domainSlots.max}
					canAddSlot={authStatus === 'authenticated' && accountTick >= 0 && !requiredPlan('domains', plugin.settings.mdfKeyPlan, plugin.settings.mdfQuotaFeatures)}
					onAddSlot={addDomainSlot}
					loading={domainsLoading || !domainsLoaded}
					onAdd={() => gated('domains', openAddDomain)}
					onSelect={(domain) => stub('open-domain', domain.name)}
					actionBusy={domainActionBusy}
					onUnbind={(domain) => void changeDomain('unbind', domain.id)}
					onDelete={(domain) => void changeDomain('delete', domain.id)}
				/>
			{:else if nav === 'audience' && audienceView.name === 'person'}
				<AudiencePersonPage
					{plugin}
					{i18nTick}
					personId={audienceView.personId}
					onBack={() => (audienceView = { name: 'list' })}
				/>
			{:else if nav === 'audience'}
				<AudienceHomePage
					{plugin}
					{i18nTick}
					onSelectPerson={(person) => {
						audienceView = { name: 'person', personId: person.id };
					}}
				/>
			{:else if nav === 'campaigns' && campaignsView.name === 'compose'}
				<CampaignComposerPage
					{plugin}
					{i18nTick}
					onBack={() => (campaignsView = { name: 'list' })}
					onComplete={() => stub('campaign-sent')}
				/>
			{:else if nav === 'campaigns'}
				<CampaignsHomePage
					{plugin}
					{i18nTick}
					onNew={() => gated('campaigns', () => (campaignsView = { name: 'compose' }))}
					onSelect={(campaign) => stub('open-campaign', campaign.id)}
				/>
			{:else if nav === 'store' && storeView.name === 'create'}
				<CreateProductPage
					{plugin}
					{i18nTick}
					onBack={() => (storeView = { name: 'list' })}
					onPublished={(productId) => stub('product-published', productId)}
				/>
			{:else if nav === 'store'}
				<StoreHomePage {plugin} {i18nTick} onNew={() => gated('store', () => (storeView = { name: 'create' }))} />
			{:else if nav === 'access' && accessView.name === 'grant'}
				<GrantAccessPage
					{plugin}
					{i18nTick}
					onBack={() => (accessView = { name: 'list' })}
					onCreated={(result) => stub('access-key-created', result.keyId)}
				/>
			{:else if nav === 'access'}
				<AccessHomePage
					{plugin}
					{i18nTick}
					onGrantAccess={() => gated('access', () => (accessView = { name: 'grant' }))}
				/>
			{:else if isBusinessNav(nav)}
				<section class="studio-placeholder" aria-label={t(`nav_${nav}`)}>
					<h1 class="studio-placeholder__title">{t(`nav_${nav}`)}</h1>
					<p class="studio-placeholder__desc">{t('coming_soon')}</p>
				</section>
			{/if}
		</main>
	{/if}
</MdfUI>

<style>
	:global(.studio-shell) {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
		background: var(--mdf-background);
		color: var(--mdf-foreground);
	}

	.studio-main {
		flex: 1;
		width: 100%;
		max-width: 72rem;
		margin-inline: auto;
		min-height: 0;
		overflow: auto;
		padding: 2rem 1.25rem 3.5rem;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
	}

	.studio-placeholder__title {
		margin: 0 0 0.45rem;
		font-size: 1.75rem;
		font-weight: 600;
		letter-spacing: -0.03em;
	}

	.studio-placeholder__desc {
		margin: 0;
		font-size: 0.9375rem;
		color: var(--mdf-muted-foreground);
	}

	@media (min-width: 640px) {
		.studio-main {
			padding-inline: 1.5rem;
			padding-top: 2.5rem;
		}
	}

	@media (min-width: 1024px) {
		.studio-main {
			padding-inline: 2rem;
			padding-top: 3rem;
		}
	}
</style>

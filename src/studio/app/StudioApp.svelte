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
	import AppsHomePage from './pages/AppsHomePage.svelte';
	import DomainsHomePage from './pages/DomainsHomePage.svelte';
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
	import { listStudioDomains } from './adapters/domains';
	import { studioT } from './i18n';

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
	let domainsLoaded = $state(false);
	let activeAppId = $state<string | null>(null);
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

	function syncAuthFromPlugin() {
		const signedIn = Boolean(plugin.settings.mdfKey && plugin.settings.mdfKeyKind === 'user');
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
		if (plugin.settings.mdfKey) {
			await mgr.refreshCloudflareAccount();
		}
		syncAuthFromPlugin();
	}

	function sameApp(a: StudioAppItem, b: StudioAppItem): boolean {
		return (
			a.id === b.id &&
			a.name === b.name &&
			a.url === b.url &&
			a.published === b.published &&
			a.previewSrc === b.previewSrc &&
			a.status === b.status
		);
	}

	async function refreshApps(options?: { silent?: boolean }) {
		if (!options?.silent) appsLoading = true;
		const next = await listStudioApps(plugin);
		const prevById = new Map(apps.map((item) => [item.id, item]));
		apps = next.map((item) => {
			const prev = prevById.get(item.id);
			if (!prev) return item;
			const merged = { ...item, favorited: prev.favorited };
			return sameApp(prev, merged) && prev.favorited === merged.favorited ? prev : merged;
		});
		appsLoading = false;
	}

	async function refreshDomains() {
		domainsLoading = true;
		domains = await listStudioDomains(plugin);
		domainsLoading = false;
		domainsLoaded = true;
	}

	async function syncFromHost() {
		const mgr = plugin.projectServiceManager;
		if (mgr && plugin.settings.mdfKey) {
			await mgr.refreshCloudflareAccount();
		} else {
			await ensureGuestSession();
		}
		syncAuthFromPlugin();
		await refreshApps({ silent: true });
		if (nav === 'domains') await refreshDomains();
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
				await syncFromHost();
				if (authStatus === 'authenticated') stopClaimPoll();
			})();
		}, 2500);
	}

	onMount(() => {
		plugin.studioComponent = {
			onAccountUpdated: () => syncFromHost()
		};
		const onFocus = () => {
			void syncFromHost();
		};
		window.addEventListener('focus', onFocus);
		const langRef = plugin.app.workspace.on('friday:language-changed', () => {
			i18nTick += 1;
			syncAuthFromPlugin();
		});
		void (async () => {
			await ensureGuestSession();
			await refreshApps();
		})();
		return () => {
			stopClaimPoll();
			window.removeEventListener('focus', onFocus);
			plugin.app.workspace.offref(langRef);
			if (plugin.studioComponent?.onAccountUpdated) {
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
		nav = key;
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
		activeAppId = id;
	}

	async function handleLogin() {
		await plugin.openAccountInBrowser({ intent: 'claim' });
		startClaimPoll();
	}

	async function handleUpgrade() {
		await plugin.openAccountInBrowser({ intent: 'upgrade' });
		startClaimPoll();
	}

	async function handleLogout() {
		stopClaimPoll();
		const mgr = plugin.projectServiceManager;
		if (mgr) await mgr.logoutCloudflareUser();
		else {
			plugin.clearMdfKey('logout');
			await plugin.saveSettings();
		}
		await ensureGuestSession();
		await refreshApps();
	}
</script>

<MdfUI theme="obsidian" class="studio-shell">
	{#if activeApp}
		<AgentAppPage
			{plugin}
			{i18nTick}
			app={activeApp}
			{apps}
			{authStatus}
			{userName}
			{userEmail}
			{userInitials}
			bind:appearance
			onBack={() => {
				activeAppId = null;
				nav = 'apps';
			}}
			onSelectProject={openApp}
			onToggleFavorite={(id) => {
				apps = apps.map((a) => (a.id === id ? { ...a, favorited: !a.favorited } : a));
			}}
			onLogin={() => void handleLogin()}
			onLogout={() => void handleLogout()}
			onUpgrade={() => void handleUpgrade()}
			onUserSettings={() => plugin.openSettingsTab()}
			onAppearanceChange={(v) => stub('appearance', v)}
		/>
	{:else}
		<StudioTopbar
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
		/>

		<main class="studio-main">
			{#if nav === 'apps'}
				<AppsHomePage
					{plugin}
					{i18nTick}
					{apps}
					loading={appsLoading}
					onFavorite={(id) => {
						apps = apps.map((a) => (a.id === id ? { ...a, favorited: !a.favorited } : a));
					}}
					onOpen={openApp}
					onNewVersion={(id) => stub('new-version', id)}
					onCreated={() => void refreshApps()}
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
					loading={domainsLoading || !domainsLoaded}
					onAdd={openAddDomain}
					onSelect={(domain) => stub('open-domain', domain.name)}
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
					onNew={() => (campaignsView = { name: 'compose' })}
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
				<StoreHomePage {plugin} {i18nTick} onNew={() => (storeView = { name: 'create' })} />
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
					onGrantAccess={() => (accessView = { name: 'grant' })}
					onKeyAction={(action, key) => stub('key-action', { action, keyId: key.id })}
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

<script lang="ts">
	import { StudioTopbar, type StudioTopbarAuth } from '@mdfriday/ui/studio-topbar';
	import type { ProfileAppearance } from '@mdfriday/ui/profile-menu';
	import { ProjectSwitcher } from '@mdfriday/ui/project-switcher';
	import { AgentChromeTabs } from '@mdfriday/ui/agent-chrome-tabs';
	import { PublishActionButton } from '@mdfriday/ui/publish-action-button';
	import { WorkspaceSplit } from '@mdfriday/ui/workspace-split';
	import { LiveSiteCard } from '@mdfriday/ui/live-site-card';
	import { BuildProgress } from '@mdfriday/ui/build-progress';
	import { DeployPreviewPanel } from '@mdfriday/ui/deploy-preview-panel';
	import type FridayPlugin from '../../../main';
	import ManageHubPage from './ManageHubPage.svelte';
	import ManageBrandingPage from './ManageBrandingPage.svelte';
	import ManageThemePage from './ManageThemePage.svelte';
	import ManageFormsPage from './ManageFormsPage.svelte';
	import ManageResourcesPage from './ManageResourcesPage.svelte';
	import ManageAccessPage from './ManageAccessPage.svelte';
	import ManageStorePage from './ManageStorePage.svelte';
	import InsightsPage from './InsightsPage.svelte';
	import type { ManageHubCardId } from '@mdfriday/ui/manage-hub';
	import type { StudioAppItem } from '../adapters/projects';
	import { studioT } from '../i18n';
	import { buildProgressCopy, deployPreviewPanelCopy, workspaceSplitCopy } from '../copy';
	import {
		loadStudioProjectContext,
		noticeStudioError,
		runStudioPreview,
		runStudioPublish,
		type StudioRunKind
	} from '../adapters/project-run';

	interface Props {
		plugin: FridayPlugin;
		i18nTick?: number;
		app: StudioAppItem;
		apps: StudioAppItem[];
		authStatus: StudioTopbarAuth;
		userName: string;
		userEmail: string;
		userInitials: string;
		appearance?: ProfileAppearance;
		onBack: () => void;
		onSelectProject: (id: string) => void;
		onToggleFavorite: (id: string) => void;
		onLogin: () => void;
		onLogout: () => void;
		onUpgrade: () => void;
		onUserSettings: () => void;
		onAppearanceChange?: (value: ProfileAppearance) => void;
	}

	let {
		plugin,
		i18nTick = 0,
		app,
		apps,
		authStatus,
		userName,
		userEmail,
		userInitials,
		appearance = $bindable<ProfileAppearance>('system'),
		onBack,
		onSelectProject,
		onToggleFavorite,
		onLogin,
		onLogout,
		onUpgrade,
		onUserSettings,
		onAppearanceChange
	}: Props = $props();

	let activitiesCollapsed = $state(false);
	let manageOpen = $state(false);
	let insightsOpen = $state(false);
	let managePage = $state<'hub' | 'branding' | 'theme' | 'forms' | 'resources' | 'access' | 'store'>(
		'hub'
	);
	let previewMode = $state<'desktop' | 'mobile'>('desktop');
	let running = $state<StudioRunKind | null>(null);
	let progress = $state(0);
	let progressMessage = $state('');
	let runError = $state('');
	let resultKind = $state<StudioRunKind | null>(null);
	let previewUrl = $state('');
	let liveUrl = $state('');
	let displayHost = $state('');

	const panelUrl = $derived(previewUrl || 'about:blank');
	const t = $derived.by(() => {
		void i18nTick;
		return (key: string, params?: Record<string, string | number>) => studioT(plugin, key, params);
	});
	const liveTitle = $derived(resultKind === 'preview' ? t('live_ready') : t('live_title'));
	const splitCopy = $derived(workspaceSplitCopy(t));
	const previewPanelCopy = $derived(deployPreviewPanelCopy(t));
	const progressCopy = $derived(buildProgressCopy(t));
	const showLiveCard = $derived(!running && !runError && Boolean(resultKind || liveUrl));
	const cardUrl = $derived(resultKind === 'preview' ? previewUrl : liveUrl || previewUrl);
	const appId = $derived(app.id);
	const appName = $derived(app.name);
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

	function showPreview(url: string) {
		if (!url || previewUrl === url) return;
		previewUrl = url;
	}

	$effect(() => {
		const id = appId;
		const name = appName;
		let cancelled = false;
		running = null;
		runError = '';
		progress = 0;
		resultKind = null;
		previewUrl = '';
		liveUrl = '';
		displayHost = name;
		manageOpen = false;
		insightsOpen = false;
		managePage = 'hub';
		void (async () => {
			const ctx = await loadStudioProjectContext(plugin, name);
			if (cancelled || id !== appId) return;
			liveUrl = ctx.liveUrl;
			displayHost = ctx.host;
			if (ctx.liveUrl) {
				resultKind = 'publish';
				showPreview(ctx.liveUrl);
			}
		})();
		return () => {
			cancelled = true;
		};
	});

	function hostLabel(url: string): string {
		try {
			const parsed = new URL(url);
			return parsed.host + (parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/$/, ''));
		} catch {
			return url.replace(/^https?:\/\//, '');
		}
	}

	async function run(kind: StudioRunKind) {
		if (running) return;
		running = kind;
		runError = '';
		progress = 4;
		progressMessage = '';
		try {
			if (kind === 'preview') {
				const result = await runStudioPreview(plugin, app.name, (pct, message) => {
					progress = pct;
					progressMessage = message || '';
				});
				showPreview(result.url);
				displayHost = hostLabel(result.url);
				resultKind = 'preview';
			} else {
				const result = await runStudioPublish(plugin, app.name, (pct, message) => {
					progress = pct;
					progressMessage = message || '';
				});
				liveUrl = result.url;
				showPreview(result.url);
				displayHost = hostLabel(result.url);
				resultKind = 'publish';
			}
		} catch (error) {
			runError = error instanceof Error ? error.message : String(error);
			noticeStudioError(plugin, kind === 'preview' ? t('preview') : t('publish'), error);
		} finally {
			running = null;
		}
	}
</script>

<div class="agent-page">
	<StudioTopbar
		dense
		showBrandName={false}
		{authStatus}
		{userName}
		{userEmail}
		{userInitials}
		copy={topbarCopy}
		{profileCopy}
		bind:appearance
		onBrandClick={onBack}
		onLogin={onLogin}
		onLogout={onLogout}
		onUpgrade={onUpgrade}
		onUserSettings={onUserSettings}
		{onAppearanceChange}
	>
		{#snippet start()}
			<ProjectSwitcher
				projectId={app.id}
				projectName={app.name}
				projects={apps.map((item) => ({ id: item.id, name: item.name }))}
				favorited={app.favorited}
				switchLabel={t('switch_project')}
				favoriteLabel={t('favorite_add')}
				unfavoriteLabel={t('favorite_remove')}
				onSelect={onSelectProject}
				onToggleFavorite={() => onToggleFavorite(app.id)}
			/>
		{/snippet}

		{#snippet end()}
			<AgentChromeTabs
				{manageOpen}
				analyticsOpen={insightsOpen}
				manageLabel={t('manage')}
				analyticsLabel={t('insights_title')}
				onManage={() => {
					manageOpen = !manageOpen;
					insightsOpen = false;
					managePage = 'hub';
					console.log('[studio]', manageOpen ? 'manage-open' : 'manage-close', app.id);
				}}
				onAnalytics={() => {
					insightsOpen = !insightsOpen;
					manageOpen = false;
					managePage = 'hub';
				}}
			/>
			<PublishActionButton
				disabled={Boolean(running)}
				publishLabel={t('publish')}
				previewLabel={t('preview')}
				onPublish={() => void run('publish')}
				onPreview={() => void run('preview')}
			/>
		{/snippet}
	</StudioTopbar>

	<WorkspaceSplit
		bind:collapsed={activitiesCollapsed}
		copy={splitCopy}
		railLabel={t('workspace_rail')}
		collapseLabel={t('workspace_hide')}
		expandLabel={t('workspace_show')}
	>
		{#snippet leftHeader()}
			<span class="agent-page__activities">{t('workspace_activities')}</span>
		{/snippet}

		{#snippet left()}
			<div class="agent-page__side">
				{#if running || runError}
					<BuildProgress
						kind={running ?? 'preview'}
						percentage={progress}
						description={progressMessage || undefined}
						error={runError || undefined}
						copy={progressCopy}
					/>
				{:else if showLiveCard && cardUrl}
					<LiveSiteCard
						title={liveTitle}
						host={displayHost}
						hostHref={cardUrl}
						showVisibility={false}
						onLabel={t('live_on')}
						servedLabel={t('live_served')}
						visitLabel={t('live_visit')}
						copyLabel={t('live_copy')}
						renameLabel={t('live_rename')}
						onVisit={() => window.open(cardUrl, '_blank', 'noreferrer')}
						onCopyLink={() => void navigator.clipboard.writeText(cardUrl)}
						onRename={() => console.log('[studio]', 'rename', app.id)}
					/>
				{/if}
			</div>
		{/snippet}

		{#snippet right()}
			{#if manageOpen && managePage === 'branding'}
				<ManageBrandingPage
					{plugin}
					{i18nTick}
					{app}
					onClose={() => {
						manageOpen = false;
						managePage = 'hub';
					}}
					onBackToHub={() => (managePage = 'hub')}
				/>
			{:else if manageOpen && managePage === 'theme'}
				<ManageThemePage
					{plugin}
					{i18nTick}
					{app}
					onClose={() => {
						manageOpen = false;
						managePage = 'hub';
					}}
					onBackToHub={() => (managePage = 'hub')}
				/>
			{:else if manageOpen && managePage === 'forms'}
				<ManageFormsPage
					{plugin}
					{i18nTick}
					{app}
					onClose={() => {
						manageOpen = false;
						managePage = 'hub';
					}}
					onBackToHub={() => (managePage = 'hub')}
				/>
			{:else if manageOpen && managePage === 'resources'}
				<ManageResourcesPage
					{plugin}
					{i18nTick}
					{app}
					onClose={() => {
						manageOpen = false;
						managePage = 'hub';
					}}
					onBackToHub={() => (managePage = 'hub')}
				/>
			{:else if manageOpen && managePage === 'access'}
				<ManageAccessPage
					{plugin}
					{i18nTick}
					{app}
					onClose={() => {
						manageOpen = false;
						managePage = 'hub';
					}}
					onBackToHub={() => (managePage = 'hub')}
				/>
			{:else if manageOpen && managePage === 'store'}
				<ManageStorePage
					{plugin}
					{i18nTick}
					{app}
					onClose={() => {
						manageOpen = false;
						managePage = 'hub';
					}}
					onBackToHub={() => (managePage = 'hub')}
				/>
			{:else if insightsOpen}
				<InsightsPage
					{plugin}
					{i18nTick}
					{app}
					onClose={() => {
						insightsOpen = false;
					}}
				/>
			{:else if manageOpen}
				<ManageHubPage
					{plugin}
					{i18nTick}
					{app}
					favorited={app.favorited}
					onClose={() => {
						manageOpen = false;
						managePage = 'hub';
					}}
					onFavorite={() => onToggleFavorite(app.id)}
					onOpen={(id: ManageHubCardId) => {
						if (id === 'branding') {
							managePage = 'branding';
							return;
						}
						if (id === 'theme') {
							managePage = 'theme';
							return;
						}
						if (id === 'forms') {
							managePage = 'forms';
							return;
						}
						if (id === 'resources') {
							managePage = 'resources';
							return;
						}
						if (id === 'access') {
							managePage = 'access';
							return;
						}
						if (id === 'store') {
							managePage = 'store';
							return;
						}
						console.log('[studio]', 'manage-detail', id);
					}}
				/>
			{:else}
					<DeployPreviewPanel
					title={t('preview_live_app')}
					displayUrl={panelUrl === 'about:blank' ? app.name : panelUrl}
					previewSrc={panelUrl}
					bind:previewMode
					showToolbarExtras={false}
					copy={previewPanelCopy}
				/>
			{/if}
		{/snippet}
	</WorkspaceSplit>
</div>

<style>
	.agent-page {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
		background: var(--mdf-background);
		color: var(--mdf-foreground);
	}

	.agent-page__activities {
		font-size: 0.875rem;
		font-weight: 600;
		color: var(--mdf-foreground);
	}

	.agent-page__side {
		display: flex;
		flex-direction: column;
		gap: 0.85rem;
		flex: 1;
		min-height: 0;
		overflow: auto;
		padding: 0.85rem;
	}
</style>

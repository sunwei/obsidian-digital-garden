<script lang="ts">
	import { StudioTopbar, type StudioTopbarAuth } from '@mdfriday/ui/studio-topbar';
	import type { ProfileAppearance } from '@mdfriday/ui/profile-menu';
	import { ProjectSwitcher } from '@mdfriday/ui/project-switcher';
	import { AgentChromeTabs } from '@mdfriday/ui/agent-chrome-tabs';
	import { PublishActionButton } from '@mdfriday/ui/publish-action-button';
	import { WorkspaceSplit } from '@mdfriday/ui/workspace-split';
	import { LiveSiteCard } from '@mdfriday/ui/live-site-card';
	import {
		DeploymentHistory,
		type DeploymentHistoryItem
	} from '@mdfriday/ui/deployment-history';
	import { DeployPreviewPanel } from '@mdfriday/ui/deploy-preview-panel';
	import { Notice } from 'obsidian';
	import { untrack } from 'svelte';
	import type FridayPlugin from '../../../main';
	import { STUDIO_NAVBAR_LOGO_SVG } from '../../navbar-logo';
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
	import PlanBanner from '../PlanBanner.svelte';
	import { deployPreviewPanelCopy, workspaceSplitCopy } from '../copy';
	import {
		beginStudioPreviewSession,
		loadStudioProjectContext,
		noticeStudioError,
		runStudioPreview,
		stopStudioPreviewSession,
		runStudioPublish,
		type StudioRunKind
	} from '../adapters/project-run';
	import { exportStudioPreviewSite } from '../adapters/export-site';
	import {
		canRollbackStudioDeployments,
		formatDeploymentTime,
		loadStudioDeployments,
		rollbackStudioDeployment,
		unpublishStudioDeployment,
		type StudioDeployment
	} from '../adapters/deployments';

	interface Props {
		plugin: FridayPlugin;
		i18nTick?: number;
		app: StudioAppItem;
		apps: StudioAppItem[];
		autoPreview?: boolean;
		/** Publish directly when the page opens, without starting the local preview. */
		autoPublish?: boolean;
		onAutoPublishStarted?: () => void;
		authStatus: StudioTopbarAuth;
		userName: string;
		userEmail: string;
		userInitials: string;
		appearance?: ProfileAppearance;
		onBack: () => void;
		onSelectProject: (id: string) => void;
		onLogin: () => void;
		onLogout: () => void;
		onUpgrade: (plan?: 'personal' | 'pro') => void;
		accountTick?: number;
		onUserSettings: () => void;
		onBilling?: () => void;
		profileItems?: import('@mdfriday/ui/profile-menu').ProfileMenuItemSpec[];
		profileGroups?: import('@mdfriday/ui/profile-menu').ProfileMenuGroupSpec[];
		onAppearanceChange?: (value: ProfileAppearance) => void;
		onToggleFavorite?: (name: string) => void;
		onProjectDisabled?: () => void | Promise<void>;
		onProjectDeleted?: () => void | Promise<void>;
	}

	let {
		plugin,
		i18nTick = 0,
		app,
		apps,
		autoPreview = false,
		autoPublish = false,
		onAutoPublishStarted,
		authStatus,
		userName,
		userEmail,
		userInitials,
		appearance = $bindable<ProfileAppearance>('system'),
		onBack,
		onSelectProject,
		onLogin,
		onLogout,
		onUpgrade,
		accountTick = 0,
		onUserSettings,
		onBilling,
		profileItems,
		profileGroups,
		onAppearanceChange,
		onToggleFavorite,
		onProjectDisabled,
		onProjectDeleted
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
	let previewError = $state('');
	let publishError = $state('');
	let previewUrl = $state('');
	let exporting = $state(false);
	let previewSession: number | undefined;
	let liveUrl = $state('');
	let panelSource = $state<'preview' | 'live'>('preview');
	let deployments = $state<StudioDeployment[]>([]);
	let deploymentProjectId = $state<string | null>(null);
	let deploymentsLoading = $state(true);
	let deploymentBusy = $state(false);
	let rollingBackId = $state<string | null>(null);
	let deploymentMessage = $state('');
	const t = $derived.by(() => {
		void i18nTick;
		return (key: string, params?: Record<string, string | number>) => studioT(plugin, key, params);
	});
	const splitCopy = $derived(workspaceSplitCopy(t));
	const previewPanelCopy = $derived(deployPreviewPanelCopy(t));
	const showingLive = $derived(Boolean(liveUrl) && (panelSource === 'live' || !previewUrl));
	const panelUrl = $derived(showingLive ? liveUrl : previewUrl || liveUrl || 'about:blank');
	const panelTitle = $derived(showingLive ? t('preview_live_app') : t('preview_panel_title'));
	const showLiveCard = $derived(Boolean(liveUrl) || running === 'publish' || Boolean(publishError));
	const showPreviewCard = $derived(
		Boolean(previewUrl) || running === 'preview' || Boolean(previewError) || !liveUrl
	);
	const HISTORY_LIMIT = 5;
	/** Latest deployments. After a rollback the live one can be older; it then takes the last row. */
	const recentDeployments = $derived.by(() => {
		const recent = deployments.slice(0, HISTORY_LIMIT);
		const current = deployments.find((item) => item.current);
		if (!current || recent.includes(current)) return recent;
		return [...recent.slice(0, HISTORY_LIMIT - 1), current];
	});
	const historyItems = $derived<DeploymentHistoryItem[]>(
		recentDeployments.map((item) => ({
			id: item.id,
			version: t('history_version', { version: item.seq }),
			time: formatDeploymentTime(plugin, item.publishedAt),
			current: item.current
		}))
	);
	const historyCopy = $derived({
		title: t('history_title'),
		current: t('history_current'),
		view: t('history_view'),
		unpublish: t('history_unpublish'),
		rollback: t('history_rollback'),
		rollingBack: t('history_rolling_back'),
		empty: t('history_empty'),
		loading: t('history_loading'),
		actions: t('history_actions')
	});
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

	async function refreshDeployments(name: string, id: string): Promise<string> {
		const history = await loadStudioDeployments(plugin, name);
		if (id !== appId) return liveUrl;
		deployments = history.items;
		deploymentProjectId = history.projectId;
		deploymentsLoading = false;
		deploymentMessage = history.items.length > 0 || history.liveReleaseId ? history.error : '';
		if (history.known) {
			liveUrl = history.liveReleaseId ? history.liveUrl : '';
			if (!liveUrl && history.liveReleaseId) {
				const ctx = await loadStudioProjectContext(plugin, name);
				if (id === appId) liveUrl = ctx.liveUrl;
			}
		} else {
			const ctx = await loadStudioProjectContext(plugin, name);
			if (id === appId) liveUrl = ctx.liveUrl;
		}
		return liveUrl;
	}

	$effect(() => {
		const id = appId;
		const name = appName;
		void autoPreview;
		let cancelled = false;
		previewSession = beginStudioPreviewSession(plugin);
		const session = previewSession;
		running = null;
		previewError = '';
		publishError = '';
		progress = 0;
		previewUrl = '';
		exporting = false;
		liveUrl = '';
		panelSource = 'preview';
		deployments = [];
		deploymentProjectId = null;
		deploymentsLoading = true;
		deploymentMessage = '';
		manageOpen = false;
		insightsOpen = false;
		managePage = 'hub';
		untrack(() => {
			void (async () => {
				const ctx = await loadStudioProjectContext(plugin, name);
				if (cancelled || id !== appId) return;
				liveUrl = ctx.liveUrl;
				await refreshDeployments(name, id);
				if (cancelled || id !== appId) return;
				if (autoPublish) {
					onAutoPublishStarted?.();
					panelSource = 'live';
					await run('publish');
					return;
				}
				// Entering the agent page builds a local preview with the saved configuration.
				await run('preview');
			})();
		});
		return () => {
			cancelled = true;
			// Leaving this project, or switching to another project, stops its preview and file watcher.
			void stopStudioPreviewSession(plugin, name, session);
		};
	});

	async function exportPreviewSite() {
		if (exporting || running || !previewUrl || previewError) return;
		const name = app.name;
		const id = app.id;
		exporting = true;
		try {
			const result = await exportStudioPreviewSite(plugin, name);
			if (id !== appId || !('path' in result)) return;
			new Notice(t('export_site_done', { path: result.path }), 4000);
		} catch (error) {
			if (id !== appId) return;
			const message = error instanceof Error ? error.message : String(error);
			new Notice(t('export_site_failed', { error: message }), 5000);
		} finally {
			if (id === appId) exporting = false;
		}
	}

	async function copyUrl(url: string): Promise<boolean> {
		if (!url) return false;
		try {
			await navigator.clipboard.writeText(url);
			return true;
		} catch (error) {
			console.log('[studio]', 'copy-link-failed', error);
			return false;
		}
	}

	function showLiveInPanel() {
		if (!liveUrl) return;
		panelSource = 'live';
	}

	function showPreviewInPanel() {
		if (!previewUrl) return;
		panelSource = 'preview';
	}

	async function viewDeployment() {
		if (liveUrl) {
			panelSource = 'live';
			return;
		}
		new Notice(plugin.i18n.t('ui.history_no_url') || 'No public URL for this project yet.', 3000);
	}

	async function unpublishDeployment() {
		if (!deploymentProjectId || deploymentBusy) return;
		if (!confirm(plugin.i18n.t('ui.revoke_share_confirm'))) return;
		deploymentBusy = true;
		try {
			const result = await unpublishStudioDeployment(plugin, app.name, deploymentProjectId);
			if (!result.ok) {
				new Notice(result.error || t('history_unpublish_failed'), 5000);
				return;
			}
			liveUrl = '';
			publishError = '';
			panelSource = 'preview';
			await refreshDeployments(app.name, app.id);
		} finally {
			deploymentBusy = false;
		}
	}

	async function rollbackDeployment(item: DeploymentHistoryItem) {
		if (!deploymentProjectId || deploymentBusy) return;
		const release = deployments.find((entry) => entry.id === item.id);
		if (!release) return;
		if (!canRollbackStudioDeployments(plugin)) {
			new Notice(plugin.i18n.t('ui.account_history_personal_only'), 5000);
			return;
		}
		const confirmText = (
			plugin.i18n.t('ui.history_rollback_confirm') ||
			'Roll back to「{{time}}」? The live site will be replaced by this version but stay public.'
		).replace('{{time}}', item.version);
		if (!confirm(confirmText)) return;
		deploymentBusy = true;
		rollingBackId = item.id;
		try {
			const result = await rollbackStudioDeployment(plugin, deploymentProjectId, item.id);
			if (!result.ok) {
				new Notice(result.error || t('history_rollback_failed'), 5000);
				return;
			}
			new Notice(plugin.i18n.t('ui.history_rollback_done') || 'Live traffic rolled back', 4000);
			await refreshDeployments(app.name, app.id);
			if (liveUrl) panelSource = 'live';
		} finally {
			deploymentBusy = false;
			rollingBackId = null;
		}
	}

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
		const name = app.name;
		const id = app.id;
		running = kind;
		progress = 4;
		progressMessage = '';
		if (kind === 'preview') previewError = '';
		else publishError = '';
		try {
			if (kind === 'preview') {
				const result = await runStudioPreview(plugin, name, (pct, message) => {
					progress = pct;
					progressMessage = message || '';
				}, previewSession);
				if (id !== appId) return;
				previewUrl = result.url;
				panelSource = 'preview';
			} else {
				const result = await runStudioPublish(plugin, name, (pct, message) => {
					progress = pct;
					progressMessage = message || '';
				});
				if (id !== appId || result.cancelled) return;
				const ctx = await loadStudioProjectContext(plugin, name);
				liveUrl = result.url || ctx.liveUrl;
				panelSource = 'live';
				await refreshDeployments(name, id);
				if (id === appId && result.url) liveUrl = result.url;
			}
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			if (message === 'Preview cancelled because another project is open' || id !== appId) return;
			if (kind === 'preview') previewError = message;
			else publishError = message;
			noticeStudioError(plugin, kind === 'preview' ? t('preview') : t('publish'), error);
		} finally {
			if (id === appId) running = null;
		}
	}
</script>

<div class="agent-page">
	<StudioTopbar
		dense
		showBrandName={false}
		brandSvg={STUDIO_NAVBAR_LOGO_SVG}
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
		onUpgrade={() => onUpgrade()}
		onUserSettings={onUserSettings}
		{onBilling}
		{profileItems}
		{profileGroups}
		{onAppearanceChange}
	>
		{#snippet start()}
			<ProjectSwitcher
				projectId={app.id}
				projectName={app.name}
				projects={apps.map((item) => ({ id: item.id, name: item.name }))}
				favorited={app.favorited}
				showFavorite={true}
				favoriteLabel={t('favorite_add')}
				unfavoriteLabel={t('favorite_remove')}
				onToggleFavorite={() => onToggleFavorite?.(app.id)}
				switchLabel={t('switch_project')}
				onSelect={onSelectProject}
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

	<PlanBanner
		{plugin}
		{i18nTick}
		{accountTick}
		signedIn={authStatus === 'authenticated'}
		hasPublished={apps.some((item) => item.published)}
		area={manageOpen && (managePage === 'forms' || managePage === 'resources' || managePage === 'access' || managePage === 'store')
			? managePage
			: null}
		{onLogin}
		{onUpgrade}
		onBilling={() => onBilling?.()}
	/>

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
				{#if showLiveCard}
					<LiveSiteCard
						variant="live"
						title={running === 'publish'
							? t('live_publishing')
							: publishError
								? t('live_publish_failed')
								: t('live_title')}
						host={liveUrl ? hostLabel(liveUrl) : app.name}
						hostHref={liveUrl}
						building={running === 'publish'}
						percentage={progress}
						progressLabel={progressMessage || t('build_publish_desc')}
						error={running === 'publish' ? '' : publishError}
						showVisibility={false}
						onLabel={t('live_on')}
						servedLabel={t('live_served')}
						visitLabel={t('live_visit')}
						copyLabel={t('live_copy')}
						copiedLabel={t('apps_copied')}
						onVisit={showLiveInPanel}
						onCopyLink={() => copyUrl(liveUrl)}
					/>
				{/if}

				{#if showPreviewCard}
					<LiveSiteCard
						variant="preview"
						title={running === 'preview'
							? t('preview_building')
							: previewError
								? t('preview_failed')
								: t('preview_ready')}
						host={previewUrl ? hostLabel(previewUrl) : app.name}
						hostHref={previewUrl}
						building={running === 'preview'}
						percentage={progress}
						progressLabel={progressMessage || t('build_preview_desc')}
						error={running === 'preview' ? '' : previewError}
						showVisibility={false}
						onLabel={t('live_on')}
						servedLabel={t('preview_served')}
						visitLabel={t('preview_visit')}
						copyLabel={t('live_copy')}
						copiedLabel={t('apps_copied')}
						exportLabel={t('export_site')}
						exportingLabel={t('exporting')}
						exporting={exporting}
						onVisit={showPreviewInPanel}
						onCopyLink={() => copyUrl(previewUrl)}
						onExport={() => void exportPreviewSite()}
					/>
				{/if}

				<DeploymentHistory
					items={historyItems}
					loading={deploymentsLoading}
					busy={deploymentBusy}
					{rollingBackId}
					canRollback={canRollbackStudioDeployments(plugin)}
					message={deploymentMessage}
					copy={historyCopy}
					onView={() => void viewDeployment()}
					onUnpublish={() => void unpublishDeployment()}
					onRollback={(item) => void rollbackDeployment(item)}
				/>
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
					onDisabled={async () => {
						liveUrl = '';
						panelSource = 'preview';
						await refreshDeployments(app.name, app.id);
						await onProjectDisabled?.();
					}}
					onDeleted={async () => {
						await onProjectDeleted?.();
					}}
					onClose={() => {
						manageOpen = false;
						managePage = 'hub';
					}}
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
					title={panelTitle}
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

	/* Cards keep their own height, so the column scrolls instead of squeezing them. */
	.agent-page__side > :global(*) {
		flex-shrink: 0;
	}
</style>

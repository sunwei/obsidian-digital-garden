<script lang="ts">
	import { ManagePanel } from '@mdfriday/ui/manage-panel';
	import { ManageHub, type ManageHubCard, type ManageHubCardId } from '@mdfriday/ui/manage-hub';
	import {
		ProjectManagement,
		type ProjectManagementAction,
		type ProjectManagementCopy
	} from '@mdfriday/ui/project-management';
	import {
		deleteStudioProject,
		disableStudioProject,
		loadStudioProjectStates
	} from '../adapters/project-state';
	import type FridayPlugin from '../../../main';
	import type { StudioAppItem } from '../adapters/projects';
	import {
		loadCachedStudioManageHub,
		loadCachedStudioManageStatus,
		loadStudioManageHub,
		loadStudioManagePath,
		loadStudioManageStatus
	} from '../adapters/manage';
	import { captureStudioSitePreview } from '../adapters/capture-site-preview';
	import { formatVaultPath } from '../adapters/projects';
	import { studioT } from '../i18n';
	import { manageHubCopy } from '../copy';

	interface Props {
		plugin: FridayPlugin;
		i18nTick?: number;
		app: StudioAppItem;
		onClose: () => void;
		onOpen?: (id: ManageHubCardId) => void;
		onDisabled?: () => void | Promise<void>;
		onDeleted?: () => void | Promise<void>;
	}

	let { plugin, i18nTick = 0, app, onClose, onOpen, onDisabled, onDeleted }: Props = $props();
	let actionBusy = $state(false);
	let actionError = $state('');
	let projectDisabled = $state(false);
	const t = $derived.by(() => {
		void i18nTick;
		return (key: string, params?: Record<string, string | number>) => studioT(plugin, key, params);
	});

	const managementCopy = $derived<Partial<ProjectManagementCopy>>({
		title: t('project_manage_title'),
		disableTitle: t('project_disable_title'),
		disableDescription: t('project_disable_desc'),
		disableButton: t('project_disable'),
		deleteTitle: t('project_delete_title'),
		deleteDescription: t('project_delete_desc'),
		deleteButton: t('project_delete'),
		disableDialogTitle: t('project_disable_dialog_title'),
		disableDialogDescription: t('project_disable_dialog_desc'),
		deleteDialogTitle: t('project_delete_dialog_title'),
		deleteDialogDescription: t('project_delete_dialog_desc'),
		confirmPrompt: t('project_confirm_name'),
		cancel: t('project_cancel'),
		confirmDisable: t('project_disable'),
		confirmDelete: t('project_delete'),
		disabling: t('project_disabling'),
		deleting: t('project_deleting')
	});

	$effect(() => {
		const projectName = appName;
		void loadStudioProjectStates(plugin).then((states) => {
			const state = states.find((item) => item.name === projectName);
			projectDisabled = Boolean(state?.disabled);
		});
	});

	async function confirmProjectAction(action: ProjectManagementAction): Promise<boolean> {
		if (actionBusy) return false;
		actionBusy = true;
		actionError = '';
		try {
			const result =
				action === 'disable'
					? await disableStudioProject(plugin, appName)
					: await deleteStudioProject(plugin, appName);
			if (!result.ok) {
				actionError = result.error || t('project_action_failed');
				return false;
			}
			if (action === 'disable') {
				projectDisabled = true;
				liveLabel = t('manage_not_published');
				await onDisabled?.();
			} else {
				await onDeleted?.();
			}
			return true;
		} catch (error) {
			actionError = error instanceof Error ? error.message : t('project_action_failed');
			return false;
		} finally {
			actionBusy = false;
		}
	}
	const hubCopy = $derived(manageHubCopy(t));

	let name = $state('');
	let liveLabel = $state('');
	let folderPath = $state('');
	let previewSrc = $state('');
	let cards = $state<ManageHubCard[] | undefined>(undefined);
	const appId = $derived(app.id);
	const appName = $derived(app.name);

	$effect(() => {
		const id = appId;
		const projectName = appName;
		void i18nTick;
		let cancelled = false;
		name = projectName;
		folderPath = app.path ? formatVaultPath(app.path) : formatVaultPath(projectName);
		previewSrc = app.previewSrc || '';
		// Show the publication state already known from the app list, then the local cache.
		liveLabel =
			app.status === 'live' && app.siteUrl
				? `${t('manage_live')} · ${hostLabel(app.siteUrl)}`
				: t('manage_not_published');
		cards = undefined;
		let cardsRefreshed = false;

		let refreshed = false;
		void loadCachedStudioManageStatus(plugin, projectName).then((status) => {
			if (cancelled || id !== appId || refreshed) return;
			liveLabel = status.liveLabel;
			void showThumbnail(status.liveUrl || app.siteUrl);
		});
		void loadStudioManageStatus(plugin, projectName).then((status) => {
			if (cancelled || id !== appId) return;
			refreshed = true;
			liveLabel = status.liveLabel;
			void showThumbnail(status.liveUrl || app.siteUrl);
		});
		void loadStudioManagePath(plugin, projectName).then((path) => {
			if (cancelled || id !== appId) return;
			folderPath = path;
		});
		void loadCachedStudioManageHub(plugin, projectName).then((cached) => {
			if (cancelled || id !== appId || cardsRefreshed) return;
			cards = cached;
		});
		void loadStudioManageHub(plugin, projectName).then((hub) => {
			if (cancelled || id !== appId) return;
			cardsRefreshed = true;
			name = hub.name;
			cards = hub.cards;
		});

		async function showThumbnail(url: string) {
			if (previewSrc || app.previewSrc || !url) return;
			const captured = await captureStudioSitePreview(url);
			if (cancelled || id !== appId || !captured) return;
			previewSrc = captured;
		}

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
		previewSrc={previewSrc || app.previewSrc}
		showFavorite={false}
		{cards}
		onOpen={openCard}
		copy={hubCopy}
	/>
	<ProjectManagement
		projectName={app.name}
		disabled={projectDisabled}
		busy={actionBusy}
		error={actionError}
		copy={managementCopy}
		onConfirm={confirmProjectAction}
	/>
</ManagePanel>

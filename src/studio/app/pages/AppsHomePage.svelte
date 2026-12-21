<script lang="ts">
	import { AppCard } from '@mdfriday/ui/app-card';
	import { ProjectEmpty } from '@mdfriday/ui/project-empty';
	import { Button } from '@mdfriday/ui/button';
	import { ImageSearchDialog } from '@mdfriday/ui/image-search-dialog';
	import { TFolder } from 'obsidian';
	import type FridayPlugin from '../../../main';
	import type { StudioAppItem } from '../adapters/projects';
	import { listStudioFolders, type StudioFolderChoice } from '../adapters/folders';
	import { studioT } from '../i18n';

	interface Props {
		plugin: FridayPlugin;
		i18nTick?: number;
		apps: StudioAppItem[];
		loading?: boolean;
		onOpen: (id: string) => void;
		onCreated?: (name: string) => void | Promise<void>;
		onToggleFavorite?: (name: string) => void;
	}

	let {
		plugin,
		i18nTick = 0,
		apps,
		loading = false,
		onOpen,
		onCreated,
		onToggleFavorite
	}: Props = $props();

	let pickerOpen = $state(false);
	let folders = $state<StudioFolderChoice[]>([]);
	let createError = $state('');
	let createBusy = $state(false);

	function openPicker() {
		folders = listStudioFolders(plugin);
		createError = '';
		pickerOpen = true;
	}

	async function createFromFolder(path: string) {
		if (createBusy) return;
		createError = '';
		createBusy = true;
		try {
			const target =
				path === '/' ? plugin.app.vault.getRoot() : plugin.app.vault.getAbstractFileByPath(path);
			if (!(target instanceof TFolder)) {
				createError = t('apps_create_failed');
				return;
			}
			const result = await plugin.ensureStudioAppForFolder(target);
			if (!result.ok) {
				createError = t('apps_create_failed');
				return;
			}
			pickerOpen = false;
			await onCreated?.(result.name);
		} finally {
			createBusy = false;
		}
	}

	function visitSite(url: string) {
		if (!url) return;
		window.open(url, '_blank', 'noreferrer');
	}

	async function copyUrl(url: string): Promise<boolean> {
		if (!url) return false;
		try {
			await navigator.clipboard.writeText(url);
			return true;
		} catch (error) {
			console.log('[studio]', 'copy-url-failed', error);
			return false;
		}
	}

	const t = $derived.by(() => {
		void i18nTick;
		return (key: string, params?: Record<string, string | number>) => studioT(plugin, key, params);
	});
</script>

<section class="apps" aria-labelledby="apps-heading">
	<header class="apps__header">
		<div class="apps__intro">
			<h1 id="apps-heading" class="apps__title">{t('apps_title')}</h1>
			<p class="apps__desc">{t('apps_desc')}</p>
		</div>
		<Button size="lg" class="rounded-full px-4 font-semibold" onclick={openPicker}>
			{t('apps_create')}
		</Button>
	</header>

	{#if loading}
		<p class="apps__status">{t('apps_loading')}</p>
	{:else if apps.length === 0}
		<ProjectEmpty title={t('apps_empty_title')} description={t('apps_empty_desc')} />
	{:else}
		<ul class="apps__grid">
			{#each apps as app (app.id)}
				<li>
					<AppCard
						name={app.name}
						url={app.path}
						path={app.path}
						siteUrl={app.siteUrl}
						published={app.published}
						previewSrc={app.previewSrc}
						status={app.status}
						favorited={app.favorited}
						showFavorite={true}
						favoriteLabel={t('apps_favorite', { name: app.name })}
						unfavoriteLabel={t('apps_unfavorite', { name: app.name })}
						onFavorite={() => onToggleFavorite?.(app.id)}
						href={`#/apps/${app.id}`}
						liveLabel={t('apps_live')}
						localLabel={t('apps_local')}
						visitLabel={t('apps_visit')}
						copyUrlLabel={t('apps_copy_url')}
						copiedUrlLabel={t('apps_copied')}
						openLabel={t('apps_open', { name: app.name })}
						onOpen={() => onOpen(app.id)}
						onVisit={() => visitSite(app.siteUrl)}
						onCopyUrl={() => void copyUrl(app.siteUrl)}
					/>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<ImageSearchDialog
	bind:open={pickerOpen}
	title={t('apps_folder_title')}
	description={t('apps_folder_desc')}
	placeholder={t('apps_folder_ph')}
	emptyText={t('apps_folder_empty')}
	noMatchText={t('apps_folder_no_match')}
	images={folders}
	itemIcon="folder"
	confirmLabel={t('apps_create_submit')}
	cancelLabel={t('apps_create_cancel')}
	confirmBusy={createBusy}
	errorText={createError}
	onConfirm={(item) => void createFromFolder(item.path)}
/>

<style>
	.apps {
		display: flex;
		flex-direction: column;
		flex: 1 1 auto;
		min-height: 0;
	}

	.apps__header {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem 1.5rem;
		margin-bottom: 1.75rem;
	}

	.apps__title {
		margin: 0 0 0.4rem;
		font-size: 1.75rem;
		font-weight: 600;
		letter-spacing: -0.03em;
		color: var(--mdf-foreground);
	}

	.apps__desc {
		margin: 0;
		max-width: 36rem;
		font-size: 0.9375rem;
		color: var(--mdf-muted-foreground);
	}

	.apps__status {
		margin: 0;
		color: var(--mdf-muted-foreground);
		font-size: 0.9375rem;
	}

	.apps__grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(17.5rem, 1fr));
		gap: 1.25rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	@media (min-width: 768px) {
		.apps__grid {
			grid-template-columns: repeat(auto-fill, minmax(19rem, 1fr));
			gap: 1.5rem;
		}
	}
</style>

<script lang="ts">
	import { AppCard } from '@mdfriday/ui/app-card';
	import { ProjectEmpty } from '@mdfriday/ui/project-empty';
	import type FridayPlugin from '../../../main';
	import type { StudioAppItem } from '../adapters/projects';
	import { studioT } from '../i18n';

	interface Props {
		plugin: FridayPlugin;
		i18nTick?: number;
		apps: StudioAppItem[];
		loading?: boolean;
		onFavorite: (id: string) => void;
		onOpen: (id: string) => void;
		onNewVersion?: (id: string) => void;
	}

	let {
		plugin,
		i18nTick = 0,
		apps,
		loading = false,
		onFavorite,
		onOpen,
		onNewVersion
	}: Props = $props();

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
						url={app.url}
						published={app.published}
						previewSrc={app.previewSrc}
						status={app.status}
						favorited={app.favorited}
						href={`#/apps/${app.id}`}
						newVersionHref={`#/apps/${app.id}/new-version`}
						liveLabel={t('apps_live')}
						localLabel={t('apps_local')}
						newVersionLabel={t('apps_new_version')}
						favoriteLabel={t('apps_favorite', { name: app.name })}
						unfavoriteLabel={t('apps_unfavorite', { name: app.name })}
						openLabel={t('apps_open', { name: app.name })}
						openUrlLabel={t('apps_open_url', { url: app.url })}
						moreLabel={t('apps_more', { name: app.name })}
						onFavorite={() => onFavorite(app.id)}
						onOpen={() => onOpen(app.id)}
						onNewVersion={() => onNewVersion?.(app.id)}
						onMore={() => console.log('[studio]', 'app-more', app.id)}
					/>
				</li>
			{/each}
		</ul>
	{/if}
</section>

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

<script lang="ts">
	import { AppCard } from '@mdfriday/ui/app-card';
	import { ProjectEmpty } from '@mdfriday/ui/project-empty';
	import type { StudioAppItem } from '../adapters/projects';

	interface Props {
		apps: StudioAppItem[];
		loading?: boolean;
		onFavorite: (id: string) => void;
		onOpen: (id: string) => void;
		onNewVersion?: (id: string) => void;
	}

	let { apps, loading = false, onFavorite, onOpen, onNewVersion }: Props = $props();
</script>

<section class="apps" aria-labelledby="apps-heading">
	<header class="apps__header">
		<div class="apps__intro">
			<h1 id="apps-heading" class="apps__title">Apps</h1>
			<p class="apps__desc">Sites and projects you publish from this vault.</p>
		</div>
	</header>

	{#if loading}
		<p class="apps__status">Loading apps…</p>
	{:else if apps.length === 0}
		<ProjectEmpty />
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
		color: var(--foreground, #0f172a);
	}

	.apps__desc {
		margin: 0;
		max-width: 36rem;
		font-size: 0.9375rem;
		color: var(--muted-foreground, #64748b);
	}

	.apps__status {
		margin: 0;
		color: var(--muted-foreground, #64748b);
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

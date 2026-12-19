<script lang="ts">
	import { ManagePanel } from '@mdfriday/ui/manage-panel';
	import { MetricTile } from '@mdfriday/ui/metric-tile';
	import { SettingsSection } from '@mdfriday/ui/settings-section';
	import { ChartFrame } from '@mdfriday/ui/chart-frame';
	import { InsightCard } from '@mdfriday/ui/insight-card';
	import { Button } from '@mdfriday/ui/button';
	import type FridayPlugin from '../../../main';
	import type { StudioAppItem } from '../adapters/projects';
	import { loadStudioInsights, type InsightsRange, type StudioInsights } from '../adapters/insights';
	import { studioT } from '../i18n';

	interface Props {
		plugin: FridayPlugin;
		i18nTick?: number;
		app: StudioAppItem;
		onClose: () => void;
	}

	let { plugin, i18nTick = 0, app, onClose }: Props = $props();
	const t = $derived.by(() => {
		void i18nTick;
		return (key: string, params?: Record<string, string | number>) => studioT(plugin, key, params);
	});

	let range = $state<InsightsRange>('30d');
	let loading = $state(true);
	let insights = $state<StudioInsights | null>(null);
	const appId = $derived(app.id);
	const appName = $derived(app.name);

	$effect(() => {
		const id = appId;
		const name = appName;
		const nextRange = range;
		let cancelled = false;
		loading = true;
		void loadStudioInsights(plugin, name, nextRange)
			.then((next) => {
				if (cancelled || id !== appId) return;
				insights = next;
			})
			.catch((err) => {
				console.log('[studio]', 'insights-load-failed', err);
				if (!cancelled && id === appId) insights = null;
			})
			.finally(() => {
				if (!cancelled && id === appId) loading = false;
			});
		return () => {
			cancelled = true;
		};
	});
</script>

<ManagePanel
	title={t('insights_title')}
	showIntro={false}
	showSearch={false}
	breadcrumbs={[{ label: t('insights_title') }]}
	closeLabel={t('manage_close')}
	searchPlaceholder={t('manage_search')}
	{onClose}
>
	<section class="insights" aria-labelledby="insights-heading">
		<header class="insights__header">
			<div>
				<h1 id="insights-heading" class="insights__title">{t('insights_title')}</h1>
				<p class="insights__desc">{t('insights_desc')}</p>
			</div>
			<div class="insights__ranges">
				<Button
					size="sm"
					variant={range === '7d' ? 'secondary' : 'ghost'}
					onclick={() => (range = '7d')}
				>
					{t('insights_range_7d')}
				</Button>
				<Button
					size="sm"
					variant={range === '30d' ? 'secondary' : 'ghost'}
					onclick={() => (range = '30d')}
				>
					{t('insights_range_30d')}
				</Button>
			</div>
		</header>

		{#if loading}
			<p class="insights__status">{t('insights_loading')}</p>
		{:else if !insights}
			<p class="insights__status">{t('insights_empty')}</p>
		{:else}
			<div class="insights__kpis">
				{#each insights.metrics as metric (metric.id)}
					<MetricTile
						label={metric.label}
						value={metric.value}
						hint={metric.hint}
						tone={metric.tone ?? 'neutral'}
					/>
				{/each}
			</div>

			<div class="insights__grid">
				<InsightCard title={t('insights_pages')}>
					<ChartFrame
						label={t('insights_pages')}
						unitLabel={t('insights_pageviews')}
						emptyText={t('insights_empty')}
						points={insights.pages.map((row) => ({
							id: row.id,
							label: row.label,
							value: Number(row.value) || 0
						}))}
					/>
				</InsightCard>
				<InsightCard title={t('insights_sources')}>
					<ul class="insights__list">
						{#each insights.sources as row (row.id)}
							<li><span>{row.label}</span><strong>{row.value}</strong></li>
						{:else}
							<li class="insights__empty">{t('insights_empty')}</li>
						{/each}
					</ul>
				</InsightCard>
				<InsightCard title={t('insights_resources')}>
					<ul class="insights__list">
						{#each insights.resources as row (row.id)}
							<li><span>{row.label}</span><strong>{row.value}</strong></li>
						{:else}
							<li class="insights__empty">{t('insights_empty')}</li>
						{/each}
					</ul>
				</InsightCard>
			</div>

			<SettingsSection title={t('insights_suggestions')} description={t('insights_suggestions_desc')}>
				<ul class="insights__list">
					{#each insights.suggestions as suggestion, index (index)}
						<li><span>{suggestion}</span></li>
					{:else}
						<li class="insights__empty">{t('insights_no_suggestions')}</li>
					{/each}
				</ul>
			</SettingsSection>
		{/if}
	</section>
</ManagePanel>

<style>
	.insights {
		display: flex;
		flex-direction: column;
		gap: 1.25rem;
	}

	.insights__header {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem;
	}

	.insights__title {
		margin: 0 0 0.35rem;
		font-size: 1.35rem;
		font-weight: 600;
		letter-spacing: -0.03em;
	}

	.insights__desc,
	.insights__status,
	.insights__empty {
		margin: 0;
		color: var(--mdf-muted-foreground);
		font-size: 0.9375rem;
	}

	.insights__ranges {
		display: flex;
		gap: 0.4rem;
	}

	.insights__kpis {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
		gap: 0.65rem;
	}

	.insights__grid {
		display: grid;
		grid-template-columns: 1fr;
		gap: 0.85rem;
	}

	.insights__list {
		margin: 0;
		padding: 0;
		list-style: none;
		display: flex;
		flex-direction: column;
		gap: 0.45rem;
	}

	.insights__list li {
		display: flex;
		justify-content: space-between;
		gap: 0.75rem;
		font-size: 0.875rem;
	}

	@media (min-width: 720px) {
		.insights__grid {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}
</style>

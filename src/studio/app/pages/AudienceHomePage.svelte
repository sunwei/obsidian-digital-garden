<script lang="ts">
	import { MetricTile } from '@mdfriday/ui/metric-tile';
	import { SettingsSection } from '@mdfriday/ui/settings-section';
	import { AudiencePeopleTable } from '@mdfriday/ui/audience-people-table';
	import type { AudienceMetric, AudiencePersonRow } from '@mdfriday/ui/audience-shared';
	import { loadAudienceOverview, loadCachedAudienceOverview } from '../adapters/audience';
	import type FridayPlugin from '../../../main';
	import { studioT } from '../i18n';
	import { audienceTagCopy } from '../copy';

	interface Props {
		plugin: FridayPlugin;
		i18nTick?: number;
		onSelectPerson: (person: AudiencePersonRow) => void;
	}

	let { plugin, i18nTick = 0, onSelectPerson }: Props = $props();
	const t = $derived.by(() => {
		void i18nTick;
		return (key: string, params?: Record<string, string | number>) => studioT(plugin, key, params);
	});
	const tagCopy = $derived(audienceTagCopy(t));

	let metrics = $state<AudienceMetric[]>([]);
	let people = $state<AudiencePersonRow[]>([]);
	let loading = $state(true);

	$effect(() => {
		let cancelled = false;
		let refreshed = false;
		loading = true;
		void loadCachedAudienceOverview(plugin).then((overview) => {
			if (cancelled || refreshed || !overview) return;
			metrics = overview.metrics;
			people = overview.people;
			loading = false;
		});
		void loadAudienceOverview(plugin)
			.then((overview) => {
				if (cancelled) return;
				refreshed = true;
				metrics = overview.metrics;
				people = overview.people;
			})
			.catch((error) => {
				console.log('[studio]', 'audience-load-failed', error);
				if (cancelled || refreshed) return;
				metrics = [];
				people = [];
			})
			.finally(() => {
				if (!cancelled) loading = false;
			});
		return () => {
			cancelled = true;
		};
	});
</script>

<section class="audience" aria-labelledby="audience-heading">
	<header class="audience__header">
		<h1 id="audience-heading" class="audience__title">{t('audience_title')}</h1>
		<p class="audience__desc">{t('audience_desc')}</p>
	</header>

	<div class="audience__kpis">
		{#each metrics as metric (metric.id)}
			<MetricTile
				label={metric.label}
				value={metric.value}
				hint={metric.hint}
				tone={metric.tone ?? 'neutral'}
			/>
		{/each}
	</div>

	<SettingsSection title={t('audience_people')} description={t('audience_people_desc')}>
		<AudiencePeopleTable
			{people}
			{loading}
			searchPlaceholder={t('audience_search_placeholder')}
			searchLabel={t('audience_search')}
			loadingLabel={t('audience_loading')}
			personLabel={t('audience_col_person')}
			tagsLabel={t('audience_col_tags')}
			addedLabel={t('audience_col_added')}
			sourceLabel={t('audience_col_source')}
			emptyText={t('audience_empty')}
			noResultsText={t('audience_no_results')}
			{tagCopy}
			onSelect={onSelectPerson}
		/>
	</SettingsSection>
</section>

<style>
	.audience {
		display: flex;
		flex-direction: column;
		gap: 1.5rem;
		max-width: 72rem;
	}

	.audience__title {
		margin: 0 0 0.4rem;
		font-size: 1.75rem;
		font-weight: 600;
		letter-spacing: -0.03em;
		color: var(--mdf-foreground);
	}

	.audience__desc {
		margin: 0;
		max-width: 40rem;
		font-size: 0.9375rem;
		color: var(--mdf-muted-foreground);
	}

	.audience__kpis {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
		gap: 0.65rem;
	}
</style>

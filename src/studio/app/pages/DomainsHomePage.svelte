<script lang="ts">
	import { Button } from '@mdfriday/ui/button';
	import { DomainTable, type DomainRow } from '@mdfriday/ui/domain-table';
	import type FridayPlugin from '../../../main';
	import { studioT } from '../i18n';

	interface Props {
		plugin: FridayPlugin;
		i18nTick?: number;
		domains: DomainRow[];
		loading?: boolean;
		usedSlots?: number;
		maxSlots?: number;
		canAddSlot?: boolean;
		onAdd?: () => void;
		onAddSlot?: () => void;
		onSelect?: (domain: DomainRow) => void;
		actionBusy?: boolean;
		onUnbind?: (domain: DomainRow) => void;
		onDelete?: (domain: DomainRow) => void;
	}

	let {
		plugin,
		i18nTick = 0,
		domains,
		loading = false,
		usedSlots = 0,
		maxSlots = 0,
		canAddSlot = false,
		onAdd,
		onAddSlot,
		onSelect,
		actionBusy = false,
		onUnbind,
		onDelete
	}: Props = $props();

	const t = $derived.by(() => {
		void i18nTick;
		return (key: string, params?: Record<string, string | number>) => studioT(plugin, key, params);
	});
</script>

<section class="domains-page" aria-labelledby="domains-heading">
	<header class="domains-page__header">
		<div class="domains-page__intro">
			<h1 id="domains-heading" class="domains-page__title">{t('domains_title')}</h1>
			<p class="domains-page__desc">{t('domains_desc')}</p>
			<p class="domains-page__desc">{t('domains_usage', { used: usedSlots, max: maxSlots })}</p>
		</div>
		<div class="domains-page__actions">
			{#if canAddSlot}
				<Button size="lg" variant="secondary" class="rounded-full px-4 font-semibold" onclick={onAddSlot}>
					{t('domains_add_slot')}
				</Button>
			{/if}
			<Button size="lg" class="rounded-full px-4 font-semibold" onclick={onAdd}>
				{t('domains_add')}
			</Button>
		</div>
	</header>

	<DomainTable
		{domains}
		{loading}
		emptyText={t('domains_empty')}
		loadingLabel={t('domains_loading')}
		domainLabel={t('domains_col_domain')}
		typeLabel={t('domains_col_type')}
		statusLabel={t('domains_col_status')}
		actionsLabel={t('domains_col_actions')}
		moreLabel={t('domains_more', { name: '{{name}}' })}
		unbindLabel={t('domains_unbind')}
		deleteLabel={t('domains_delete')}
		{actionBusy}
		{onSelect}
		{onUnbind}
		{onDelete}
	/>
</section>

<style>
	.domains-page__header {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem 1.5rem;
		margin-bottom: 1.75rem;
	}

	.domains-page__title {
		margin: 0 0 0.4rem;
		font-size: 1.75rem;
		font-weight: 600;
		letter-spacing: -0.03em;
		color: var(--mdf-foreground);
	}

	.domains-page__desc {
		margin: 0;
		max-width: 36rem;
		font-size: 0.9375rem;
		color: var(--mdf-muted-foreground);
	}

	.domains-page__actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
</style>

<script lang="ts">
	import { Button } from '@mdfriday/ui/button';
	import { MetricTile } from '@mdfriday/ui/metric-tile';
	import { SettingsSection } from '@mdfriday/ui/settings-section';
	import { Skeleton } from '@mdfriday/ui/skeleton';
	import { StoreProductCard } from '@mdfriday/ui/store-product-card';
	import { StoreProductSheet } from '@mdfriday/ui/store-product-sheet';
	import type {
		ProductResourceChoice,
		StoreMetric,
		StoreProductCard as StoreProduct,
		StoreProductDetail
	} from '@mdfriday/ui/store-shared';
	import {
		getStoreProductDetail,
		listStoreCoverImages,
		listStoreResources,
		loadStoreOverview,
		saveStoreProductDetail
	} from '../adapters/store';
	import type FridayPlugin from '../../../main';
	import { studioT } from '../i18n';
	import { storeProductSheetCopy } from '../copy';

	interface Props {
		plugin: FridayPlugin;
		i18nTick?: number;
		onNew?: () => void;
	}

	let { plugin, i18nTick = 0, onNew }: Props = $props();
	const t = $derived.by(() => {
		void i18nTick;
		return (key: string, params?: Record<string, string | number>) => studioT(plugin, key, params);
	});
	const sheetCopy = $derived(storeProductSheetCopy(t));

	let metrics = $state<StoreMetric[]>([]);
	let products = $state<StoreProduct[]>([]);
	let resources = $state<ProductResourceChoice[]>([]);
	let coverImages = $state<Array<{ path: string; src: string }>>([]);
	let loading = $state(true);
	let sheetOpen = $state(false);
	let sheetProduct = $state<StoreProductDetail | null>(null);
	let sheetBusy = $state(false);
	let sheetError = $state('');

	function resourceLabel(product: StoreProduct): string {
		if (product.resourceCount === 1) return t('store_resource_one');
		return t('store_resource_many', { count: product.resourceCount });
	}

	function kindLabel(product: StoreProduct): string {
		return product.kind === 'subscription' ? t('store_kind_subscription') : t('store_kind_digital');
	}

	async function reload() {
		loading = true;
		try {
			const overview = await loadStoreOverview(plugin);
			metrics = overview.metrics;
			products = overview.products;
			resources = await listStoreResources(plugin);
			coverImages = listStoreCoverImages();
		} catch (error) {
			console.log('[studio]', 'store-load-failed', error);
			metrics = [];
			products = [];
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		void reload();
	});

	async function onSelect(product: StoreProduct) {
		sheetError = '';
		sheetProduct = await getStoreProductDetail(plugin, product.id);
		sheetOpen = true;
	}

	async function onSave(next: StoreProductDetail) {
		sheetBusy = true;
		sheetError = '';
		try {
			const result = await saveStoreProductDetail(plugin, next);
			if (result.ok === false) {
				sheetError = result.message;
				return;
			}
			sheetProduct = next;
			sheetOpen = false;
			const overview = await loadStoreOverview(plugin);
			metrics = overview.metrics;
			products = overview.products;
		} finally {
			sheetBusy = false;
		}
	}
</script>

<section class="store" aria-labelledby="store-heading">
	<header class="store__header">
		<div class="store__intro">
			<h1 id="store-heading" class="store__title">{t('store_title')}</h1>
			<p class="store__desc">{t('store_desc')}</p>
		</div>
		<div class="store__actions">
			<Button size="lg" class="rounded-full px-4 font-semibold" onclick={onNew}>
				{t('store_new')}
			</Button>
		</div>
	</header>

	<div class="store__kpis">
		{#each metrics as metric (metric.id)}
			<MetricTile
				label={metric.label}
				value={metric.value}
				hint={metric.hint}
				tone={metric.tone ?? 'neutral'}
			/>
		{/each}
	</div>

	<SettingsSection title={t('store_products')} description={t('store_products_desc')} gap="1rem">
		{#if loading}
			<div class="store__grid" aria-busy="true" aria-label={t('store_loading')}>
				{#each { length: 6 } as _, i (i)}
					<div class="store__skel">
						<Skeleton class="store__skel-cover" />
						<div class="store__skel-body">
							<Skeleton class="h-4 w-3/4" />
							<Skeleton class="h-3 w-1/2" />
							<Skeleton class="h-4 w-1/3 mt-2" />
						</div>
					</div>
				{/each}
			</div>
		{:else if products.length === 0}
			<p class="store__empty">{t('store_empty')}</p>
		{:else}
			<ul class="store__grid">
				{#each products as product (product.id)}
					<li>
						<StoreProductCard
							name={product.name}
							collectionLabel={product.collectionLabel}
							resourceCount={product.resourceCount}
							kind={product.kind}
							priceLabel={product.priceLabel}
							salesLabel={product.salesLabel}
							imageUrl={product.imageUrl}
							coverTone={product.coverTone}
							href={`#/store/${product.id}`}
							kindLabel={kindLabel(product)}
							resourceLabel={resourceLabel(product)}
							openLabel={t('apps_open', { name: product.name })}
							onOpen={() => onSelect(product)}
						/>
					</li>
				{/each}
			</ul>
		{/if}
	</SettingsSection>
</section>

<StoreProductSheet
	copy={sheetCopy}
	bind:open={sheetOpen}
	product={sheetProduct}
	{resources}
	{coverImages}
	busy={sheetBusy}
	error={sheetError}
	{onSave}
/>

<style>
	.store {
		display: flex;
		flex-direction: column;
		gap: 1.5rem;
		max-width: 72rem;
	}

	.store__header {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem 1.5rem;
	}

	.store__title {
		margin: 0 0 0.4rem;
		font-size: 1.75rem;
		font-weight: 600;
		letter-spacing: -0.03em;
		color: var(--mdf-foreground);
	}

	.store__desc {
		margin: 0;
		max-width: 36rem;
		font-size: 0.9375rem;
		color: var(--mdf-muted-foreground);
	}

	.store__kpis {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
		gap: 0.65rem;
	}

	.store__grid {
		margin: 0;
		padding: 0;
		list-style: none;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(15.5rem, 1fr));
		gap: 1.1rem;
	}

	@media (min-width: 768px) {
		.store__grid {
			grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr));
			gap: 1.25rem;
		}
	}

	.store__skel {
		overflow: hidden;
		border: 1px solid var(--mdf-border);
		border-radius: 0.85rem;
		background: var(--mdf-surface);
	}

	.store__skel-cover {
		display: block;
		width: 100%;
		aspect-ratio: 16 / 10;
		border-radius: 0;
	}

	.store__skel-body {
		display: flex;
		flex-direction: column;
		gap: 0.45rem;
		padding: 0.9rem 1.1rem 1.1rem;
	}

	.store__empty {
		margin: 0;
		padding: 2rem 1rem;
		text-align: center;
		font-size: 0.875rem;
		color: var(--mdf-muted-foreground);
		border: 1px dashed var(--mdf-border);
		border-radius: 0.85rem;
	}
</style>

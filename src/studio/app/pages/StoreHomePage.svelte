<script lang="ts">
	import { StoreHome } from '@mdfriday/ui/store-home';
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
		loadCachedStoreOverview,
		loadStoreOverview,
		saveStoreProductDetail,
		type StorePageData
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
	const homeCopy = $derived({
		title: t('store_title'),
		description: t('store_desc'),
		newProduct: t('store_new'),
		products: t('store_products'),
		productsDescription: t('store_products_desc'),
		loading: t('store_loading'),
		empty: t('store_empty')
	});

	let metrics = $state<StoreMetric[]>([]);
	let products = $state<StoreProduct[]>([]);
	let resources = $state<ProductResourceChoice[]>([]);
	let coverImages = $state<Array<{ path: string; src: string }>>([]);
	let loading = $state(true);
	let sheetOpen = $state(false);
	let sheetProduct = $state<StoreProductDetail | null>(null);
	let sheetBusy = $state(false);
	let sheetError = $state('');

	function apply(data: StorePageData) {
		metrics = data.metrics;
		products = data.products;
		resources = data.resources;
	}

	$effect(() => {
		let cancelled = false;
		let refreshed = false;
		loading = true;
		coverImages = listStoreCoverImages(plugin);
		void loadCachedStoreOverview(plugin).then((cached) => {
			if (cancelled || refreshed || !cached) return;
			apply(cached);
			loading = false;
		});
		void loadStoreOverview(plugin)
			.then((data) => {
				if (cancelled) return;
				refreshed = true;
				apply(data);
			})
			.catch((error) => {
				console.log('[studio]', 'store-load-failed', error);
			})
			.finally(() => {
				if (!cancelled) loading = false;
			});
		return () => {
			cancelled = true;
		};
	});

	async function onSelect(product: StoreProduct) {
		sheetError = '';
		sheetProduct = await getStoreProductDetail(plugin, product.id);
		sheetOpen = Boolean(sheetProduct);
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
			apply(await loadStoreOverview(plugin));
		} finally {
			sheetBusy = false;
		}
	}
</script>

<StoreHome
	copy={homeCopy}
	{metrics}
	{products}
	{loading}
	{onNew}
	{onSelect}
/>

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

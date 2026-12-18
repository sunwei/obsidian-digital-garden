<script lang="ts">
	import { StoreHome } from '@mdfriday/ui/store-home';
	import { StoreProductSheet } from '@mdfriday/ui/store-product-sheet';
	import type {
		ProductResourceChoice,
		StoreMetric,
		StoreProductCard,
		StoreProductDetail
	} from '@mdfriday/ui/store-shared';
	import {
		getStoreProductDetail,
		listStoreCoverImages,
		listStoreResources,
		loadStoreOverview,
		saveStoreProductDetail
	} from '../adapters/store';

	interface Props {
		onNew?: () => void;
	}

	let { onNew }: Props = $props();

	let metrics = $state<StoreMetric[]>([]);
	let products = $state<StoreProductCard[]>([]);
	let resources = $state<ProductResourceChoice[]>([]);
	let coverImages = $state<Array<{ path: string; src: string }>>([]);
	let loading = $state(true);
	let sheetOpen = $state(false);
	let sheetProduct = $state<StoreProductDetail | null>(null);
	let sheetBusy = $state(false);
	let sheetError = $state('');

	async function reload() {
		loading = true;
		try {
			const overview = await loadStoreOverview();
			metrics = overview.metrics;
			products = overview.products;
			resources = listStoreResources();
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

	async function onSelect(product: StoreProductCard) {
		sheetError = '';
		sheetProduct = await getStoreProductDetail(product.id);
		sheetOpen = true;
	}

	async function onSave(next: StoreProductDetail) {
		sheetBusy = true;
		sheetError = '';
		try {
			const result = await saveStoreProductDetail(next);
			if (result.ok === false) {
				sheetError = result.message;
				return;
			}
			sheetProduct = next;
			sheetOpen = false;
			const overview = await loadStoreOverview();
			metrics = overview.metrics;
			products = overview.products;
		} finally {
			sheetBusy = false;
		}
	}
</script>

<StoreHome {metrics} {products} {loading} {onNew} {onSelect} />

<StoreProductSheet
	bind:open={sheetOpen}
	product={sheetProduct}
	{resources}
	{coverImages}
	busy={sheetBusy}
	error={sheetError}
	{onSave}
/>

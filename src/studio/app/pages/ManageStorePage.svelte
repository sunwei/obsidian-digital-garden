<script lang="ts">
	import { ManageStore, type ManageStoreProductItem } from '@mdfriday/ui/manage-store';
	import { CreateProductFlow } from '@mdfriday/ui/create-product-flow';
	import { StoreProductSheet } from '@mdfriday/ui/store-product-sheet';
	import {
		emptyCreateProductDraft,
		productPublishPhases,
		type CreateProductDraft,
		type CreateProductMode,
		type PaymentConnectionSummary,
		type PaymentCredentialDraft,
		type PaymentProviderId,
		type ProductPublishPhase,
		type ProductResourceChoice,
		type StoreProductCard,
		type StoreProductDetail
	} from '@mdfriday/ui/store-shared';
	import type { ImageSearchItem } from '@mdfriday/ui/image-search-dialog';
	import type FridayPlugin from '../../../main';
	import type { StudioAppItem } from '../adapters/projects';
	import {
		coverPreviewSrc,
		getStudioStoreProduct,
		loadStudioCreateProductOptions,
		loadStudioStoreProducts,
		publishStudioStoreProduct,
		saveProductDraft,
		saveStudioStoreProduct,
		verifyPaymentCredential
	} from '../adapters/manage-store';

	interface Props {
		plugin: FridayPlugin;
		app: StudioAppItem;
		onClose: () => void;
		onBackToHub: () => void;
	}

	let { plugin, app, onClose, onBackToHub }: Props = $props();

	let view = $state<'list' | 'create'>('list');
	let products = $state<ManageStoreProductItem[]>([]);
	let resources = $state<ProductResourceChoice[]>([]);
	let coverImages = $state<ImageSearchItem[]>([]);
	let paymentConnection = $state<PaymentConnectionSummary | null>(null);
	let loading = $state(true);

	let draft = $state<CreateProductDraft>(emptyCreateProductDraft());
	let mode = $state<CreateProductMode>('edit');
	let publishPercentage = $state(0);
	let publishMessage = $state('');
	let publishPhases = $state<ProductPublishPhase[]>([]);
	let error = $state('');
	let busy = $state(false);
	let verifyingPayment = $state(false);

	let sheetOpen = $state(false);
	let sheetProduct = $state<StoreProductDetail | null>(null);
	let sheetBusy = $state(false);
	let sheetError = $state('');

	const appId = $derived(app.id);
	const appName = $derived(app.name);
	const coverSrc = $derived(draft.imagePath ? coverPreviewSrc(draft.imagePath) || null : null);

	async function reloadList() {
		products = await loadStudioStoreProducts(plugin, app.name);
	}

	$effect(() => {
		const id = appId;
		const projectName = appName;
		let cancelled = false;
		loading = true;
		view = 'list';
		void Promise.all([
			loadStudioStoreProducts(plugin, projectName),
			loadStudioCreateProductOptions(plugin, projectName)
		])
			.then(([nextProducts, options]) => {
				if (cancelled || id !== appId) return;
				products = nextProducts;
				resources = options.resources;
				coverImages = options.coverImages;
				paymentConnection = options.paymentConnection;
			})
			.catch((err) => {
				console.log('[studio]', 'manage-store-load-failed', err);
				if (cancelled || id !== appId) return;
				products = [];
				resources = [];
			})
			.finally(() => {
				if (!cancelled && id === appId) loading = false;
			});
		return () => {
			cancelled = true;
		};
	});

	function openCreate() {
		draft = emptyCreateProductDraft();
		mode = 'edit';
		error = '';
		publishPhases = [];
		view = 'create';
	}

	async function onSelect(product: StoreProductCard) {
		sheetError = '';
		sheetProduct = await getStudioStoreProduct(plugin, app.name, product.id);
		sheetOpen = Boolean(sheetProduct);
	}

	async function onSheetSave(next: StoreProductDetail) {
		sheetBusy = true;
		sheetError = '';
		try {
			const result = await saveStudioStoreProduct(plugin, app.name, next);
			if (result.ok === false) {
				sheetError = result.message;
				return;
			}
			sheetOpen = false;
			await reloadList();
		} finally {
			sheetBusy = false;
		}
	}

	async function onVerifyPayment(input: {
		provider: PaymentProviderId;
		credential: PaymentCredentialDraft;
	}) {
		error = '';
		verifyingPayment = true;
		try {
			paymentConnection = await verifyPaymentCredential(input);
		} catch (err) {
			const message = err instanceof Error ? err.message : 'Verification failed.';
			error = message;
			throw err;
		} finally {
			verifyingPayment = false;
		}
	}

	async function onSaveDraft() {
		error = '';
		busy = true;
		try {
			const result = await saveProductDraft(draft);
			if (result.ok === false) {
				error = result.message;
				return;
			}
			console.log('[studio]', 'manage-store-draft-saved', result.productId);
		} finally {
			busy = false;
		}
	}

	async function onPublish() {
		error = '';
		busy = true;
		mode = 'publishing';
		publishPhases = productPublishPhases(draft.billing !== 'free');
		publishPercentage = 4;
		publishMessage = 'Starting publish…';
		try {
			const result = await publishStudioStoreProduct(plugin, app.name, draft, {
				onProgress: (state) => {
					publishPhases = state.phases;
					publishPercentage = state.percentage;
					publishMessage = state.message;
				}
			});
			if (result.ok === false) {
				error = result.message;
				mode = 'edit';
				return;
			}
			mode = 'done';
			await reloadList();
			console.log('[studio]', 'manage-store-product-published', app.name, result.productId);
		} catch (err) {
			error = err instanceof Error ? err.message : 'Publish failed.';
			mode = 'edit';
		} finally {
			busy = false;
		}
	}
</script>

<div class="manage-store-page">
	{#if view === 'create'}
		<div class="manage-store-page__create">
			<CreateProductFlow
				bind:draft
				{resources}
				{coverImages}
				{coverSrc}
				{paymentConnection}
				{mode}
				{publishPercentage}
				{publishMessage}
				{publishPhases}
				{error}
				{busy}
				{verifyingPayment}
				onBack={() => (view = 'list')}
				{onVerifyPayment}
				{onSaveDraft}
				{onPublish}
				onDone={() => (view = 'list')}
			/>
		</div>
	{:else}
		<ManageStore
			{products}
			{loading}
			{onClose}
			{onBackToHub}
			onNew={openCreate}
			{onSelect}
		/>
	{/if}

	<StoreProductSheet
		bind:open={sheetOpen}
		product={sheetProduct}
		{resources}
		{coverImages}
		busy={sheetBusy}
		error={sheetError}
		onSave={onSheetSave}
	/>
</div>

<style>
	.manage-store-page {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0;
	}

	.manage-store-page__create {
		flex: 1;
		min-height: 0;
		overflow: auto;
		padding: 1.25rem 1.5rem 1.75rem;
	}
</style>

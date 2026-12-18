<script lang="ts">
	import { CreateProductFlow } from '@mdfriday/ui/create-product-flow';
	import {
		emptyCreateProductDraft,
		productPublishPhases,
		type CreateProductDraft,
		type CreateProductMode,
		type PaymentConnectionSummary,
		type PaymentCredentialDraft,
		type PaymentProviderId,
		type ProductPublishPhase,
		type ProductResourceChoice
	} from '@mdfriday/ui/store-shared';
	import type { ImageSearchItem } from '@mdfriday/ui/image-search-dialog';
	import {
		coverPreviewSrc,
		loadCreateProductOptions,
		runPublishProduct,
		saveProductDraft,
		verifyPaymentCredential
	} from '../adapters/create-product';

	interface Props {
		onBack: () => void;
		onPublished?: (productId: string) => void;
	}

	let { onBack, onPublished }: Props = $props();

	let draft = $state<CreateProductDraft>(emptyCreateProductDraft());
	let resources = $state<ProductResourceChoice[]>([]);
	let coverImages = $state<ImageSearchItem[]>([]);
	let paymentConnection = $state<PaymentConnectionSummary | null>(null);
	let mode = $state<CreateProductMode>('edit');
	let publishPercentage = $state(0);
	let publishMessage = $state('');
	let publishPhases = $state<ProductPublishPhase[]>([]);
	let error = $state('');
	let busy = $state(false);
	let verifyingPayment = $state(false);

	const coverSrc = $derived(draft.imagePath ? coverPreviewSrc(draft.imagePath) || null : null);

	$effect(() => {
		let cancelled = false;
		void loadCreateProductOptions()
			.then((options) => {
				if (cancelled) return;
				resources = options.resources;
				paymentConnection = options.paymentConnection;
				coverImages = options.coverImages;
			})
			.catch((err) => {
				console.log('[studio]', 'create-product-options-failed', err);
				if (!cancelled) error = 'Failed to load product options.';
			});
		return () => {
			cancelled = true;
		};
	});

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
			console.log('[studio]', 'product-draft-saved', result.productId);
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
			const result = await runPublishProduct(draft, {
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
			onPublished?.(result.productId);
		} catch (err) {
			error = err instanceof Error ? err.message : 'Publish failed.';
			mode = 'edit';
		} finally {
			busy = false;
		}
	}
</script>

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
	{onBack}
	{onVerifyPayment}
	{onSaveDraft}
	{onPublish}
	onDone={onBack}
/>

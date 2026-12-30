<script lang="ts">
	import { CreateProductFlow } from '@mdfriday/ui/create-product-flow';
	import {
		emptyCreateProductDraft,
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
		localizePublishPhases,
		runPublishProduct,
		savedPaymentCredential as readSavedPaymentCredential,
		verifyPaymentCredential
	} from '../adapters/create-product';

	import type FridayPlugin from '../../../main';
	import { studioT } from '../i18n';
	import {
		buildProgressCopy,
		createProductFlowCopy,
		productResourceChecklistCopy,
		storeCoverPickerCopy
	} from '../copy';

	interface Props {
		plugin: FridayPlugin;
		i18nTick?: number;
		onBack: () => void;
		onPublished?: (productId: string) => void;
	}

	let { plugin, i18nTick = 0, onBack, onPublished }: Props = $props();
	const t = $derived.by(() => {
		void i18nTick;
		return (key: string, params?: Record<string, string | number>) => studioT(plugin, key, params);
	});
	const flowCopy = $derived(createProductFlowCopy(t));
	const checklistCopy = $derived(productResourceChecklistCopy(t));
	const imagePickerCopy = $derived(storeCoverPickerCopy(t));
	const progressCopy = $derived(buildProgressCopy(t));

	let draft = $state<CreateProductDraft>(emptyCreateProductDraft());
	let resources = $state<ProductResourceChoice[]>([]);
	let coverImages = $state<ImageSearchItem[]>([]);
	let paymentConnection = $state<PaymentConnectionSummary | null>(null);
	let savedPaymentCredential = $state<PaymentCredentialDraft | null>(null);
	let mode = $state<CreateProductMode>('edit');
	let publishPercentage = $state(0);
	let publishMessage = $state('');
	let publishPhases = $state<ProductPublishPhase[]>([]);
	let error = $state('');
	let busy = $state(false);
	let verifyingPayment = $state(false);

	const coverSrc = $derived(draft.imagePath ? coverPreviewSrc(draft.imagePath, plugin) || null : null);

	$effect(() => {
		let cancelled = false;
		void loadCreateProductOptions(plugin)
			.then((options) => {
				if (cancelled) return;
				resources = options.resources;
				paymentConnection = options.paymentConnection;
				savedPaymentCredential = options.savedPaymentCredential;
				coverImages = options.coverImages;
			})
			.catch((err) => {
				console.log('[studio]', 'create-product-options-failed', err);
				if (!cancelled) error = t('store_create_failed_options');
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
			paymentConnection = await verifyPaymentCredential(plugin, input);
			savedPaymentCredential = readSavedPaymentCredential(plugin, input.credential.label.trim());
			return savedPaymentCredential;
		} catch (err) {
			const message = err instanceof Error ? err.message : t('store_verify_failed');
			error = message;
			throw err;
		} finally {
			verifyingPayment = false;
		}
	}

	async function onPublish() {
		error = '';
		busy = true;
		mode = 'publishing';
		publishPhases = localizePublishPhases(plugin, draft.billing !== 'free');
		publishPercentage = 4;
		publishMessage = t('store_publish_starting');
		try {
			const result = await runPublishProduct(plugin, draft, {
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
			error = err instanceof Error ? err.message : t('store_publish_failed');
			mode = 'edit';
		} finally {
			busy = false;
		}
	}
</script>

<CreateProductFlow
	copy={flowCopy}
	{checklistCopy}
	{imagePickerCopy}
	{progressCopy}
	bind:draft
	{resources}
	{coverImages}
	{coverSrc}
	{paymentConnection}
	{savedPaymentCredential}
	{mode}
	{publishPercentage}
	{publishMessage}
	{publishPhases}
	{error}
	{busy}
	{verifyingPayment}
	{onBack}
	{onVerifyPayment}
	{onPublish}
	onDone={onBack}
/>

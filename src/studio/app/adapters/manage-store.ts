import type {
	CreateProductDraft,
	ProductResourceChoice,
	StoreProductDetail
} from '@mdfriday/ui/store-shared';
import type { ManageStoreProductItem } from '@mdfriday/ui/manage-store';
import type { WorkspaceStoreProduct } from '@mdfriday/core';
import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';
import {
	coverPreviewSrc,
	loadCreateProductOptions,
	runPublishProduct,
	saveProductDraft,
	verifyPaymentCredential
} from './create-product';
import { loadStudioProjectResourceChoices } from './resources';
import { authToken, manageOperations, workspacePath } from './manage-data';
import { moneyLabel } from './studio-api';

export function storeProductCard(
	product: WorkspaceStoreProduct,
	index: number,
	plugin: FridayPlugin
): ManageStoreProductItem {
	return {
		id: product.id,
		name: product.name,
		description: product.description,
		resourceNames: [...product.resourceNames],
		collectionLabel: product.projectName,
		resourceCount: product.resourceIds.length,
		kind: product.billing === 'recurring' ? 'subscription' : 'digital',
		priceLabel: moneyLabel(product.amountMinor, product.currency),
		salesLabel: '',
		imageUrl: product.imageUrl ? coverPreviewSrc(product.imageUrl, plugin) || undefined : undefined,
		coverTone: index % 6
	};
}

export function storeProductDetail(product: WorkspaceStoreProduct, plugin: FridayPlugin): StoreProductDetail {
	const storedImage = product.imageUrl ?? '';
	const localImage = storedImage && !/^https?:\/\//i.test(storedImage) && !storedImage.startsWith('data:');
	return {
		id: product.id,
		name: product.name,
		description: product.description,
		imagePath: localImage ? storedImage.replace(/^\/+/, '') : '',
		imageUrl: storedImage ? coverPreviewSrc(storedImage, plugin) || undefined : undefined,
		billing: product.amountMinor === 0 ? 'free' : product.billing === 'recurring' ? 'recurring' : 'one_time',
		interval: 'month',
		amount: (product.amountMinor / 100).toFixed(2),
		currency: product.currency === 'EUR' ? 'EUR' : 'USD',
		resourceIds: [...product.resourceIds],
		grantAll: false,
		priceLabel: moneyLabel(product.amountMinor, product.currency),
		salesLabel: '0',
		listings: product.sync
			? [
					{
						providerId: 'creem',
						providerLabel: 'Creem',
						modeLabel: product.sync.mode,
						syncStatus: product.sync.syncStatus === 'synced' ? 'synced' : 'pending',
						refLabel: product.sync.externalProductId
					}
				]
			: []
	};
}

export async function loadStudioStoreProducts(
	plugin: FridayPlugin,
	projectName: string
): Promise<ManageStoreProductItem[]> {
	const ops = manageOperations(plugin);
	if (!ops) return [];
	const products = await ops.listStoreProducts(workspacePath(plugin), projectName, await authToken(plugin));
	return (products ?? []).map((product, index) => storeProductCard(product, index, plugin));
}

/** Products stored in the workspace cache, without a remote request. Null when nothing is cached. */
export async function loadCachedStudioStoreProducts(
	plugin: FridayPlugin,
	projectName: string
): Promise<ManageStoreProductItem[] | null> {
	const ops = manageOperations(plugin);
	if (!ops) return null;
	const products = await ops.listStoreProducts(workspacePath(plugin), projectName, null, true);
	return products ? products.map((product, index) => storeProductCard(product, index, plugin)) : null;
}

export async function loadStudioStoreResources(
	plugin: FridayPlugin,
	projectName: string
): Promise<ProductResourceChoice[]> {
	const resources = await loadStudioProjectResourceChoices(plugin, projectName);
	return resources.map((r) => ({
		id: r.slug,
		slug: r.slug,
		name: r.name,
		pageCount: r.pageCount,
		inProject: r.inProject !== false,
		projectTitle: r.projectTitle
	}));
}

export async function loadStudioCreateProductOptions(
	plugin: FridayPlugin,
	projectName: string
) {
	plugin.currentProjectName = projectName;
	const [options, resources] = await Promise.all([
		loadCreateProductOptions(plugin),
		loadStudioStoreResources(plugin, projectName)
	]);
	return {
		...options,
		resources
	};
}

export async function getStudioStoreProduct(
	plugin: FridayPlugin,
	projectName: string,
	id: string
): Promise<StoreProductDetail | null> {
	const ops = manageOperations(plugin);
	if (!ops) return null;
	const products = (await ops.listStoreProducts(workspacePath(plugin), projectName, await authToken(plugin))) ?? [];
	const product = products.find((item) => item.id === id);
	return product ? storeProductDetail(product, plugin) : null;
}

export async function saveStudioStoreProduct(
	plugin: FridayPlugin,
	projectName: string,
	next: StoreProductDetail
): Promise<{ ok: true } | { ok: false; message: string }> {
	const ops = manageOperations(plugin);
	if (!ops) return { ok: false, message: studioT(plugin, 'store_not_found') };
	const result = await ops.saveProduct(workspacePath(plugin), projectName, await authToken(plugin), {
		id: next.id,
		name: next.name,
		description: next.description,
		resourceIds: next.resourceIds,
		amount: next.amount,
		currency: next.currency,
		imageUrl: next.imagePath || (next.imageUrl && /^https?:\/\//i.test(next.imageUrl) ? next.imageUrl : '')
	});
	if (result.ok) return { ok: true };
	if (result.code === 'need_name') return { ok: false, message: studioT(plugin, 'store_need_name') };
	return { ok: false, message: studioT(plugin, 'store_not_found') };
}

export { saveProductDraft, verifyPaymentCredential, coverPreviewSrc };

export async function publishStudioStoreProduct(
	plugin: FridayPlugin,
	projectName: string,
	draft: CreateProductDraft,
	handlers: Parameters<typeof runPublishProduct>[2]
) {
	plugin.currentProjectName = projectName;
	return runPublishProduct(plugin, draft, handlers, projectName);
}

export async function countStudioStoreProducts(projectName: string, plugin?: FridayPlugin): Promise<number> {
	if (!plugin) return 0;
	return (await loadStudioStoreProducts(plugin, projectName)).length;
}

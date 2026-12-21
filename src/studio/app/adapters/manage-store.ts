import type {
	CreateProductDraft,
	ProductResourceChoice,
	StoreProductDetail
} from '@mdfriday/ui/store-shared';
import type { ManageStoreProductItem } from '@mdfriday/ui/manage-store';
import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';
import {
	coverPreviewSrc,
	loadCreateProductOptions,
	runPublishProduct,
	saveProductDraft,
	verifyPaymentCredential
} from './create-product';
import { loadStudioResources } from './resources';
import { authToken, manageOperations, workspacePath } from './manage-data';
import {
	asArray,
	asNumber,
	asString,
	moneyLabel
} from './studio-api';

function toCard(plugin: FridayPlugin, projectName: string, row: Record<string, unknown>, index: number): ManageStoreProductItem {
	const price = (row.price ?? {}) as Record<string, unknown>;
	const resources = asArray(row.resources);
	return {
		id: asString(row.id),
		name: asString(row.name),
		collectionLabel: projectName,
		resourceCount: resources.length,
		kind: 'digital',
		priceLabel: moneyLabel(asNumber(price.amountMinor), asString(price.currency) || 'USD'),
		salesLabel: studioT(plugin, 'manage_store_one'),
		imageUrl: asString(row.imageUrl) || undefined,
		coverTone: index % 6
	};
}

export async function loadStudioStoreProducts(
	plugin: FridayPlugin,
	projectName: string
): Promise<ManageStoreProductItem[]> {
	const ops = manageOperations(plugin);
	if (!ops) return [];
	const rows = await ops.listProducts(workspacePath(plugin), projectName, await authToken(plugin));
	return (rows ?? []).map((row, index) => toCard(plugin, projectName, row, index));
}

/** Products stored in the workspace cache, without a remote request. Null when nothing is cached. */
export async function loadCachedStudioStoreProducts(
	plugin: FridayPlugin,
	projectName: string
): Promise<ManageStoreProductItem[] | null> {
	const ops = manageOperations(plugin);
	if (!ops) return null;
	const rows = await ops.listProducts(workspacePath(plugin), projectName, null, true);
	return rows ? rows.map((row, index) => toCard(plugin, projectName, row, index)) : null;
}

export async function loadStudioStoreResources(
	plugin: FridayPlugin,
	projectName: string
): Promise<ProductResourceChoice[]> {
	const resources = await loadStudioResources(plugin, projectName);
	return resources.map((r) => ({
		id: r.slug,
		slug: r.slug,
		name: r.name,
		pageCount: r.pageCount,
		inProject: r.inProject !== false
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
	const rows = (await ops.listProducts(workspacePath(plugin), projectName, await authToken(plugin))) ?? [];
	const row = rows.find((item) => asString(item.id) === id);
	if (!row) return null;
	const price = (row.price ?? {}) as Record<string, unknown>;
	const resources = asArray(row.resources);
	return {
		id: asString(row.id),
		name: asString(row.name),
		description: asString(row.summary),
		imagePath: '',
		imageUrl: asString(row.imageUrl) || undefined,
		billing: asNumber(price.amountMinor) === 0 ? 'free' : 'one_time',
		interval: 'month',
		amount: (asNumber(price.amountMinor) / 100).toFixed(2),
		currency: asString(price.currency) === 'EUR' ? 'EUR' : 'USD',
		resourceIds: resources.map((r) => asString(r.slug) || asString(r.id)),
		grantAll: false,
		priceLabel: moneyLabel(asNumber(price.amountMinor), asString(price.currency) || 'USD'),
		salesLabel: '0',
		listings: []
	};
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
		currency: next.currency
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

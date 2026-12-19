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
import { loadStudioResources, resourceIdBySlug } from './resources';
import {
	asArray,
	asNumber,
	asString,
	moneyLabel,
	resolveStudioProjectId,
	studioApi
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
	const projectId = await resolveStudioProjectId(plugin, projectName);
	if (!projectId) return [];
	const res = await studioApi(plugin, 'GET', `/v1/projects/${encodeURIComponent(projectId)}/products`);
	return asArray(res.json?.products).map((row, index) => toCard(plugin, projectName, row, index));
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
	const projectId = await resolveStudioProjectId(plugin, projectName);
	if (!projectId) return null;
	const res = await studioApi(plugin, 'GET', `/v1/projects/${encodeURIComponent(projectId)}/products`);
	const row = asArray(res.json?.products).find((item) => asString(item.id) === id);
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
	const projectId = await resolveStudioProjectId(plugin, projectName);
	if (!projectId) return { ok: false, message: studioT(plugin, 'store_not_found') };
	if (!next.name.trim()) return { ok: false, message: studioT(plugin, 'store_need_name') };
	const resourceIds: string[] = [];
	for (const slug of next.resourceIds) {
		const id = await resourceIdBySlug(plugin, projectName, slug);
		if (id) resourceIds.push(id);
	}
	const patched = await studioApi(
		plugin,
		'PATCH',
		`/v1/projects/${encodeURIComponent(projectId)}/products/${encodeURIComponent(next.id)}`,
		{
			name: next.name.trim(),
			summary: next.description.trim(),
			resourceIds,
			amountMinor: Math.round(Number(next.amount) * 100),
			currency: next.currency
		}
	);
	if (patched.status !== 200) return { ok: false, message: studioT(plugin, 'store_not_found') };
	return { ok: true };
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

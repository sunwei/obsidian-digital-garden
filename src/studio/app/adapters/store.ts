import type {
	ProductResourceChoice,
	StoreOverview,
	StoreProductCard,
	StoreProductDetail
} from '@mdfriday/ui/store-shared';
import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';
import { loadStudioResources } from './resources';
import {
	asArray,
	asNumber,
	asString,
	listStudioRemoteProjects,
	moneyLabel,
	resolveStudioProjectId,
	studioApi
} from './studio-api';
import { coverPreviewSrc } from './create-product';

function priceOf(row: Record<string, unknown>): { amountMinor: number; currency: string } {
	const price = (row.price ?? {}) as Record<string, unknown>;
	return { amountMinor: asNumber(price.amountMinor), currency: asString(price.currency) || 'USD' };
}

function toCard(projectName: string, row: Record<string, unknown>, index: number): StoreProductCard {
	const price = priceOf(row);
	const resources = asArray(row.resources);
	return {
		id: asString(row.id),
		name: asString(row.name),
		collectionLabel: projectName,
		resourceCount: resources.length,
		kind: 'digital',
		priceLabel: moneyLabel(price.amountMinor, price.currency),
		salesLabel: '0',
		imageUrl: asString(row.imageUrl) || undefined,
		coverTone: index % 6
	};
}

function toDetail(row: Record<string, unknown>): StoreProductDetail {
	const price = priceOf(row);
	const resources = asArray(row.resources);
	const sync = (row.sync ?? {}) as Record<string, unknown>;
	return {
		id: asString(row.id),
		name: asString(row.name),
		description: asString(row.summary),
		imagePath: '',
		imageUrl: asString(row.imageUrl) || undefined,
		billing: price.amountMinor === 0 ? 'free' : 'one_time',
		interval: 'month',
		amount: (price.amountMinor / 100).toFixed(2),
		currency: price.currency === 'EUR' ? 'EUR' : 'USD',
		resourceIds: resources.map((r) => asString(r.slug) || asString(r.id)),
		grantAll: false,
		priceLabel: moneyLabel(price.amountMinor, price.currency),
		salesLabel: '0',
		listings: sync.externalProductId
			? [
					{
						providerId: 'creem',
						providerLabel: 'Creem',
						modeLabel: asString(sync.mode) || 'test',
						syncStatus: asString(sync.syncStatus) === 'synced' ? 'synced' : 'pending',
						refLabel: asString(sync.externalProductId)
					}
				]
			: []
	};
}

async function loadAllProducts(plugin: FridayPlugin) {
	const projects = await listStudioRemoteProjects(plugin);
	const items: Array<{ projectName: string; projectId: string; row: Record<string, unknown> }> = [];
	for (const project of projects) {
		const res = await studioApi(plugin, 'GET', `/v1/projects/${encodeURIComponent(project.id)}/products`);
		for (const row of asArray(res.json?.products)) {
			items.push({ projectName: project.name, projectId: project.id, row });
		}
	}
	return items;
}

export async function loadStoreOverview(plugin: FridayPlugin): Promise<StoreOverview> {
	const items = await loadAllProducts(plugin);
	let orders = 0;
	let revenue = 0;
	for (const project of await listStudioRemoteProjects(plugin)) {
		const sales = await studioApi(plugin, 'GET', `/v1/projects/${encodeURIComponent(project.id)}/sales`);
		const rows = asArray(sales.json?.orders);
		orders += rows.length;
		revenue += rows.reduce((sum, row) => sum + asNumber(row.amountMinor), 0);
	}
	return {
		metrics: [
			{
				id: 'products',
				label: studioT(plugin, 'store_metric_products'),
				value: String(items.length),
				hint: studioT(plugin, 'store_metric_products_hint')
			},
			{
				id: 'orders',
				label: studioT(plugin, 'store_metric_orders'),
				value: String(orders),
				hint: studioT(plugin, 'store_metric_orders_hint')
			},
			{
				id: 'revenue',
				label: studioT(plugin, 'store_metric_revenue'),
				value: moneyLabel(revenue),
				hint: studioT(plugin, 'store_metric_revenue_hint'),
				tone: 'up'
			},
			{
				id: 'customers',
				label: studioT(plugin, 'store_metric_customers'),
				value: String(orders),
				hint: studioT(plugin, 'store_metric_customers_hint')
			}
		],
		products: items.map((item, index) => toCard(item.projectName, item.row, index))
	};
}

export async function getStoreProductDetail(
	plugin: FridayPlugin,
	id: string
): Promise<StoreProductDetail | null> {
	const items = await loadAllProducts(plugin);
	const found = items.find((item) => asString(item.row.id) === id);
	return found ? toDetail(found.row) : null;
}

export async function listStoreResources(plugin: FridayPlugin): Promise<ProductResourceChoice[]> {
	const projects = await listStudioRemoteProjects(plugin);
	const out: ProductResourceChoice[] = [];
	for (const project of projects) {
		const resources = await loadStudioResources(plugin, project.name);
		for (const resource of resources) {
			out.push({
				id: resource.slug,
				slug: resource.slug,
				name: resource.name,
				pageCount: resource.pageCount,
				inProject: true
			});
		}
	}
	return out;
}

export function listStoreCoverImages(): Array<{ path: string; src: string }> {
	return [{ path: 'Assets/covers/masterclass.png', src: coverPreviewSrc('Assets/covers/masterclass.png') }];
}

export async function saveStoreProductDetail(
	plugin: FridayPlugin,
	next: StoreProductDetail
): Promise<{ ok: true } | { ok: false; message: string }> {
	const items = await loadAllProducts(plugin);
	const found = items.find((item) => asString(item.row.id) === next.id);
	if (!found) return { ok: false, message: studioT(plugin, 'store_not_found') };
	if (!next.name.trim()) return { ok: false, message: studioT(plugin, 'store_need_name') };
	const resourceIds: string[] = [];
	for (const slug of next.resourceIds) {
		const resources = await loadStudioResources(plugin, found.projectName);
		const match = resources.find((r) => r.slug === slug);
		const remote = await studioApi(
			plugin,
			'GET',
			`/v1/projects/${encodeURIComponent(found.projectId)}/resources`
		);
		const row = asArray(remote.json?.resources).find(
			(item) => asString(item.slug) === slug || asString(item.id) === slug
		);
		if (row) resourceIds.push(asString(row.id));
		else if (match) resourceIds.push(slug);
	}
	const patched = await studioApi(
		plugin,
		'PATCH',
		`/v1/projects/${encodeURIComponent(found.projectId)}/products/${encodeURIComponent(next.id)}`,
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

export { resolveStudioProjectId };

import type {
	ProductResourceChoice,
	StoreOverview,
	StoreProductCard,
	StoreProductDetail
} from '@mdfriday/ui/store-shared';
import type { WorkspaceStoreOverview } from '@mdfriday/core';
import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';
import { moneyLabel } from './studio-api';
import { listProductCoverImages } from './create-product';
import { authToken, manageOperations, workspacePath } from './manage-data';
import { storeProductCard, storeProductDetail } from './manage-store';

export type StorePageData = StoreOverview & {
	resources: ProductResourceChoice[];
};

function toPageData(plugin: FridayPlugin, overview: WorkspaceStoreOverview): StorePageData {
	const products: StoreProductCard[] = overview.products.map((product, index) =>
		storeProductCard(product, index, plugin)
	);
	return {
		metrics: [
			{
				id: 'products',
				label: studioT(plugin, 'store_metric_products'),
				value: String(products.length),
				hint: studioT(plugin, 'store_metric_products_hint')
			},
			{
				id: 'orders',
				label: studioT(plugin, 'store_metric_orders'),
				value: String(overview.orderCount),
				hint: studioT(plugin, 'store_metric_orders_hint')
			},
			{
				id: 'revenue',
				label: studioT(plugin, 'store_metric_revenue'),
				value: moneyLabel(overview.revenueMinor),
				hint: studioT(plugin, 'store_metric_revenue_hint'),
				tone: 'up'
			},
			{
				id: 'customers',
				label: studioT(plugin, 'store_metric_customers'),
				value: String(overview.orderCount),
				hint: studioT(plugin, 'store_metric_customers_hint')
			}
		],
		products,
		resources: overview.resources.map((resource) => ({
			id: resource.id,
			slug: resource.slug,
			name: resource.name,
			pageCount: resource.pageCount,
			inProject: true,
			projectTitle: resource.projectTitle
		}))
	};
}

/** Store data for every project, loaded through the core service and its workspace cache. */
export async function loadStoreOverview(plugin: FridayPlugin): Promise<StorePageData> {
	const ops = manageOperations(plugin);
	if (!ops) return toPageData(plugin, { products: [], resources: [], orderCount: 0, revenueMinor: 0 });
	const overview = await ops.loadStoreOverview(workspacePath(plugin), await authToken(plugin));
	return toPageData(plugin, overview ?? { products: [], resources: [], orderCount: 0, revenueMinor: 0 });
}

/** Store data already stored in the workspace cache, without a remote request. Null when nothing is cached. */
export async function loadCachedStoreOverview(plugin: FridayPlugin): Promise<StorePageData | null> {
	const ops = manageOperations(plugin);
	if (!ops) return null;
	const overview = await ops.loadStoreOverview(workspacePath(plugin), null, { cachedOnly: true });
	return overview ? toPageData(plugin, overview) : null;
}

export async function getStoreProductDetail(
	plugin: FridayPlugin,
	id: string
): Promise<StoreProductDetail | null> {
	const ops = manageOperations(plugin);
	if (!ops) return null;
	const product = await ops.getStoreProduct(workspacePath(plugin), id, await authToken(plugin));
	return product ? storeProductDetail(product, plugin) : null;
}

export function listStoreCoverImages(plugin: FridayPlugin): Array<{ path: string; src: string }> {
	return listProductCoverImages(plugin);
}

export async function saveStoreProductDetail(
	plugin: FridayPlugin,
	next: StoreProductDetail
): Promise<{ ok: true } | { ok: false; message: string }> {
	const ops = manageOperations(plugin);
	if (!ops) return { ok: false, message: studioT(plugin, 'store_not_found') };
	const result = await ops.saveStoreProduct(workspacePath(plugin), await authToken(plugin), {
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

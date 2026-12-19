/**
 * Studio Manage Store adapter (project entry).
 *
 * Fake catalog for UI flow. Swap bodies to real commerce-service later:
 *   loadStudioStoreProducts  → resolve projectId + listOffers
 *   getStudioStoreProduct    → GET /v1/projects/:id/offers/:offerId
 *   saveStudioStoreProduct   → PATCH offer (name, summary, imageUrl, grants, prices)
 *   publishStudioStoreProduct → createOffer + syncOffer
 *
 * Real POST /v1/projects/:id/offers:
 *   {
 *     name, summary?, imageUrl?,
 *     grants: [{ scope }] | [{ scope: '*' }],
 *     prices: [{ billing: one_time|recurring, interval?, amount: { amountMinor, currency } }]
 *   }
 * Then POST .../offers/:id/sync (listing sync, best-effort).
 *
 * Resources come from this project's Access scopes (listScopes / Manage Resources).
 * Payment connection is account-level (reuse create-product verify).
 */
import type {
	CreateProductDraft,
	ProductResourceChoice,
	StoreProductCard,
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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type ProductRecord = StoreProductDetail & {
	collectionLabel: string;
	kind: StoreProductCard['kind'];
	coverTone: number;
};

const catalogs = new Map<string, ProductRecord[]>();

function seedProducts(projectName: string): ProductRecord[] {
	return [
		{
			id: 'prod-masterclass',
			name: 'Digital Garden Masterclass',
			description: 'A practical guide to building your own digital garden.',
			imagePath: 'Assets/covers/masterclass.png',
			imageUrl: coverPreviewSrc('Assets/covers/masterclass.png'),
			collectionLabel: projectName,
			kind: 'digital',
			billing: 'one_time',
			interval: 'month',
			amount: '49.00',
			currency: 'USD',
			resourceIds: ['member-guide', 'library', 'welcome'],
			grantAll: false,
			priceLabel: '$49.00',
			salesLabel: '126 orders',
			coverTone: 0,
			listings: [
				{
					providerId: 'creem',
					providerLabel: 'Creem',
					modeLabel: 'Live mode',
					syncStatus: 'synced',
					refLabel: 'prod_creem_masterclass'
				}
			]
		},
		{
			id: 'prod-vip',
			name: 'VIP archive access',
			description: 'Monthly access to the VIP archive.',
			imagePath: 'Assets/covers/vip.png',
			imageUrl: coverPreviewSrc('Assets/covers/vip.png'),
			collectionLabel: projectName,
			kind: 'subscription',
			billing: 'recurring',
			interval: 'month',
			amount: '9.00',
			currency: 'USD',
			resourceIds: ['vip', 'library'],
			grantAll: false,
			priceLabel: '$9.00/mo',
			salesLabel: '48 customers',
			coverTone: 3,
			listings: [
				{
					providerId: 'creem',
					providerLabel: 'Creem',
					modeLabel: 'Live mode',
					syncStatus: 'synced',
					refLabel: 'prod_creem_vip'
				}
			]
		}
	];
}

function catalogFor(projectName: string): ProductRecord[] {
	const key = projectName || '_';
	let list = catalogs.get(key);
	if (!list) {
		list = seedProducts(projectName);
		catalogs.set(key, list);
	}
	return list;
}

function localizeSalesLabel(plugin: FridayPlugin, label: string): string {
	const orders = /^(\d+)\s+orders$/i.exec(label);
	if (orders) return studioT(plugin, 'store_sales_orders', { count: Number(orders[1]) });
	const customers = /^(\d+)\s+customers$/i.exec(label);
	if (customers) return studioT(plugin, 'store_sales_customers', { count: Number(customers[1]) });
	return label;
}

function localizeModeLabel(plugin: FridayPlugin, label?: string): string | undefined {
	if (!label) return label;
	if (label === 'Live mode' || label === studioT(plugin, 'store_mode_live')) {
		return studioT(plugin, 'store_mode_live');
	}
	if (label === 'Test mode' || label === studioT(plugin, 'store_mode_test')) {
		return studioT(plugin, 'store_mode_test');
	}
	return label;
}

function localizePriceLabel(plugin: FridayPlugin, product: StoreProductDetail): string {
	if (product.billing === 'free' || product.priceLabel === 'Free') {
		return studioT(plugin, 'store_free');
	}
	return product.priceLabel;
}

function toCard(plugin: FridayPlugin, product: ProductRecord): ManageStoreProductItem {
	return {
		id: product.id,
		name: product.name,
		collectionLabel: product.collectionLabel,
		resourceCount: product.grantAll ? 0 : product.resourceIds.length,
		grantAll: product.grantAll,
		kind: product.kind,
		priceLabel: localizePriceLabel(plugin, product),
		salesLabel: localizeSalesLabel(plugin, product.salesLabel),
		imageUrl: product.imageUrl,
		coverTone: product.coverTone
	};
}

function formatPriceLabel(
	plugin: FridayPlugin,
	draft: {
		billing: StoreProductDetail['billing'];
		interval: StoreProductDetail['interval'];
		amount: string;
		currency: StoreProductDetail['currency'];
	}
): string {
	if (draft.billing === 'free') return studioT(plugin, 'store_free');
	const amount = Number(draft.amount);
	const value = Number.isFinite(amount) ? amount.toFixed(2) : draft.amount;
	const prefix = draft.currency === 'EUR' ? '€' : '$';
	if (draft.billing === 'recurring') {
		return `${prefix}${value}/${draft.interval === 'year' ? 'yr' : 'mo'}`;
	}
	return `${prefix}${value}`;
}

export async function loadStudioStoreProducts(
	plugin: FridayPlugin,
	projectName: string
): Promise<ManageStoreProductItem[]> {
	await sleep(140);
	return catalogFor(projectName).map((product) => toCard(plugin, product));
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
	const [options, resources] = await Promise.all([
		loadCreateProductOptions(),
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
	await sleep(80);
	const product = catalogFor(projectName).find((p) => p.id === id);
	if (!product) return null;
	return {
		id: product.id,
		name: product.name,
		description: product.description,
		imagePath: product.imagePath,
		imageUrl: product.imageUrl,
		billing: product.billing,
		interval: product.interval,
		amount: product.amount,
		currency: product.currency,
		resourceIds: [...product.resourceIds],
		grantAll: product.grantAll,
		priceLabel: localizePriceLabel(plugin, product),
		salesLabel: localizeSalesLabel(plugin, product.salesLabel),
		listings: product.listings.map((l) => ({
			...l,
			modeLabel: localizeModeLabel(plugin, l.modeLabel)
		}))
	};
}

export async function saveStudioStoreProduct(
	plugin: FridayPlugin,
	projectName: string,
	next: StoreProductDetail
): Promise<{ ok: true } | { ok: false; message: string }> {
	await sleep(280);
	const list = catalogFor(projectName);
	const idx = list.findIndex((p) => p.id === next.id);
	if (idx < 0) return { ok: false, message: studioT(plugin, 'store_not_found') };
	if (!next.name.trim()) return { ok: false, message: studioT(plugin, 'store_need_name') };
	const current = list[idx]!;
	list[idx] = {
		...current,
		name: next.name.trim(),
		description: next.description.trim(),
		imagePath: next.imagePath,
		imageUrl: coverPreviewSrc(next.imagePath) || next.imageUrl || current.imageUrl,
		billing: next.billing,
		interval: next.interval,
		amount: next.amount,
		currency: next.currency,
		resourceIds: [...next.resourceIds],
		grantAll: next.grantAll,
		priceLabel: formatPriceLabel(plugin, next),
		salesLabel: next.salesLabel,
		listings: next.listings.map((l) => ({ ...l })),
		kind: next.billing === 'recurring' ? 'subscription' : 'digital'
	};
	return { ok: true };
}

export { saveProductDraft, verifyPaymentCredential, coverPreviewSrc };

export async function publishStudioStoreProduct(
	plugin: FridayPlugin,
	projectName: string,
	draft: CreateProductDraft,
	handlers: Parameters<typeof runPublishProduct>[2]
) {
	const result = await runPublishProduct(plugin, draft, handlers);
	if (result.ok === false) return result;
	const list = catalogFor(projectName);
	const record: ProductRecord = {
		id: result.productId,
		name: draft.name.trim(),
		description: draft.description.trim(),
		imagePath: draft.imagePath,
		imageUrl: coverPreviewSrc(draft.imagePath),
		collectionLabel: projectName,
		kind: draft.billing === 'recurring' ? 'subscription' : 'digital',
		billing: draft.billing,
		interval: draft.interval,
		amount: draft.amount,
		currency: draft.currency,
		resourceIds: [...draft.resourceIds],
		grantAll: draft.grantAll,
		priceLabel: formatPriceLabel(plugin, draft),
		salesLabel: '0 orders',
		coverTone: list.length % 6,
		listings:
			draft.billing === 'free'
				? []
				: [
						{
							providerId: 'creem',
							providerLabel: 'Creem',
							modeLabel: 'Test mode',
							syncStatus: 'synced'
						}
					]
	};
	list.unshift(record);
	return result;
}

export function countStudioStoreProducts(projectName: string): number {
	return catalogFor(projectName).length;
}

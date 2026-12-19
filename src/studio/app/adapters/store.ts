/**
 * Fake Store adapter for Studio UI development.
 * Replace with commerce / catalog APIs later.
 */
import type {
	ProductResourceChoice,
	StoreOverview,
	StoreProductCard,
	StoreProductDetail
} from '@mdfriday/ui/store-shared';
import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Offline-safe cover art for Studio smoke data. */
function coverDataUri(opts: {
	title: string;
	subtitle: string;
	bg: string;
	accent: string;
	fg?: string;
}): string {
	const fg = opts.fg ?? '#f8fafc';
	const title = opts.title.replace(/&/g, '&amp;').replace(/</g, '&lt;');
	const subtitle = opts.subtitle.replace(/&/g, '&amp;').replace(/</g, '&lt;');
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400">
<defs>
  <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0%" stop-color="${opts.bg}"/>
    <stop offset="100%" stop-color="${opts.accent}"/>
  </linearGradient>
</defs>
<rect width="640" height="400" fill="url(#g)"/>
<rect x="36" y="36" width="568" height="328" rx="18" fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.18)"/>
<text x="64" y="160" fill="${fg}" font-family="Georgia, serif" font-size="34" font-weight="700">${title}</text>
<text x="64" y="210" fill="${fg}" fill-opacity="0.78" font-family="system-ui, sans-serif" font-size="18">${subtitle}</text>
</svg>`;
	return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

type ProductRecord = StoreProductDetail & {
	collectionLabel: string;
	kind: StoreProductCard['kind'];
	coverTone: number;
};

const RESOURCES: ProductResourceChoice[] = [
	{
		id: 'member-guide',
		slug: 'member-guide',
		name: 'Member guide',
		pageCount: 3,
		inProject: true
	},
	{
		id: 'library',
		slug: 'library',
		name: 'Library',
		pageCount: 12,
		inProject: true
	},
	{
		id: 'welcome',
		slug: 'welcome',
		name: 'Welcome',
		pageCount: 1,
		inProject: true
	},
	{
		id: 'templates',
		slug: 'templates',
		name: 'Publish templates',
		pageCount: 0,
		inProject: false
	},
	{
		id: 'essay-pack',
		slug: 'essay-pack',
		name: 'Essay pack',
		pageCount: 4,
		inProject: true
	},
	{
		id: 'vip',
		slug: 'vip',
		name: 'VIP archive',
		pageCount: 0,
		inProject: false
	}
];

const COVER_IMAGES = [
	{
		path: 'Assets/covers/masterclass.png',
		src: coverDataUri({
			title: 'Digital Garden',
			subtitle: 'Masterclass',
			bg: '#0f766e',
			accent: '#134e4a'
		})
	},
	{
		path: 'Assets/covers/productivity.png',
		src: coverDataUri({
			title: 'Productivity',
			subtitle: 'Code',
			bg: '#1e3a5f',
			accent: '#0f172a'
		})
	},
	{
		path: 'Assets/covers/guidebook.png',
		src: coverDataUri({
			title: "Engineer's",
			subtitle: 'Guidebook',
			bg: '#111827',
			accent: '#374151'
		})
	},
	{
		path: 'Assets/covers/vip.png',
		src: coverDataUri({
			title: 'VIP',
			subtitle: 'Membership',
			bg: '#92400e',
			accent: '#78350f',
			fg: '#fffbeb'
		})
	},
	{
		path: 'Assets/covers/essay.png',
		src: coverDataUri({
			title: 'Essay pack',
			subtitle: '4 resources',
			bg: '#4c1d95',
			accent: '#1e1b4b'
		})
	},
	{
		path: 'Assets/covers/templates.png',
		src: coverDataUri({
			title: 'Templates',
			subtitle: 'Publish kit',
			bg: '#155e75',
			accent: '#083344'
		})
	}
];

const PRODUCTS: ProductRecord[] = [
	{
		id: 'prod-masterclass',
		name: 'Digital Garden Masterclass',
		description: 'A practical guide to building your own digital garden.',
		imagePath: 'Assets/covers/masterclass.png',
		imageUrl: COVER_IMAGES[0].src,
		collectionLabel: 'Digital Garden',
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
		id: 'prod-productivity',
		name: 'The Productivity Code',
		description: 'Systems for deep work and shipping.',
		imagePath: 'Assets/covers/productivity.png',
		imageUrl: COVER_IMAGES[1].src,
		collectionLabel: 'Books',
		kind: 'digital',
		billing: 'one_time',
		interval: 'month',
		amount: '29.00',
		currency: 'USD',
		resourceIds: ['essay-pack'],
		grantAll: false,
		priceLabel: '$29.00',
		salesLabel: '84 orders',
		coverTone: 1,
		listings: [
			{
				providerId: 'creem',
				providerLabel: 'Creem',
				modeLabel: 'Live mode',
				syncStatus: 'synced',
				refLabel: 'prod_creem_productivity'
			}
		]
	},
	{
		id: 'prod-guidebook',
		name: "The Software Engineer's Guidebook",
		description: 'Career and craft notes for engineers.',
		imagePath: 'Assets/covers/guidebook.png',
		imageUrl: COVER_IMAGES[2].src,
		collectionLabel: 'Books',
		kind: 'digital',
		billing: 'one_time',
		interval: 'month',
		amount: '39.00',
		currency: 'USD',
		resourceIds: ['library'],
		grantAll: false,
		priceLabel: '$39.00',
		salesLabel: '62 orders',
		coverTone: 2,
		listings: [
			{
				providerId: 'creem',
				providerLabel: 'Creem',
				modeLabel: 'Test mode',
				syncStatus: 'pending'
			}
		]
	},
	{
		id: 'prod-vip',
		name: 'VIP Membership',
		description: 'Monthly access to the VIP archive.',
		imagePath: 'Assets/covers/vip.png',
		imageUrl: COVER_IMAGES[3].src,
		collectionLabel: 'Membership',
		kind: 'subscription',
		billing: 'recurring',
		interval: 'month',
		amount: '9.00',
		currency: 'USD',
		resourceIds: ['vip', 'library', 'member-guide', 'welcome', 'essay-pack'],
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
	},
	{
		id: 'prod-essay-pack',
		name: 'Essay pack',
		description: 'A bundle of published essays.',
		imagePath: 'Assets/covers/essay.png',
		imageUrl: COVER_IMAGES[4].src,
		collectionLabel: 'Digital Garden',
		kind: 'digital',
		billing: 'one_time',
		interval: 'month',
		amount: '19.00',
		currency: 'USD',
		resourceIds: ['essay-pack'],
		grantAll: false,
		priceLabel: '$19.00',
		salesLabel: '210 orders',
		coverTone: 4,
		listings: [
			{
				providerId: 'creem',
				providerLabel: 'Creem',
				modeLabel: 'Live mode',
				syncStatus: 'synced'
			}
		]
	},
	{
		id: 'prod-templates',
		name: 'Publish templates',
		description: 'Ready-to-use publish templates.',
		imagePath: 'Assets/covers/templates.png',
		imageUrl: COVER_IMAGES[5].src,
		collectionLabel: 'Tools',
		kind: 'digital',
		billing: 'one_time',
		interval: 'month',
		amount: '24.00',
		currency: 'USD',
		resourceIds: ['templates'],
		grantAll: false,
		priceLabel: '$24.00',
		salesLabel: '97 orders',
		coverTone: 5,
		listings: [
			{
				providerId: 'creem',
				providerLabel: 'Creem',
				modeLabel: 'Live mode',
				syncStatus: 'failed'
			}
		]
	}
];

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

function toCard(plugin: FridayPlugin, product: ProductRecord): StoreProductCard {
	return {
		id: product.id,
		name: product.name,
		collectionLabel: product.collectionLabel,
		resourceCount: product.grantAll ? RESOURCES.length : product.resourceIds.length,
		kind: product.kind,
		priceLabel: localizePriceLabel(plugin, product),
		salesLabel: localizeSalesLabel(plugin, product.salesLabel),
		imageUrl: product.imageUrl,
		coverTone: product.coverTone
	};
}

function formatPriceLabel(plugin: FridayPlugin, product: StoreProductDetail): string {
	if (product.billing === 'free') return studioT(plugin, 'store_free');
	const amount = Number(product.amount);
	const value = Number.isFinite(amount) ? amount.toFixed(2) : product.amount;
	const prefix = product.currency === 'EUR' ? '€' : '$';
	if (product.billing === 'recurring') {
		return `${prefix}${value}/${product.interval === 'year' ? 'yr' : 'mo'}`;
	}
	return `${prefix}${value}`;
}

export async function loadStoreOverview(plugin: FridayPlugin): Promise<StoreOverview> {
	await sleep(140);
	return {
		metrics: [
			{
				id: 'products',
				label: studioT(plugin, 'store_metric_products'),
				value: String(PRODUCTS.length),
				hint: studioT(plugin, 'store_metric_products_hint')
			},
			{
				id: 'orders',
				label: studioT(plugin, 'store_metric_orders'),
				value: '328',
				hint: studioT(plugin, 'store_metric_orders_hint')
			},
			{
				id: 'revenue',
				label: studioT(plugin, 'store_metric_revenue'),
				value: '$8,420',
				hint: studioT(plugin, 'store_metric_revenue_hint'),
				tone: 'up'
			},
			{
				id: 'customers',
				label: studioT(plugin, 'store_metric_customers'),
				value: '186',
				hint: studioT(plugin, 'store_metric_customers_hint')
			}
		],
		products: PRODUCTS.map((product) => toCard(plugin, product))
	};
}

export async function getStoreProductDetail(
	plugin: FridayPlugin,
	id: string
): Promise<StoreProductDetail | null> {
	await sleep(100);
	const product = PRODUCTS.find((p) => p.id === id);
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

export function listStoreResources(): ProductResourceChoice[] {
	return RESOURCES.map((r) => ({ ...r }));
}

export function listStoreCoverImages(): Array<{ path: string; src: string }> {
	return COVER_IMAGES.map((i) => ({ ...i }));
}

export async function saveStoreProductDetail(
	plugin: FridayPlugin,
	next: StoreProductDetail
): Promise<{ ok: true } | { ok: false; message: string }> {
	await sleep(280);
	const idx = PRODUCTS.findIndex((p) => p.id === next.id);
	if (idx < 0) return { ok: false, message: studioT(plugin, 'store_not_found') };
	if (!next.name.trim()) return { ok: false, message: studioT(plugin, 'store_need_name') };

	const cover = COVER_IMAGES.find((i) => i.path === next.imagePath);
	const current = PRODUCTS[idx];
	PRODUCTS[idx] = {
		...current,
		name: next.name.trim(),
		description: next.description.trim(),
		imagePath: next.imagePath,
		imageUrl: cover?.src || next.imageUrl || current.imageUrl,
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

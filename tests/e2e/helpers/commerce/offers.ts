import type { CommerceApi } from './api.ts';
import { creemTestRequest } from './creem.ts';
import { sanitizeLog } from './sanitize.ts';

export type OfferPrice = {
	id: string;
	billing: string;
	interval?: string | null;
	listings?: { syncStatus: string; lastError: string | null; providerProductRef?: string | null }[];
};

export type OfferIssue = { reason: string; scope?: string; offerId?: string; message?: string };

export type OfferBody = {
	id: string;
	name: string;
	status: string;
	sellable?: boolean;
	issues?: OfferIssue[];
	prices: OfferPrice[];
};

export type ScopeBody = {
	id?: string;
	slug: string;
	name?: string;
	pageCount?: number;
	epoch?: number;
	reused?: boolean;
};

export type ConnectionBody = {
	id: string;
	provider: string;
	mode: string;
	status: string;
	merchantName?: string | null;
	webhook?: { mode?: string; url?: string };
	webhookUrl?: string;
};

type ProductBody = {
	id: string;
	name: string;
	status: string;
	price?: { id?: string; billing?: string; amountMinor?: number; currency?: string } | null;
	sync?: { syncStatus?: string; checkoutUrl?: string | null; externalProductId?: string | null } | null;
	resources?: Array<{ id: string; slug: string }>;
};

function asOffer(product: ProductBody): OfferBody {
	const synced = product.sync?.syncStatus === 'synced' && Boolean(product.sync.checkoutUrl);
	const sellable = product.status === 'active' && synced;
	return {
		id: product.id,
		name: product.name,
		status: product.status,
		sellable,
		issues: sellable ? [] : [{ reason: 'offer_not_ready' }],
		prices: [
			{
				id: product.id,
				billing: product.price?.billing ?? 'one_time',
				listings: [{ syncStatus: synced ? 'synced' : 'pending', lastError: null }],
			},
		],
	};
}

async function resourceIdBySlug(
	api: CommerceApi,
	token: string,
	projectId: string,
	slug: string,
): Promise<string> {
	const listed = await api<{ resources: Array<{ id: string; slug: string }> }>(
		'GET',
		`/v1/projects/${projectId}/resources`,
		{ token },
	);
	const found = listed.body.resources.find((row) => row.slug === slug);
	if (!found) throw new Error(`resource ${slug} missing`);
	return found.id;
}

export async function syncOffer(
	api: CommerceApi,
	token: string,
	projectId: string,
	offerId: string,
): Promise<OfferBody> {
	return getOffer(api, token, projectId, offerId);
}

export async function putCommerceSettings(
	_api: CommerceApi,
	_token: string,
	_projectId: string,
	_opts: { contactEmail: string; senderName: string },
): Promise<void> {
	// MVP store settings stay on the published site; payment keys stay on this device.
}

/** POST /resources — Studio resource create (idempotent by slug). */
export async function createProjectScope(
	api: CommerceApi,
	token: string,
	projectId: string,
	opts: { slug: string; name?: string },
): Promise<ScopeBody> {
	const listed = await api<{ resources: Array<{ id: string; slug: string; title?: string; pageCount?: number }> }>(
		'GET',
		`/v1/projects/${projectId}/resources`,
		{ token },
	);
	const existing = listed.body.resources.find((row) => row.slug === opts.slug);
	if (existing) {
		return {
			id: existing.id,
			slug: existing.slug,
			name: existing.title ?? opts.name ?? opts.slug,
			pageCount: existing.pageCount ?? 0,
			reused: true,
		};
	}
	const res = await api<{ id: string; slug: string; title?: string; pageCount?: number }>(
		'POST',
		`/v1/projects/${projectId}/resources`,
		{
			token,
			body: {
				slug: opts.slug,
				title: opts.name ?? opts.slug,
				covers: [{ kind: 'folder', path: opts.slug }],
			},
			ok: [200, 201],
		},
	);
	return {
		id: res.body.id,
		slug: res.body.slug,
		name: res.body.title ?? opts.name ?? opts.slug,
		pageCount: res.body.pageCount ?? 0,
	};
}

export async function ensureCreemTestConnection(
	api: CommerceApi,
	token: string,
	creemApiKey: string,
): Promise<ConnectionBody> {
	const listed = await api<{ connections: ConnectionBody[] }>('GET', '/v1/payment-connections', {
		token,
	});
	let connection = listed.body.connections.find(
		(c) => c.provider === 'creem' && c.mode === 'test' && c.status === 'active',
	);
	if (!connection) {
		const created = await api<ConnectionBody & { webhookUrl?: string }>('POST', '/v1/payment-connections', {
			token,
			body: { provider: 'creem', mode: 'test' },
			ok: [200, 201],
		});
		connection = created.body;
	}
	const webhookUrl =
		connection.webhookUrl ||
		connection.webhook?.url ||
		'';
	if (!webhookUrl) throw new Error('payment connection missing webhookUrl');

	const listedHooks = await creemTestRequest<unknown>(creemApiKey, 'GET', '/v1/webhooks');
	const hooks = Array.isArray(listedHooks)
		? listedHooks
		: listedHooks && typeof listedHooks === 'object'
			? ((listedHooks as { data?: unknown; items?: unknown; webhooks?: unknown }).data ??
				(listedHooks as { items?: unknown }).items ??
				(listedHooks as { webhooks?: unknown }).webhooks)
			: [];
	const existingHook = (Array.isArray(hooks) ? hooks : []).find(
		(item) => item && typeof item === 'object' && (item as { url?: string }).url === webhookUrl,
	) as { id?: string } | undefined;

	let endpointRef = existingHook?.id ?? '';
	let secret = '';
	if (endpointRef) {
		const secretBody = await creemTestRequest<{ secret?: string }>(
			creemApiKey,
			'GET',
			`/v1/webhooks/${encodeURIComponent(endpointRef)}/secret`,
		);
		secret = secretBody?.secret ?? '';
	} else {
		const createdHook = await creemTestRequest<{ id?: string; secret?: string }>(
			creemApiKey,
			'POST',
			'/v1/webhooks',
			{
				url: webhookUrl,
				name: 'MDFriday',
				events: [
					'checkout.completed',
					'subscription.paid',
					'subscription.canceled',
					'refund.created',
					'dispute.created',
				],
			},
		);
		endpointRef = createdHook?.id ?? '';
		secret = createdHook?.secret ?? '';
	}
	if (!endpointRef || !secret) throw new Error('Creem webhook registration missing id/secret');
	const saved = await api<ConnectionBody & { webhookUrl?: string }>('POST', '/v1/payment-connections', {
		token,
		body: {
			provider: 'creem',
			mode: 'test',
			webhookSecret: secret,
			webhookEndpointRef: endpointRef,
		},
		ok: [200, 201],
	});
	return { ...connection, ...saved.body, webhookUrl: saved.body.webhookUrl || webhookUrl };
}

async function createCreemProduct(
	creemApiKey: string,
	opts: { name: string; summary?: string; amountMinor: number },
): Promise<{ id: string; checkoutUrl: string }> {
	const created = await creemTestRequest<Record<string, unknown>>(creemApiKey, 'POST', '/v1/products', {
		name: opts.name,
		description: opts.summary ?? opts.name,
		price: opts.amountMinor,
		currency: 'USD',
		billing_type: 'onetime',
		tax_category: 'digital-goods-service',
		tax_mode: 'inclusive',
	});
	const id = String(created.id ?? '');
	const checkoutUrl =
		(typeof created.product_url === 'string' && created.product_url) ||
		(typeof (created.product as { product_url?: unknown } | undefined)?.product_url === 'string'
			? String((created.product as { product_url: string }).product_url)
			: '');
	if (!id || !checkoutUrl) {
		throw new Error(`Creem product create missing id/url: ${sanitizeLog(JSON.stringify(created)).slice(0, 300)}`);
	}
	return { id, checkoutUrl };
}

/**
 * Studio-equivalent product setup: local Creem key creates the product, backend only stores
 * merchant/webhook facts and the hosted checkout URL.
 */
export async function setupCommerceLikePlugin(
	api: CommerceApi,
	token: string,
	projectId: string,
	opts: {
		contactEmail: string;
		senderName: string;
		creemApiKey: string;
		offerName: string;
		offerSummary?: string;
		scopeSlug: string;
		amountMinor?: number;
	},
): Promise<{ connection: ConnectionBody; offer: OfferBody }> {
	await putCommerceSettings(api, token, projectId, {
		contactEmail: opts.contactEmail,
		senderName: opts.senderName,
	});
	const connection = await ensureCreemTestConnection(api, token, opts.creemApiKey);
	const resourceId = await resourceIdBySlug(api, token, projectId, opts.scopeSlug);
	const amountMinor = opts.amountMinor ?? 200;
	const created = await api<ProductBody>('POST', `/v1/projects/${projectId}/products`, {
		token,
		body: {
			name: opts.offerName,
			summary: opts.offerSummary ?? opts.offerName,
			resourceIds: [resourceId],
			amountMinor,
			currency: 'USD',
		},
		ok: [201],
	});
	const creemProduct = await createCreemProduct(opts.creemApiKey, {
		name: opts.offerName,
		summary: opts.offerSummary,
		amountMinor,
	});
	const synced = await api<ProductBody>(
		'POST',
		`/v1/projects/${projectId}/products/${created.body.id}/sync`,
		{
			token,
			body: {
				connectionId: connection.id,
				externalProductId: creemProduct.id,
				checkoutUrl: creemProduct.checkoutUrl,
			},
		},
	);
	return { connection, offer: asOffer(synced.body) };
}

export function offerHasIssue(offer: OfferBody, reason: string, scope?: string): boolean {
	return (offer.issues ?? []).some(
		(i) => i.reason === reason && (scope == null || i.scope === scope),
	);
}

export async function createSyncedDocsOffer(
	api: CommerceApi,
	token: string,
	projectId: string,
	opts: { name: string; summary?: string; amountMinor?: number; scopeSlug?: string; creemApiKey: string },
): Promise<OfferBody> {
	const setup = await setupCommerceLikePlugin(api, token, projectId, {
		contactEmail: 'store@mdfriday.test',
		senderName: 'MDFriday',
		creemApiKey: opts.creemApiKey,
		offerName: opts.name,
		offerSummary: opts.summary,
		scopeSlug: opts.scopeSlug ?? 'docs',
		amountMinor: opts.amountMinor,
	});
	return setup.offer;
}

export async function getOffer(
	api: CommerceApi,
	token: string,
	projectId: string,
	offerId: string,
): Promise<OfferBody> {
	const listed = await api<{ products: ProductBody[] }>('GET', `/v1/projects/${projectId}/products`, {
		token,
	});
	const found = listed.body.products.find((row) => row.id === offerId);
	if (!found) throw new Error(`product ${offerId} missing`);
	return asOffer(found);
}

/**
 * Commerce capability — Obsidian side: publish stamps + setup APIs + Store Modal (offers / orders).
 */
import { Notice, requestUrl } from 'obsidian';
import type FridayPlugin from '../main';
import { withMdfridayClientHeader } from '../mdfriday-client';
import { resolveApiBaseUrl, resolveSiteBaseUrl } from '../cloudflare-env';
import {
	applyCommerceConfig,
	applyHostingParams,
	applyStoreCatalogToParams,
	resolveCommerceEnabled,
	isCommerceSiteParams,
	isZhLocale,
	mdfridayService,
	salesStatusFromOverview,
	storeProfileForStamp,
	type MDFridayService,
	type SalesStatusLine,
	type StoreOfferSnap,
	type StoreCatalogSnap,
} from './commerce-core';
import { ensureProjectRegistered, listScopes } from '../access/access-service';
import {
	remoteProjectContext,
	resolveRemoteProjectId,
} from '../services/remote-project-context';

function tr(plugin: FridayPlugin, key: string, params?: Record<string, string | number>): string {
	return plugin.i18n?.t?.(key, params) ?? key;
}

function apiBase(plugin: FridayPlugin): string {
	return resolveApiBaseUrl(plugin.settings);
}

async function userToken(plugin: FridayPlugin): Promise<{ token: string; kind: 'user' | 'guest' } | null> {
	const mgr = plugin.projectServiceManager;
	if (!mgr) return null;
	return mgr.resolveAuthToken();
}

async function apiJson(
	plugin: FridayPlugin,
	token: string,
	method: 'GET' | 'POST' | 'PUT' | 'PATCH',
	pathName: string,
	body?: unknown,
): Promise<{ status: number; json: Record<string, unknown> | null; errorMessage: string | null }> {
	const url = `${apiBase(plugin)}${pathName}`;
	const headers: Record<string, string> = withMdfridayClientHeader(url, {
		Authorization: `Bearer ${token}`,
		Accept: 'application/json',
	});
	if (body !== undefined) headers['Content-Type'] = 'application/json';
	const res = await requestUrl({
		url,
		method,
		headers,
		...(body !== undefined ? { body: JSON.stringify(body) } : {}),
		throw: false,
	});
	let json: Record<string, unknown> | null = null;
	try {
		json = (typeof res.json === 'object' && res.json ? res.json : JSON.parse(res.text || 'null')) as
			| Record<string, unknown>
			| null;
	} catch {
		json = null;
	}
	const errObj = json?.error as { message?: string; details?: Record<string, unknown> } | undefined;
	return {
		status: res.status,
		json,
		errorMessage: typeof errObj?.message === 'string' ? errObj.message : null,
	};
}

export type CommerceSetup = {
	projectId: string;
	canSell: boolean;
	offerCount: number;
	ordersLast30d: number;
	mode: 'live' | 'test' | null;
	contactEmail: string | null;
	hasConnection: boolean;
	issues: string[];
	offers: Array<{ id: string; name: string; sellable: boolean; status: string }>;
};

export type CreateOfferInput = {
	name: string;
	summary?: string;
	/** Optional cover image (https:// or site-relative /path). */
	imageUrl?: string | null;
	grants: Array<{ scope: string }>;
	prices: Array<{
		billing: 'one_time' | 'recurring';
		interval?: 'month' | 'year' | null;
		amount: { amountMinor: number; currency: string };
	}>;
};

export function dashboardSalesUrl(plugin: FridayPlugin, projectId: string): string {
	return `${resolveSiteBaseUrl(plugin.settings).replace(/\/$/, '')}/dashboard/sales/?id=${encodeURIComponent(projectId)}`;
}

async function resolveSetupProjectId(plugin: FridayPlugin, projectName: string): Promise<string | null> {
	const auth = await userToken(plugin);
	if (!auth || auth.kind === 'guest') return null;
	let projectId = await resolveRemoteProjectId(plugin, projectName, {
		rematch: true,
		verify: true,
		force: true,
	});
	if (!projectId) projectId = await ensureProjectRegistered(plugin, projectName);
	return projectId;
}

export type PaymentConnectionSummary = {
	id: string;
	provider: string;
	mode: 'live' | 'test' | null;
	status: string;
	credentialHint: string | null;
	webhookVerified: boolean;
};

/** Account-level payment connections (Creem etc.) — not scoped to a project. */
export async function listPaymentConnections(
	plugin: FridayPlugin,
): Promise<PaymentConnectionSummary[] | null> {
	const auth = await userToken(plugin);
	if (!auth || auth.kind === 'guest') return null;
	try {
		const r = await apiJson(plugin, auth.token, 'GET', '/v1/payment-connections');
		if (r.status !== 200 || !r.json) return null;
		const raw = Array.isArray(r.json.connections) ? r.json.connections : [];
		const connections: PaymentConnectionSummary[] = [];
		for (const item of raw) {
			if (!item || typeof item !== 'object') continue;
			const c = item as Record<string, unknown>;
			const id = String(c.id ?? '');
			if (!id) continue;
			const mode: PaymentConnectionSummary['mode'] =
				c.mode === 'live' || c.mode === 'test' ? c.mode : null;
			const webhook =
				c.webhook && typeof c.webhook === 'object'
					? (c.webhook as Record<string, unknown>)
					: {};
			connections.push({
				id,
				provider: String(c.provider ?? ''),
				mode,
				status: String(c.status ?? ''),
				credentialHint: typeof c.credentialHint === 'string' ? c.credentialHint : null,
				webhookVerified:
					typeof webhook.verifiedAt === 'number' || typeof c.webhookVerifiedAt === 'number',
			});
		}
		return connections;
	} catch {
		return null;
	}
}

export async function disconnectPaymentConnection(
	plugin: FridayPlugin,
	connectionId: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
	const auth = await userToken(plugin);
	if (!auth || auth.kind === 'guest') return { ok: false, message: 'login required' };
	const url = `${apiBase(plugin)}/v1/commerce/connections/${encodeURIComponent(connectionId)}`;
	const headers = withMdfridayClientHeader(url, {
		Authorization: `Bearer ${auth.token}`,
		Accept: 'application/json',
	});
	try {
		const res = await requestUrl({ url, method: 'DELETE', headers, throw: false });
		if (res.status !== 200 && res.status !== 204) {
			let message = `HTTP ${res.status}`;
			try {
				const json = (typeof res.json === 'object' && res.json ? res.json : JSON.parse(res.text || 'null')) as
					| { error?: { message?: string } }
					| null;
				if (typeof json?.error?.message === 'string') message = json.error.message;
			} catch {
				/* keep status */
			}
			return { ok: false, message };
		}
		return { ok: true };
	} catch (e) {
		return { ok: false, message: e instanceof Error ? e.message : 'disconnect failed' };
	}
}

/**
 * Sales overview for the local project (resolves Cloudflare binding like Subscribe).
 */
export async function getSalesStatus(
	plugin: FridayPlugin,
	projectName: string,
): Promise<(SalesStatusLine & { projectId: string }) | null> {
	const setup = await getCommerceSetup(plugin, projectName);
	if (!setup) return null;
	return {
		projectId: setup.projectId,
		canSell: setup.canSell,
		offerCount: setup.offerCount,
		ordersLast30d: setup.ordersLast30d,
		mode: setup.mode,
	};
}

async function loadCommerceSetupForProject(
	plugin: FridayPlugin,
	authToken: string,
	projectId: string,
	connections: PaymentConnectionSummary[] | null,
): Promise<CommerceSetup | null> {
	const [overview, offersRes] = await Promise.all([
		apiJson(plugin, authToken, 'GET', `/v1/projects/${encodeURIComponent(projectId)}/commerce`),
		apiJson(
			plugin,
			authToken,
			'GET',
			`/v1/projects/${encodeURIComponent(projectId)}/offers?status=active`,
		),
	]);
	if (overview.status === 404) return null;
	if (overview.status !== 200 || !overview.json) return null;
	const line = salesStatusFromOverview(overview.json);
	if (!line) return null;
	const settings = (overview.json.settings ?? {}) as Record<string, unknown>;
	const issuesRaw = Array.isArray(overview.json.issues) ? overview.json.issues : [];
	const issues = issuesRaw
		.map((i) => (i && typeof i === 'object' ? String((i as { reason?: string }).reason ?? '') : ''))
		.filter(Boolean);
	const offersRaw = Array.isArray(offersRes.json?.offers)
		? offersRes.json.offers
		: Array.isArray(offersRes.json?.items)
			? offersRes.json.items
			: [];
	const offers = offersRaw
		.filter((o): o is Record<string, unknown> => !!o && typeof o === 'object')
		.map((o) => ({
			id: String(o.id ?? ''),
			name: String(o.name ?? ''),
			sellable: o.sellable === true,
			status: String(o.status ?? 'active'),
		}))
		.filter((o) => o.id);
	const accountConnected = (connections ?? []).some((c) => c.status === 'active');
	return {
		projectId,
		canSell: line.canSell,
		offerCount: line.offerCount || offers.length,
		ordersLast30d: line.ordersLast30d,
		mode: line.mode,
		contactEmail: typeof settings.contactEmail === 'string' ? settings.contactEmail : null,
		// Account-level connection is source of truth (same as Dashboard /payments/).
		hasConnection: accountConnected || !!overview.json.activeConnection,
		issues,
		offers,
	};
}

export async function getCommerceSetup(
	plugin: FridayPlugin,
	projectName: string,
): Promise<CommerceSetup | null> {
	const auth = await userToken(plugin);
	if (!auth || auth.kind === 'guest') return null;
	const projectId = await resolveSetupProjectId(plugin, projectName);
	if (!projectId) return null;
	try {
		const connections = await listPaymentConnections(plugin);
		const first = await loadCommerceSetupForProject(plugin, auth.token, projectId, connections);
		if (first) return first;

		// Stale local binding → remote project gone: invalidate and re-register once.
		remoteProjectContext.invalidate(projectName);
		const retryId = await ensureProjectRegistered(plugin, projectName);
		if (!retryId || retryId === projectId) return null;
		return loadCommerceSetupForProject(plugin, auth.token, retryId, connections);
	} catch {
		return null;
	}
}

export async function putCommerceSettings(
	plugin: FridayPlugin,
	projectName: string,
	patch: { contactEmail: string; senderName?: string },
): Promise<{ ok: true } | { ok: false; message: string }> {
	const auth = await userToken(plugin);
	if (!auth || auth.kind === 'guest') return { ok: false, message: 'login required' };
	const projectId = await resolveSetupProjectId(plugin, projectName);
	if (!projectId) return { ok: false, message: 'project not registered' };
	const r = await apiJson(
		plugin,
		auth.token,
		'PUT',
		`/v1/projects/${encodeURIComponent(projectId)}/commerce/settings`,
		patch,
	);
	if (r.status !== 200) return { ok: false, message: r.errorMessage || `HTTP ${r.status}` };
	return { ok: true };
}

export type ConnectCreemResult =
	| { ok: true }
	| { ok: false; message: string; webhookUrl?: string; reason?: string };

export async function connectCreem(
	plugin: FridayPlugin,
	input: { mode: 'test' | 'live'; apiKey: string; webhookSecret?: string | null },
): Promise<ConnectCreemResult> {
	const auth = await userToken(plugin);
	if (!auth || auth.kind === 'guest') return { ok: false, message: 'login required' };
	plugin.settings.paymentApiKey = input.apiKey;
	plugin.settings.paymentMode = input.mode;
	plugin.settings.paymentWebhookSecret = input.webhookSecret || null;
	await plugin.saveSettings();
	const r = await apiJson(plugin, auth.token, 'POST', '/v1/payment-connections', {
		provider: 'creem',
		mode: input.mode,
		webhookSecret: input.webhookSecret || null,
	});
	if (r.status === 200 || r.status === 201) {
		plugin.settings.paymentConnectionId = String(r.json?.id ?? '');
		await plugin.saveSettings();
		return { ok: true };
	}
	const err = (r.json?.error ?? null) as
		| { details?: Record<string, unknown>; reason?: string }
		| null;
	const details = err?.details ?? {};
	const reason =
		(typeof details.reason === 'string' && details.reason) ||
		(typeof err?.reason === 'string' && err.reason) ||
		undefined;
	const webhookUrl = typeof details.webhookUrl === 'string' ? details.webhookUrl : undefined;
	return {
		ok: false,
		message: r.errorMessage || `HTTP ${r.status}`,
		...(reason ? { reason } : {}),
		...(webhookUrl ? { webhookUrl } : {}),
	};
}

// ---------------------------------------------------------------- Store Modal: offers / orders

export type OfferRow = {
	id: string;
	name: string;
	summary?: string | null;
	imageUrl?: string | null;
	status: string;
	sellable: boolean;
	grantsSummary: string[];
	pricesLabel: string;
	syncFailed: boolean;
};

export type OrderRow = {
	id: string;
	buyerEmail: string;
	buyerName?: string | null;
	offerName: string;
	amountLabel: string;
	status: string;
	keyStatus: string | null;
	accessKeyId: string | null;
	createdAt: string | null;
	providerOrderUrl?: string | null;
};

function formatMoney(amount: unknown): string {
	if (!amount || typeof amount !== 'object') return '—';
	const a = amount as { amountMinor?: number; currency?: string };
	const minor = typeof a.amountMinor === 'number' ? a.amountMinor : NaN;
	const currency = typeof a.currency === 'string' ? a.currency : 'USD';
	if (!Number.isFinite(minor)) return '—';
	try {
		return new Intl.NumberFormat(undefined, {
			style: 'currency',
			currency,
		}).format(minor / 100);
	} catch {
		return `${(minor / 100).toFixed(2)} ${currency}`;
	}
}

function priceLine(p: Record<string, unknown>): string {
	const money = formatMoney(p.amount);
	const billing = String(p.billing ?? 'one_time');
	if (billing === 'recurring') {
		const interval = String(p.interval ?? 'month');
		return `${money}/${interval}`;
	}
	return money;
}

function parseOfferRow(raw: unknown): OfferRow | null {
	if (!raw || typeof raw !== 'object') return null;
	const o = raw as Record<string, unknown>;
	const id = String(o.id ?? '').trim();
	if (!id) return null;
	const grants = Array.isArray(o.grants) ? o.grants : [];
	const grantsSummary = grants
		.map((g) =>
			g && typeof g === 'object' ? String((g as { scope?: string }).scope ?? '') : '',
		)
		.filter(Boolean);
	const prices = Array.isArray(o.prices) ? o.prices : [];
	const pricesLabel = prices
		.filter((p): p is Record<string, unknown> => !!p && typeof p === 'object')
		.map(priceLine)
		.join(' · ');
	let syncFailed = false;
	for (const p of prices) {
		if (!p || typeof p !== 'object') continue;
		const listings = Array.isArray((p as { listings?: unknown }).listings)
			? ((p as { listings: unknown[] }).listings)
			: [];
		if (listings.some((l) => l && typeof l === 'object' && (l as { syncStatus?: string }).syncStatus === 'failed')) {
			syncFailed = true;
			break;
		}
	}
	return {
		id,
		name: String(o.name ?? 'Offer'),
		summary: typeof o.summary === 'string' ? o.summary : null,
		imageUrl: readOfferImageUrl(o),
		status: String(o.status ?? 'active'),
		sellable: o.sellable === true,
		grantsSummary,
		pricesLabel: pricesLabel || '—',
		syncFailed,
	};
}

function parseStoreOfferSnap(raw: unknown): StoreOfferSnap | null {
	if (!raw || typeof raw !== 'object') return null;
	const o = raw as Record<string, unknown>;
	const id = String(o.id ?? '').trim();
	if (!id) return null;
	if (o.status === 'archived') return null;
	if (o.sellable !== true) return null;
	const pricesRaw = Array.isArray(o.prices) ? o.prices : [];
	const prices = pricesRaw
		.filter((p): p is Record<string, unknown> => !!p && typeof p === 'object')
		.filter((p) => p.status !== 'archived')
		.map((p) => {
			const amount =
				p.amount && typeof p.amount === 'object'
					? (p.amount as { amountMinor?: number; currency?: string })
					: {};
			return {
				id: String(p.id ?? '').trim(),
				billing: String(p.billing ?? 'one_time'),
				interval:
					typeof p.interval === 'string' && p.interval !== 'none' ? p.interval : null,
				amountMinor: typeof amount.amountMinor === 'number' ? amount.amountMinor : 0,
				currency: typeof amount.currency === 'string' ? amount.currency : 'USD',
			};
		})
		.filter((p) => p.id);
	if (prices.length === 0) return null;
	return {
		id,
		name: String(o.name ?? 'Offer'),
		summary: typeof o.summary === 'string' ? o.summary : '',
		imageUrl: readOfferImageUrl(o),
		prices,
		entryPath: typeof o.entryPath === 'string' ? o.entryPath : null,
	};
}

function readOfferImageUrl(o: Record<string, unknown>): string | null {
	for (const key of ['imageUrl', 'image_url'] as const) {
		const v = o[key];
		if (typeof v === 'string' && v.trim()) return v.trim();
	}
	return null;
}

type StoreProducts = {
	/** Non-archived products of the project, drafts included. */
	productCount: number;
	offers: StoreOfferSnap[];
};

/** Auth-list sellable offers for build-time store snapshot. */
export async function fetchStoreOfferSnapshot(
	plugin: FridayPlugin,
	projectId: string,
): Promise<StoreOfferSnap[]> {
	const auth = await userToken(plugin);
	if (!auth || auth.kind === 'guest') return [];
	return (await fetchStoreProducts(plugin, auth.token, projectId)).offers;
}

async function fetchStoreProducts(
	plugin: FridayPlugin,
	token: string,
	projectId: string,
): Promise<StoreProducts> {
	const products = await apiJson(
		plugin,
		token,
		'GET',
		`/v1/projects/${encodeURIComponent(projectId)}/products`,
	);
	if (products.status === 200 && products.json && Array.isArray(products.json.products)) {
		const rows = products.json.products.filter(
			(row): row is Record<string, unknown> => !!row && typeof row === 'object',
		);
		const offers = rows
			.filter((row) => row.status === 'active')
			.map((row) => {
				const price = (row.price ?? {}) as Record<string, unknown>;
				const productId = String(row.id ?? '');
				return {
					id: productId,
					name: String(row.name ?? 'Product'),
					summary: typeof row.summary === 'string' ? row.summary : '',
					imageUrl: typeof row.imageUrl === 'string' ? row.imageUrl : null,
					prices: [
						{
							id: productId,
							billing: String(price.billing ?? 'one_time'),
							interval: price.interval === 'month' || price.interval === 'year' ? price.interval : null,
							amountMinor: typeof price.amountMinor === 'number' ? price.amountMinor : 0,
							currency: typeof price.currency === 'string' ? price.currency : 'USD',
						},
					],
					entryPath: null,
				} satisfies StoreOfferSnap;
			})
			.filter((row) => row.id && row.prices[0].id);
		return {
			productCount: rows.filter((row) => row.status !== 'archived').length,
			offers,
		};
	}
	const r = await apiJson(
		plugin,
		token,
		'GET',
		`/v1/projects/${encodeURIComponent(projectId)}/offers?status=active`,
	);
	if (r.status !== 200 || !r.json) return { productCount: 0, offers: [] };
	const raw = Array.isArray(r.json.offers)
		? r.json.offers
		: Array.isArray(r.json.items)
			? r.json.items
			: [];
	const offers = raw.map(parseStoreOfferSnap).filter((o): o is StoreOfferSnap => !!o);
	return { productCount: offers.length, offers };
}

function parseOrderRow(raw: unknown): OrderRow | null {
	if (!raw || typeof raw !== 'object') return null;
	const o = raw as Record<string, unknown>;
	const id = String(o.id ?? '').trim();
	if (!id) return null;
	const buyer = o.buyer && typeof o.buyer === 'object' ? (o.buyer as Record<string, unknown>) : {};
	const offer = o.offer && typeof o.offer === 'object' ? (o.offer as Record<string, unknown>) : {};
	const accessKey =
		o.accessKey && typeof o.accessKey === 'object' ? (o.accessKey as Record<string, unknown>) : null;
	return {
		id,
		buyerEmail: typeof buyer.email === 'string' ? buyer.email : '—',
		buyerName: typeof buyer.name === 'string' ? buyer.name : null,
		offerName: typeof offer.name === 'string' ? offer.name : '—',
		amountLabel: formatMoney(o.amount),
		status: String(o.status ?? ''),
		keyStatus: accessKey && typeof accessKey.status === 'string' ? accessKey.status : null,
		accessKeyId: accessKey && typeof accessKey.id === 'string' ? accessKey.id : null,
		createdAt: typeof o.createdAt === 'string' ? o.createdAt : null,
		providerOrderUrl: typeof o.providerOrderUrl === 'string' ? o.providerOrderUrl : null,
	};
}

export async function listOffers(
	plugin: FridayPlugin,
	projectId: string,
	opts?: { status?: string },
): Promise<OfferRow[]> {
	const auth = await userToken(plugin);
	if (!auth || auth.kind === 'guest') throw new Error(tr(plugin, 'ui.adv_sales_guest_hint'));
	const status = opts?.status ?? 'active';
	const r = await apiJson(
		plugin,
		auth.token,
		'GET',
		`/v1/projects/${encodeURIComponent(projectId)}/offers?status=${encodeURIComponent(status)}`,
	);
	if (r.status !== 200 || !r.json) throw new Error(r.errorMessage || `HTTP ${r.status}`);
	const raw = Array.isArray(r.json.offers)
		? r.json.offers
		: Array.isArray(r.json.items)
			? r.json.items
			: [];
	return raw.map(parseOfferRow).filter((o): o is OfferRow => !!o);
}

export async function archiveOffer(
	plugin: FridayPlugin,
	projectId: string,
	offerId: string,
): Promise<void> {
	const auth = await userToken(plugin);
	if (!auth || auth.kind === 'guest') throw new Error(tr(plugin, 'ui.adv_sales_guest_hint'));
	const r = await apiJson(
		plugin,
		auth.token,
		'PATCH',
		`/v1/projects/${encodeURIComponent(projectId)}/offers/${encodeURIComponent(offerId)}`,
		{ status: 'archived' },
	);
	if (r.status < 200 || r.status >= 300) throw new Error(r.errorMessage || `HTTP ${r.status}`);
}

export async function syncOffer(
	plugin: FridayPlugin,
	projectId: string,
	offerId: string,
): Promise<void> {
	const auth = await userToken(plugin);
	if (!auth || auth.kind === 'guest') throw new Error(tr(plugin, 'ui.adv_sales_guest_hint'));
	const r = await apiJson(
		plugin,
		auth.token,
		'POST',
		`/v1/projects/${encodeURIComponent(projectId)}/offers/${encodeURIComponent(offerId)}/sync`,
		{},
	);
	if (r.status < 200 || r.status >= 300) throw new Error(r.errorMessage || `HTTP ${r.status}`);
}

export type ListOrdersResult = {
	orders: OrderRow[];
	nextCursor: string | null;
};

export async function listOrders(
	plugin: FridayPlugin,
	projectId: string,
	opts?: { cursor?: string | null; limit?: number; status?: string },
): Promise<ListOrdersResult> {
	const auth = await userToken(plugin);
	if (!auth || auth.kind === 'guest') throw new Error(tr(plugin, 'ui.adv_sales_guest_hint'));
	const params = new URLSearchParams();
	params.set('limit', String(opts?.limit ?? 20));
	if (opts?.cursor) params.set('cursor', opts.cursor);
	if (opts?.status) params.set('status', opts.status);
	const r = await apiJson(
		plugin,
		auth.token,
		'GET',
		`/v1/projects/${encodeURIComponent(projectId)}/orders?${params.toString()}`,
	);
	if (r.status !== 200 || !r.json) throw new Error(r.errorMessage || `HTTP ${r.status}`);
	const raw = Array.isArray(r.json.items) ? r.json.items : Array.isArray(r.json.orders) ? r.json.orders : [];
	return {
		orders: raw.map(parseOrderRow).filter((o): o is OrderRow => !!o),
		nextCursor: typeof r.json.nextCursor === 'string' ? r.json.nextCursor : null,
	};
}

export type OrderAfterSalesAction = 'revoke' | 'restore' | 'reissue';

export async function runOrderAfterSales(
	plugin: FridayPlugin,
	projectId: string,
	orderId: string,
	action: OrderAfterSalesAction,
): Promise<void> {
	const auth = await userToken(plugin);
	if (!auth || auth.kind === 'guest') throw new Error(tr(plugin, 'ui.adv_sales_guest_hint'));
	const r = await apiJson(
		plugin,
		auth.token,
		'POST',
		`/v1/projects/${encodeURIComponent(projectId)}/orders/${encodeURIComponent(orderId)}/${action}`,
		{},
	);
	if (r.status < 200 || r.status >= 300) throw new Error(r.errorMessage || `HTTP ${r.status}`);
}

/** Remember vault-relative cover locally (same as logo/avatar paths). */
export async function rememberOfferImagePath(
	plugin: FridayPlugin,
	offerId: string,
	vaultPath: string | null,
): Promise<void> {
	const id = offerId.trim();
	if (!id) return;
	const map = { ...(plugin.settings.offerImagePaths ?? {}) };
	const rel = vaultPath?.trim().replace(/^\/+/, '') || '';
	if (rel) map[id] = rel;
	else delete map[id];
	plugin.settings.offerImagePaths = map;
	await plugin.saveSettings();
}

/** PATCH offer cover image (vault path or https). Also caches the vault path locally for stamp. */
export async function updateOfferCover(
	plugin: FridayPlugin,
	projectId: string,
	offerId: string,
	imageUrl: string | null,
	vaultPath?: string | null,
): Promise<void> {
	const auth = await userToken(plugin);
	if (!auth || auth.kind === 'guest') throw new Error(tr(plugin, 'ui.adv_sales_guest_hint'));
	const r = await apiJson(
		plugin,
		auth.token,
		'PATCH',
		`/v1/projects/${encodeURIComponent(projectId)}/offers/${encodeURIComponent(offerId)}`,
		{ imageUrl },
	);
	if (r.status < 200 || r.status >= 300) throw new Error(r.errorMessage || `HTTP ${r.status}`);
	await rememberOfferImagePath(plugin, offerId, vaultPath ?? imageUrl);
}

export async function createOffer(
	plugin: FridayPlugin,
	projectName: string,
	input: CreateOfferInput,
): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
	const auth = await userToken(plugin);
	if (!auth || auth.kind === 'guest') return { ok: false, message: 'login required' };
	const projectId = await resolveSetupProjectId(plugin, projectName);
	if (!projectId) return { ok: false, message: 'project not registered' };
	const r = await apiJson(
		plugin,
		auth.token,
		'POST',
		`/v1/projects/${encodeURIComponent(projectId)}/offers`,
		input,
	);
	if (r.status !== 200 && r.status !== 201) {
		return { ok: false, message: r.errorMessage || `HTTP ${r.status}` };
	}
	const nested = r.json?.offer;
	const id = String(
		r.json?.id ??
			(nested && typeof nested === 'object' ? (nested as { id?: unknown }).id : '') ??
			'',
	);
	if (id) {
		try {
			await apiJson(
				plugin,
				auth.token,
				'POST',
				`/v1/projects/${encodeURIComponent(projectId)}/offers/${encodeURIComponent(id)}/sync`,
			);
		} catch {
			/* listing sync is best-effort; offer already exists */
		}
		if (input.imageUrl) {
			await rememberOfferImagePath(plugin, id, input.imageUrl);
		}
	}
	return { ok: true, id };
}

export async function listOfferScopeChoices(
	plugin: FridayPlugin,
	projectName: string,
): Promise<Array<{ slug: string; name: string }>> {
	const catalog = await listScopes(plugin, projectName);
	return catalog?.scopes.map((s) => ({ slug: s.slug, name: s.name || s.slug })) ?? [];
}

async function fetchSiteParams(
	plugin: FridayPlugin,
	token: string,
	projectId: string,
): Promise<MDFridayService | null> {
	const r = await apiJson(
		plugin,
		token,
		'GET',
		`/v1/projects/${encodeURIComponent(projectId)}/commerce/site-params`,
	);
	if (r.status !== 200 || !isCommerceSiteParams(r.json)) return null;
	return mdfridayService(r.json.project, r.json.endpoint);
}

/**
 * Publish step: write commerce.enable + services.mdfriday + params.mdf.hosting.
 */
export async function syncCommerceOnPublish(
	plugin: FridayPlugin,
	ctx: {
		projectName: string;
		projectId: string;
		auth: { token: string; kind: 'user' | 'guest' };
		hostingMode: 'share' | 'custom';
		getConfig: (projectName: string) => Promise<Record<string, unknown>>;
		saveConfig: (projectName: string, key: string, value: unknown) => Promise<boolean>;
	},
): Promise<void> {
	try {
		if (ctx.auth.kind === 'guest') {
			const guestConfig = await ctx.getConfig(ctx.projectName);
			const guestParams = (
				guestConfig.params && typeof guestConfig.params === 'object' ? guestConfig.params : {}
			) as Record<string, unknown>;
			await ctx.saveConfig(ctx.projectName, 'params', applyHostingParams(guestParams, ctx.hostingMode));
			return;
		}

		const storeProductsRequest = fetchStoreProducts(plugin, ctx.auth.token, ctx.projectId).catch(
			(e: unknown): StoreProducts => {
				console.warn('[commerce] store offer snapshot failed', e);
				return { productCount: 0, offers: [] };
			},
		);
		let shell: MDFridayService | null = null;
		let failed = false;
		try {
			shell = await fetchSiteParams(plugin, ctx.auth.token, ctx.projectId);
			if (!shell) failed = true;
		} catch (e) {
			console.warn('[commerce] site-params failed', e);
			failed = true;
		}

		const lang =
			typeof plugin.i18n?.getCurrentLanguage === 'function'
				? plugin.i18n.getCurrentLanguage()
				: '';
		const storeNavTitle = isZhLocale(lang) ? '商店' : 'Store';
		const storeProducts = await storeProductsRequest;
		// Preview stamp can start before Manage ▸ Store writes commerce.enable.
		// Re-read after the network round-trip so a stale snapshot cannot turn selling off.
		const latest = await ctx.getConfig(ctx.projectName);
		const latestParams = (
			latest.params && typeof latest.params === 'object' ? latest.params : {}
		) as Record<string, unknown>;
		const enable = resolveCommerceEnabled(latest, storeProducts.productCount);
		const next = applyCommerceConfig(
			{ ...latest, params: applyHostingParams(latestParams, ctx.hostingMode) },
			shell,
			failed,
			{
				storeNavTitle,
				enable,
			},
		);

		let stampedParams = next.params;
		if (enable && !failed) {
			const profile = storeProfileForStamp(plugin.settings.storeProfile);
			const localCovers = plugin.settings.offerImagePaths ?? {};
			const offers = storeProducts.offers.map((o) => {
				if (o.imageUrl) return o;
				const local = localCovers[o.id];
				return local ? { ...o, imageUrl: local } : o;
			});
			const catalog: StoreCatalogSnap = { profile, offers };
			stampedParams = applyStoreCatalogToParams(stampedParams, catalog);
		}

		await ctx.saveConfig(ctx.projectName, 'params', stampedParams);
		await ctx.saveConfig(ctx.projectName, 'commerce', next.commerce);
		await ctx.saveConfig(ctx.projectName, 'services', next.services);
		if (enable && failed) new Notice(tr(plugin, 'ui.commerce_sync_failed'));
	} catch (e) {
		console.warn('[commerce] publish sync failed', e);
	}
}

export { ensureCommerceStubPages } from './commerce-pages';

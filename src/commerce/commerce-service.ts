/**
 * Commerce capability — Obsidian side: publish stamps + setup APIs (settings / Creem / offers).
 * Orders & after-sales stay on the Dashboard.
 */
import { Notice, requestUrl } from 'obsidian';
import type FridayPlugin from '../main';
import { withMdfridayClientHeader } from '../mdfriday-client';
import { resolveApiBaseUrl, resolveSiteBaseUrl } from '../cloudflare-env';
import {
	applyCommerceConfig,
	applyHostingParams,
	isCommerceEnabled,
	isCommerceSiteParams,
	isZhLocale,
	mdfridayService,
	salesStatusFromOverview,
	type MDFridayService,
	type SalesStatusLine,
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
		const r = await apiJson(plugin, auth.token, 'GET', '/v1/commerce/connections');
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
				webhookVerified: typeof webhook.verifiedAt === 'number',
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
	const r = await apiJson(plugin, auth.token, 'POST', '/v1/commerce/connections', {
		provider: 'creem',
		mode: input.mode,
		apiKey: input.apiKey,
		webhookSecret: input.webhookSecret || null,
	});
	if (r.status === 200 || r.status === 201) return { ok: true };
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
		const config = await ctx.getConfig(ctx.projectName);
		const params = (config.params && typeof config.params === 'object' ? config.params : {}) as Record<
			string,
			unknown
		>;
		const hostedParams = applyHostingParams(params, ctx.hostingMode);

		if (ctx.auth.kind === 'guest') {
			await ctx.saveConfig(ctx.projectName, 'params', hostedParams);
			return;
		}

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
		const pricingNavTitle = isZhLocale(lang) ? '价格' : 'Pricing';
		const enable = isCommerceEnabled(config);
		const next = applyCommerceConfig({ ...config, params: hostedParams }, shell, failed, {
			pricingNavTitle,
			enable,
		});
		await ctx.saveConfig(ctx.projectName, 'params', next.params);
		await ctx.saveConfig(ctx.projectName, 'commerce', next.commerce);
		await ctx.saveConfig(ctx.projectName, 'services', next.services);
		if (enable && failed) new Notice(tr(plugin, 'ui.commerce_sync_failed'));
	} catch (e) {
		console.warn('[commerce] publish sync failed', e);
	}
}

export { ensureCommerceStubPages } from './commerce-pages';

/**
 * Subscribe capability — Obsidian side: owner API calls and publish-time sync.
 * Pure logic lives in ./subscribe-core (unit-tested).
 */
import { Notice, requestUrl } from 'obsidian';
import type FridayPlugin from '../main';
import { withMdfridayClientHeader } from '../mdfriday-client';
import { resolveApiBaseUrl, resolveSiteBaseUrl } from '../cloudflare-env';
import {
	applyPatchOutcome,
	planPublishSubscribe,
	subscribeEndpoint,
	type PatchOutcome,
	type SubscriberRecord,
	type SubscribersPage,
} from './subscribe-core';

export type { SubscriberRecord };


export interface AudienceStatus {
	projectId: string;
	subscribeEnabled: boolean;
	subscriberCount: number;
}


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
	method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
	path: string,
	body?: unknown,
): Promise<{ status: number; json: Record<string, unknown> | null }> {
	const url = `${apiBase(plugin)}${path}`;
	const res = await requestUrl({
		url,
		method,
		headers: withMdfridayClientHeader(url, {
			Authorization: `Bearer ${token}`,
			Accept: 'application/json',
			...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
		}),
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
	return { status: res.status, json };
}

function errorCode(json: Record<string, unknown> | null): string {
	const e = json?.error as { code?: string } | string | undefined;
	return typeof e === 'string' ? e : e?.code ?? '';
}

export function dashboardAudienceUrl(plugin: FridayPlugin, projectId: string): string {
	return `${resolveSiteBaseUrl(plugin.settings).replace(/\/$/, '')}/dashboard/audience/?id=${encodeURIComponent(projectId)}`;
}

/** Remote project id via unified RemoteProjectContext (binding → rematch). */
export async function boundProjectId(
	plugin: FridayPlugin,
	projectName: string,
	opts?: { vaultPath?: string | null; force?: boolean },
): Promise<string | null> {
	const { resolveRemoteProjectId } = await import('../services/remote-project-context');
	return resolveRemoteProjectId(plugin, projectName, {
		vaultPath: opts?.vaultPath,
		force: opts?.force,
		rematch: true,
	});
}

/** Count + server flag for the status line. Guests / unbound → null. */
export async function getAudienceStatus(plugin: FridayPlugin, projectName: string): Promise<AudienceStatus | null> {
	const projectId = await boundProjectId(plugin, projectName);
	if (!projectId) return null;
	const auth = await userToken(plugin);
	if (!auth || auth.kind === 'guest') return null;
	try {
		const r = await apiJson(plugin, auth.token, 'GET', `/v1/projects/${encodeURIComponent(projectId)}`);
		if (r.status !== 200 || !r.json) return null;
		const p = (r.json.project ?? r.json) as Record<string, unknown>;
		return {
			projectId,
			subscribeEnabled: p.subscribeEnabled === true,
			subscriberCount: Number(p.subscriberCount ?? 0) || 0,
		};
	} catch {
		return null;
	}
}

export async function patchSubscribeEnabled(
	plugin: FridayPlugin,
	token: string,
	projectId: string,
	enabled: boolean,
): Promise<PatchOutcome> {
	try {
		const r = await apiJson(plugin, token, 'PATCH', `/v1/projects/${encodeURIComponent(projectId)}`, {
			subscribeEnabled: enabled,
		});
		if (r.status >= 200 && r.status < 300) return 'ok';
		if (r.status === 402 || r.status === 403 || errorCode(r.json) === 'plan_required') return 'plan_required';
		return 'error';
	} catch {
		return 'error';
	}
}

/**
 * Publish step (called from ensureShareBaseUrl once the remote project is bound, before the build):
 * stamp params.subscribe.project/endpoint and PATCH subscribeEnabled only when it changed.
 * Never throws; failures are a non-blocking Notice and retried on the next publish.
 */
export async function syncSubscribeOnPublish(
	plugin: FridayPlugin,
	ctx: {
		projectName: string;
		projectId: string;
		auth: { token: string; kind: 'user' | 'guest' };
		getConfig: (projectName: string) => Promise<Record<string, unknown>>;
		saveConfig: (projectName: string, key: string, value: unknown) => Promise<boolean>;
	},
): Promise<void> {
	try {
		const config = await ctx.getConfig(ctx.projectName);
		const params = (config.params && typeof config.params === 'object' ? config.params : {}) as Record<string, unknown>;
		const plan = planPublishSubscribe(params.subscribe, {
			projectId: ctx.projectId,
			endpoint: subscribeEndpoint(apiBase(plugin)),
			guest: ctx.auth.kind === 'guest',
		});
		if (!plan.params) return;
		let next = plan.params;
		if (plan.patch !== null) {
			const outcome = await patchSubscribeEnabled(plugin, ctx.auth.token, ctx.projectId, plan.patch);
			next = applyPatchOutcome(next, plan.patch, outcome);
			if (outcome === 'plan_required') new Notice(tr(plugin, 'ui.subscribe_plan_required'));
			else if (outcome === 'error') new Notice(tr(plugin, 'ui.subscribe_sync_failed'));
		}
		await ctx.saveConfig(ctx.projectName, 'params', { ...params, subscribe: next });
	} catch (e) {
		console.warn('[subscribe] publish sync failed', e);
	}
}

// ---------------------------------------------------------------- list / delete

export type ListSubscribersResult = {
	subscribers: SubscriberRecord[];
	total?: number;
	nextCursor: string | null;
};

/** One page of subscribers (cursor pagination). */
export async function listSubscribers(
	plugin: FridayPlugin,
	projectId: string,
	opts?: { cursor?: string | null; limit?: number },
): Promise<ListSubscribersResult> {
	const auth = await userToken(plugin);
	if (!auth || auth.kind === 'guest') {
		throw new Error(tr(plugin, 'ui.subscribe_guest_hint'));
	}
	const limit = opts?.limit ?? 50;
	const cursor = opts?.cursor ? `&cursor=${encodeURIComponent(opts.cursor)}` : '';
	const path = `/v1/projects/${encodeURIComponent(projectId)}/subscribers?limit=${limit}${cursor}`;
	const r = await apiJson(plugin, auth.token, 'GET', path);
	if (r.status !== 200 || !r.json) {
		throw new Error(`HTTP ${r.status} ${errorCode(r.json)}`.trim());
	}
	const page = r.json as unknown as SubscribersPage;
	return {
		subscribers: page.subscribers ?? [],
		total: typeof page.total === 'number' ? page.total : undefined,
		nextCursor: page.nextCursor ?? null,
	};
}

/** Remove one subscriber. 404 is treated as already gone (ok). */
export async function deleteSubscriber(
	plugin: FridayPlugin,
	projectId: string,
	subscriberId: string,
): Promise<{ ok: boolean; error?: string }> {
	const auth = await userToken(plugin);
	if (!auth || auth.kind === 'guest') {
		return { ok: false, error: tr(plugin, 'ui.subscribe_guest_hint') };
	}
	const path = `/v1/projects/${encodeURIComponent(projectId)}/subscribers/${encodeURIComponent(subscriberId)}`;
	const r = await apiJson(plugin, auth.token, 'DELETE', path);
	if ((r.status >= 200 && r.status < 300) || r.status === 404) return { ok: true };
	return { ok: false, error: `HTTP ${r.status} ${errorCode(r.json)}`.trim() };
}

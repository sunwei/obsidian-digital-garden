/**
 * Access keys + scope catalog — Advanced panel.
 * Keys stay Dashboard-primary; scopes can be created in-plugin before publish.
 */
import { Notice, requestUrl } from 'obsidian';
import type FridayPlugin from '../main';
import { withMdfridayClientHeader } from '../mdfriday-client';
import { resolveApiBaseUrl, resolveSiteBaseUrl } from '../cloudflare-env';
import { resolveRemoteProjectId } from '../services/remote-project-context';

export type AccessKeyStatus = {
	projectId: string;
	activeKeyCount: number;
};

export type ScopeListItem = {
	slug: string;
	name: string;
	pageCount: number;
};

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
	method: 'GET' | 'POST' | 'PATCH',
	pathName: string,
	body?: unknown,
): Promise<{ status: number; json: Record<string, unknown> | null }> {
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
	return { status: res.status, json };
}

export function dashboardAccessUrl(plugin: FridayPlugin, projectId: string | null): string {
	const site = resolveSiteBaseUrl(plugin.settings).replace(/\/$/, '');
	const q = projectId ? `?id=${encodeURIComponent(projectId)}` : '';
	return `${site}/dashboard/access/${q}`;
}

/**
 * Register the local project's pre-minted `p_…` on the API (no content publish required).
 */
export async function ensureProjectRegistered(
	plugin: FridayPlugin,
	projectName: string,
): Promise<string | null> {
	const mgr = plugin.projectServiceManager;
	if (!mgr) return null;
	const auth = await userToken(plugin);
	if (!auth || auth.kind === 'guest') return null;
	// Verify remote still exists — stale local binding (e.g. after E2E delete) must not short-circuit.
	const existing = await resolveRemoteProjectId(plugin, projectName, {
		rematch: true,
		verify: true,
		force: true,
	});
	if (existing) return existing;
	const ensured = await mgr.ensureShareBaseUrl(projectName);
	if ('error' in ensured) {
		new Notice(ensured.error);
		return null;
	}
	return ensured.projectId;
}

/**
 * Active access-key count for the local project (resolves Cloudflare binding like Subscribe).
 * Null when guest / unbound / error.
 */
export async function getAccessKeyStatus(
	plugin: FridayPlugin,
	projectName: string,
): Promise<AccessKeyStatus | null> {
	const projectId = await resolveRemoteProjectId(plugin, projectName, { rematch: true });
	if (!projectId) return null;
	const auth = await userToken(plugin);
	if (!auth || auth.kind === 'guest') return null;
	try {
		const r = await apiJson(
			plugin,
			auth.token,
			'GET',
			`/v1/projects/${encodeURIComponent(projectId)}/access-keys?status=active`,
		);
		if (r.status !== 200 || !r.json) return null;
		const keysCandidate = r.json.keys ?? r.json.accessKeys;
		const keys = Array.isArray(keysCandidate)
			? keysCandidate
			: Array.isArray(r.json)
				? (r.json as unknown[])
				: [];
		return { projectId, activeKeyCount: keys.length };
	} catch {
		return null;
	}
}

export async function listScopes(
	plugin: FridayPlugin,
	projectName: string,
): Promise<{ projectId: string; scopes: ScopeListItem[] } | null> {
	const projectId = await ensureProjectRegistered(plugin, projectName);
	if (!projectId) return null;
	const auth = await userToken(plugin);
	if (!auth || auth.kind === 'guest') return null;
	const r = await apiJson(
		plugin,
		auth.token,
		'GET',
		`/v1/projects/${encodeURIComponent(projectId)}/scopes`,
	);
	if (r.status !== 200 || !r.json) return null;
	const raw = Array.isArray(r.json.scopes) ? r.json.scopes : [];
	const scopes: ScopeListItem[] = raw
		.filter((s): s is Record<string, unknown> => !!s && typeof s === 'object')
		.map((s) => ({
			slug: String(s.slug ?? ''),
			name: String(s.name ?? s.slug ?? ''),
			pageCount: Number(s.pageCount ?? 0),
		}))
		.filter((s) => s.slug);
	return { projectId, scopes };
}

export async function createScope(
	plugin: FridayPlugin,
	projectName: string,
	input: { slug: string; name?: string },
): Promise<ScopeListItem | null> {
	const projectId = await ensureProjectRegistered(plugin, projectName);
	if (!projectId) return null;
	const auth = await userToken(plugin);
	if (!auth || auth.kind === 'guest') return null;
	const r = await apiJson(
		plugin,
		auth.token,
		'POST',
		`/v1/projects/${encodeURIComponent(projectId)}/scopes`,
		{ slug: input.slug, ...(input.name ? { name: input.name } : {}) },
	);
	if (r.status !== 200 && r.status !== 201) return null;
	const slug = String(r.json?.slug ?? input.slug);
	return {
		slug,
		name: String(r.json?.name ?? input.name ?? slug),
		pageCount: Number(r.json?.pageCount ?? 0),
	};
}

export function readAccessEnabled(params: Record<string, unknown> | null | undefined): boolean {
	const raw = params?.access;
	if (!raw || typeof raw !== 'object') return false;
	return (raw as Record<string, unknown>).enabled === true;
}

export function writeAccessParams(
	prevParams: Record<string, unknown> | null | undefined,
	enabled: boolean,
	opts: { guest: boolean },
): Record<string, unknown> {
	const base = prevParams && typeof prevParams === 'object' ? { ...prevParams } : {};
	const on = !opts.guest && enabled;
	if (!on) {
		const prev = base.access;
		if (!prev || typeof prev !== 'object') {
			// Never configured and still off — omit the key.
			delete base.access;
			return base;
		}
		base.access = { ...(prev as Record<string, unknown>), enabled: false };
		return base;
	}
	const prev = base.access && typeof base.access === 'object' ? (base.access as Record<string, unknown>) : {};
	base.access = { ...prev, enabled: true };
	return base;
}

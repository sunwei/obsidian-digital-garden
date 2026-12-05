/**
 * Access keys + scope catalog — Advanced panel + in-plugin key lifecycle Modal.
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

export type AccessKeyGrant = {
	scope: string;
	target?: string;
	value?: string;
};

export type AccessKeyRow = {
	id: string;
	label: string;
	kind: string;
	status: string;
	source?: string;
	secretHint?: string | null;
	note?: string | null;
	grants: AccessKeyGrant[];
	grantsSummary: string[];
	expiresAt?: number | null;
};

export type AccessKeyCreateInput = {
	label: string;
	note?: string | null;
	grants: AccessKeyGrant[];
};

export type AccessKeyCreateResult = {
	key: AccessKeyRow;
	secret?: string;
	secretGrouped?: string;
	shareLink?: string;
};

function apiBase(plugin: FridayPlugin): string {
	return resolveApiBaseUrl(plugin.settings);
}

async function userToken(plugin: FridayPlugin): Promise<{ token: string; kind: 'user' | 'guest' } | null> {
	const mgr = plugin.projectServiceManager;
	if (!mgr) return null;
	return mgr.resolveAuthToken();
}

function tr(plugin: FridayPlugin, key: string, params?: Record<string, string | number>): string {
	return plugin.i18n?.t?.(key, params) ?? key;
}

function errorCode(json: Record<string, unknown> | null): string {
	const e = json?.error as { code?: string } | string | undefined;
	return typeof e === 'string' ? e : e?.code ?? '';
}

function errorMessage(json: Record<string, unknown> | null, fallback: string): string {
	const e = json?.error as { message?: string } | string | undefined;
	if (typeof e === 'string' && e.trim()) return e;
	if (e && typeof e === 'object' && typeof e.message === 'string' && e.message.trim()) return e.message;
	return fallback;
}

function parseGrant(raw: unknown): AccessKeyGrant | null {
	if (!raw || typeof raw !== 'object') return null;
	const g = raw as Record<string, unknown>;
	const scope = String(g.scope ?? '').trim();
	if (!scope) return null;
	return {
		scope,
		...(typeof g.target === 'string' && g.target ? { target: g.target } : {}),
		...(typeof g.value === 'string' && g.value ? { value: g.value } : {}),
	};
}

function parseAccessKeyRow(raw: unknown): AccessKeyRow | null {
	if (!raw || typeof raw !== 'object') return null;
	const k = raw as Record<string, unknown>;
	const id = String(k.id ?? '').trim();
	if (!id) return null;
	const grantsRaw = Array.isArray(k.grants) ? k.grants : [];
	const grants = grantsRaw.map(parseGrant).filter((g): g is AccessKeyGrant => !!g);
	const summaryRaw = Array.isArray(k.grantsSummary) ? k.grantsSummary : [];
	const grantsSummary = summaryRaw.map((s) => String(s)).filter(Boolean);
	return {
		id,
		label: String(k.label ?? 'Key'),
		kind: String(k.kind ?? 'reader'),
		status: String(k.status ?? 'active'),
		source: typeof k.source === 'string' ? k.source : undefined,
		secretHint: typeof k.secretHint === 'string' ? k.secretHint : null,
		note: typeof k.note === 'string' ? k.note : null,
		grants,
		grantsSummary: grantsSummary.length ? grantsSummary : grants.map((g) => g.scope),
		expiresAt: typeof k.expiresAt === 'number' ? k.expiresAt : null,
	};
}

async function apiJson(
	plugin: FridayPlugin,
	token: string,
	method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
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

/** List access keys for a bound project. Optional status filter (active|paused|revoked). */
export async function listAccessKeys(
	plugin: FridayPlugin,
	projectId: string,
	opts?: { status?: string },
): Promise<AccessKeyRow[]> {
	const auth = await userToken(plugin);
	if (!auth || auth.kind === 'guest') {
		throw new Error(tr(plugin, 'ui.access_guest_hint'));
	}
	const q = opts?.status ? `?status=${encodeURIComponent(opts.status)}` : '';
	const r = await apiJson(
		plugin,
		auth.token,
		'GET',
		`/v1/projects/${encodeURIComponent(projectId)}/access-keys${q}`,
	);
	if (r.status !== 200 || !r.json) {
		throw new Error(errorMessage(r.json, `HTTP ${r.status} ${errorCode(r.json)}`.trim()));
	}
	const keysCandidate = r.json.keys ?? r.json.accessKeys;
	const raw = Array.isArray(keysCandidate)
		? keysCandidate
		: Array.isArray(r.json)
			? (r.json as unknown[])
			: [];
	return raw.map(parseAccessKeyRow).filter((k): k is AccessKeyRow => !!k);
}

export async function createAccessKey(
	plugin: FridayPlugin,
	projectId: string,
	input: AccessKeyCreateInput,
): Promise<AccessKeyCreateResult> {
	const auth = await userToken(plugin);
	if (!auth || auth.kind === 'guest') {
		throw new Error(tr(plugin, 'ui.access_guest_hint'));
	}
	const r = await apiJson(
		plugin,
		auth.token,
		'POST',
		`/v1/projects/${encodeURIComponent(projectId)}/access-keys`,
		{
			label: input.label || 'Reader',
			note: input.note || null,
			grants: input.grants,
		},
	);
	if (r.status < 200 || r.status >= 300 || !r.json) {
		throw new Error(errorMessage(r.json, `HTTP ${r.status}`));
	}
	const key =
		parseAccessKeyRow(r.json.key ?? r.json.accessKey ?? r.json) ??
		({
			id: String(r.json.id ?? ''),
			label: input.label || 'Reader',
			kind: 'reader',
			status: 'active',
			grants: input.grants,
			grantsSummary: input.grants.map((g) => g.scope),
		} satisfies AccessKeyRow);
	return {
		key,
		secret: typeof r.json.secret === 'string' ? r.json.secret : undefined,
		secretGrouped: typeof r.json.secretGrouped === 'string' ? r.json.secretGrouped : undefined,
		shareLink: typeof r.json.shareLink === 'string' ? r.json.shareLink : undefined,
	};
}

export async function patchAccessKey(
	plugin: FridayPlugin,
	projectId: string,
	keyId: string,
	body: Record<string, unknown>,
): Promise<AccessKeyRow | null> {
	const auth = await userToken(plugin);
	if (!auth || auth.kind === 'guest') {
		throw new Error(tr(plugin, 'ui.access_guest_hint'));
	}
	const r = await apiJson(
		plugin,
		auth.token,
		'PATCH',
		`/v1/projects/${encodeURIComponent(projectId)}/access-keys/${encodeURIComponent(keyId)}`,
		body,
	);
	if (r.status < 200 || r.status >= 300) {
		throw new Error(errorMessage(r.json, `HTTP ${r.status}`));
	}
	return parseAccessKeyRow(r.json?.key ?? r.json?.accessKey ?? r.json);
}

export async function getAccessKeySecret(
	plugin: FridayPlugin,
	projectId: string,
	keyId: string,
): Promise<string> {
	const auth = await userToken(plugin);
	if (!auth || auth.kind === 'guest') {
		throw new Error(tr(plugin, 'ui.access_guest_hint'));
	}
	const r = await apiJson(
		plugin,
		auth.token,
		'GET',
		`/v1/projects/${encodeURIComponent(projectId)}/access-keys/${encodeURIComponent(keyId)}/secret`,
	);
	if (r.status !== 200 || !r.json || typeof r.json.secret !== 'string') {
		throw new Error(errorMessage(r.json, `HTTP ${r.status}`));
	}
	return r.json.secret;
}

export async function reissueAccessKey(
	plugin: FridayPlugin,
	projectId: string,
	keyId: string,
): Promise<AccessKeyCreateResult> {
	const auth = await userToken(plugin);
	if (!auth || auth.kind === 'guest') {
		throw new Error(tr(plugin, 'ui.access_guest_hint'));
	}
	const r = await apiJson(
		plugin,
		auth.token,
		'POST',
		`/v1/projects/${encodeURIComponent(projectId)}/access-keys/${encodeURIComponent(keyId)}/reissue`,
		{},
	);
	if (r.status < 200 || r.status >= 300 || !r.json) {
		throw new Error(errorMessage(r.json, `HTTP ${r.status}`));
	}
	const key =
		parseAccessKeyRow(r.json.key ?? r.json.accessKey ?? r.json) ??
		({
			id: keyId,
			label: 'Key',
			kind: 'reader',
			status: 'active',
			grants: [],
			grantsSummary: [],
		} satisfies AccessKeyRow);
	return {
		key,
		secret: typeof r.json.secret === 'string' ? r.json.secret : undefined,
		secretGrouped: typeof r.json.secretGrouped === 'string' ? r.json.secretGrouped : undefined,
		shareLink: typeof r.json.shareLink === 'string' ? r.json.shareLink : undefined,
	};
}

export async function revokeAccessKey(
	plugin: FridayPlugin,
	projectId: string,
	keyId: string,
): Promise<void> {
	const auth = await userToken(plugin);
	if (!auth || auth.kind === 'guest') {
		throw new Error(tr(plugin, 'ui.access_guest_hint'));
	}
	const r = await apiJson(
		plugin,
		auth.token,
		'POST',
		`/v1/projects/${encodeURIComponent(projectId)}/access-keys/${encodeURIComponent(keyId)}/revoke`,
		{},
	);
	if (r.status < 200 || r.status >= 300) {
		throw new Error(errorMessage(r.json, `HTTP ${r.status}`));
	}
}

/** Build grants from selected scope slugs + optional folder narrow (Dashboard parity). */
export function buildAccessGrants(
	scopeSlugs: string[],
	folder?: string | null,
): AccessKeyGrant[] | null {
	const picked = scopeSlugs.map((s) => s.trim()).filter(Boolean);
	if (!picked.length) return null;
	if (picked.includes('*')) return [{ scope: '*' }];
	const folderRaw = (folder || '').trim();
	const folderNorm = folderRaw ? (folderRaw.endsWith('/') ? folderRaw : `${folderRaw}/`) : '';
	return picked.map((slug) =>
		folderNorm ? { scope: slug, target: 'folder', value: folderNorm } : { scope: slug },
	);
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

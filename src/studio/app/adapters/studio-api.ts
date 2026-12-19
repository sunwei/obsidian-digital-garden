import { requestUrl } from 'obsidian';
import type FridayPlugin from '../../../main';
import { withMdfridayClientHeader } from '../../../mdfriday-client';
import { resolveApiBaseUrl } from '../../../cloudflare-env';
import { ensureProjectRegistered } from '../../../access/access-service';

export type StudioApiResult = {
	status: number;
	json: Record<string, unknown> | null;
};

function apiBase(plugin: FridayPlugin): string {
	return resolveApiBaseUrl(plugin.settings);
}

export async function studioAuth(
	plugin: FridayPlugin,
): Promise<{ token: string; kind: 'user' | 'guest' } | null> {
	const mgr = plugin.projectServiceManager;
	if (!mgr) return null;
	return mgr.resolveAuthToken();
}

export async function studioApi(
	plugin: FridayPlugin,
	method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
	path: string,
	body?: unknown,
): Promise<StudioApiResult> {
	const auth = await studioAuth(plugin);
	if (!auth) return { status: 401, json: null };
	const url = `${apiBase(plugin)}${path}`;
	const res = await requestUrl({
		url,
		method,
		headers: withMdfridayClientHeader(url, {
			Authorization: `Bearer ${auth.token}`,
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

export function studioError(json: Record<string, unknown> | null, fallback: string): string {
	const err = json?.error;
	if (typeof err === 'string' && err.trim()) return err;
	if (err && typeof err === 'object' && typeof (err as { message?: unknown }).message === 'string') {
		return String((err as { message: string }).message);
	}
	return fallback;
}

export async function resolveStudioProjectId(
	plugin: FridayPlugin,
	projectName: string,
): Promise<string | null> {
	return ensureProjectRegistered(plugin, projectName);
}

export async function listStudioRemoteProjects(
	plugin: FridayPlugin,
): Promise<Array<{ id: string; title: string; name: string }>> {
	const mgr = plugin.projectServiceManager;
	if (!mgr) return [];
	const local = await mgr.listProjects();
	const out: Array<{ id: string; title: string; name: string }> = [];
	for (const project of local) {
		if (!project.name || project.name.startsWith('_mdf_')) continue;
		const id = await resolveStudioProjectId(plugin, project.name);
		if (id) out.push({ id, title: project.name, name: project.name });
	}
	return out;
}

export function asArray(value: unknown): Record<string, unknown>[] {
	return Array.isArray(value)
		? value.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
		: [];
}

export function asString(value: unknown): string {
	return typeof value === 'string' ? value : '';
}

export function asNumber(value: unknown): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : Number(value) || 0;
}

export function formatDay(value: unknown): string {
	const n = asNumber(value);
	if (!n) return '';
	return new Date(n).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function moneyLabel(amountMinor: number, currency = 'USD'): string {
	const major = (amountMinor / 100).toFixed(2);
	if (currency === 'EUR') return `€${major}`;
	return `$${major}`;
}

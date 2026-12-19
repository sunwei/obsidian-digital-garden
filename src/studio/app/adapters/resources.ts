import type {
	ManageResourceDraft,
	ManageResourceItem
} from '@mdfriday/ui/manage-resources';
import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';
import {
	asArray,
	asNumber,
	asString,
	resolveStudioProjectId,
	studioApi,
	studioError
} from './studio-api';

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;

function toItem(row: Record<string, unknown>): ManageResourceItem {
	return {
		slug: asString(row.slug),
		name: asString(row.title) || asString(row.slug),
		pageCount: asNumber(row.pageCount),
		activeKeyCount: asNumber(row.activeKeyCount),
		inProject: true,
		declaredIn: asString(row.slug) || null,
		sharedKeyEnabled: false
	};
}

export async function loadStudioResources(
	plugin: FridayPlugin,
	projectName: string
): Promise<ManageResourceItem[]> {
	const projectId = await resolveStudioProjectId(plugin, projectName);
	if (!projectId) return [];
	const res = await studioApi(plugin, 'GET', `/v1/projects/${encodeURIComponent(projectId)}/resources`);
	if (res.status !== 200) return [];
	return asArray(res.json?.resources).map(toItem);
}

export type SaveStudioResourceResult =
	| { ok: true; resource: ManageResourceItem }
	| { ok: false; message: string };

export async function saveStudioResource(
	plugin: FridayPlugin,
	projectName: string,
	draft: ManageResourceDraft
): Promise<SaveStudioResourceResult> {
	const projectId = await resolveStudioProjectId(plugin, projectName);
	if (!projectId) return { ok: false, message: studioT(plugin, 'manage_resources_load_failed') };
	const slug = draft.slug.trim().toLowerCase();
	const name = draft.name.trim() || slug;
	if (draft.id) {
		const list = await loadStudioResources(plugin, projectName);
		const current = list.find((item) => item.slug === draft.id);
		if (!current) return { ok: false, message: studioT(plugin, 'manage_resources_missing') };
		const remote = await studioApi(plugin, 'GET', `/v1/projects/${encodeURIComponent(projectId)}/resources`);
		const row = asArray(remote.json?.resources).find((item) => asString(item.slug) === draft.id);
		const id = asString(row?.id);
		if (!id) return { ok: false, message: studioT(plugin, 'manage_resources_missing') };
		const patched = await studioApi(plugin, 'PATCH', `/v1/resources/${encodeURIComponent(id)}`, { title: name });
		if (patched.status !== 200) {
			return { ok: false, message: studioError(patched.json, studioT(plugin, 'manage_resources_load_failed')) };
		}
		return { ok: true, resource: toItem(patched.json ?? { slug, title: name }) };
	}
	if (!SLUG_RE.test(slug)) {
		return { ok: false, message: studioT(plugin, 'manage_resources_slug_invalid') };
	}
	const created = await studioApi(plugin, 'POST', `/v1/projects/${encodeURIComponent(projectId)}/resources`, {
		slug,
		title: name
	});
	if (created.status !== 201 && created.status !== 200) {
		return { ok: false, message: studioError(created.json, studioT(plugin, 'manage_resources_exists')) };
	}
	return { ok: true, resource: toItem(created.json ?? { slug, title: name }) };
}

export async function countStudioResources(projectName: string, plugin?: FridayPlugin): Promise<number> {
	if (!plugin) return 0;
	return (await loadStudioResources(plugin, projectName)).length;
}

export async function resourceIdBySlug(
	plugin: FridayPlugin,
	projectName: string,
	slugOrId: string
): Promise<string | null> {
	const projectId = await resolveStudioProjectId(plugin, projectName);
	if (!projectId) return null;
	const res = await studioApi(plugin, 'GET', `/v1/projects/${encodeURIComponent(projectId)}/resources`);
	const row = asArray(res.json?.resources).find(
		(item) => asString(item.id) === slugOrId || asString(item.slug) === slugOrId
	);
	return row ? asString(row.id) : null;
}

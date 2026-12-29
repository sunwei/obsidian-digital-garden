import type {
	ManageResourceDraft,
	ManageResourceItem
} from '@mdfriday/ui/manage-resources';
import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';
import { authToken, manageOperations, workspacePath } from './manage-data';
import { asNumber, asString } from './studio-api';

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

/** Resource lists are keyed by slug, so keep only the first row for each slug. */
function uniqueBySlug<T extends { slug: string }>(items: T[]): T[] {
	const seen = new Set<string>();
	return items.filter((item) => {
		if (seen.has(item.slug)) return false;
		seen.add(item.slug);
		return true;
	});
}

export async function loadStudioResources(
	plugin: FridayPlugin,
	projectName: string
): Promise<ManageResourceItem[]> {
	const ops = manageOperations(plugin);
	if (!ops) return [];
	const rows = await ops.listResources(workspacePath(plugin), projectName, await authToken(plugin));
	return uniqueBySlug((rows ?? []).map(toItem));
}

/**
 * Resources of one project for selection lists, each with the project's display title
 * from its configuration (Manage / Branding).
 */
export async function loadStudioProjectResourceChoices(
	plugin: FridayPlugin,
	projectName: string
): Promise<Array<ManageResourceItem & { projectTitle: string }>> {
	const ops = manageOperations(plugin);
	if (!ops) return [];
	const rows = await ops.listProjectResources(workspacePath(plugin), projectName, await authToken(plugin));
	return uniqueBySlug((rows ?? []).map((row) => ({
		slug: row.slug,
		name: row.name,
		pageCount: row.pageCount,
		activeKeyCount: 0,
		inProject: true,
		declaredIn: row.slug || null,
		sharedKeyEnabled: false,
		projectTitle: row.projectTitle
	})));
}

/** Resources stored in the workspace cache, without a remote request. Null when nothing is cached. */
export async function loadCachedStudioResources(
	plugin: FridayPlugin,
	projectName: string
): Promise<ManageResourceItem[] | null> {
	const ops = manageOperations(plugin);
	if (!ops) return null;
	const rows = await ops.listResources(workspacePath(plugin), projectName, null, true);
	return rows ? uniqueBySlug(rows.map(toItem)) : null;
}

export type SaveStudioResourceResult =
	| { ok: true; resource: ManageResourceItem }
	| { ok: false; message: string };

export async function saveStudioResource(
	plugin: FridayPlugin,
	projectName: string,
	draft: ManageResourceDraft
): Promise<SaveStudioResourceResult> {
	const ops = manageOperations(plugin);
	if (!ops) return { ok: false, message: studioT(plugin, 'manage_resources_load_failed') };
	const result = await ops.saveResource(workspacePath(plugin), projectName, await authToken(plugin), {
		...(draft.id ? { id: draft.id } : {}),
		slug: draft.slug,
		name: draft.name
	});
	if (result.ok && result.data) return { ok: true, resource: toItem(result.data) };
	if (result.code === 'missing') return { ok: false, message: studioT(plugin, 'manage_resources_missing') };
	if (result.code === 'slug_invalid') return { ok: false, message: studioT(plugin, 'manage_resources_slug_invalid') };
	if (result.code === 'exists') {
		return { ok: false, message: result.message || studioT(plugin, 'manage_resources_exists') };
	}
	if (result.code === 'project_unavailable') {
		return { ok: false, message: studioT(plugin, 'manage_resources_load_failed') };
	}
	return { ok: false, message: result.message || studioT(plugin, 'manage_resources_load_failed') };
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
	const ops = manageOperations(plugin);
	if (!ops) return null;
	return ops.resourceIdBySlug(workspacePath(plugin), projectName, await authToken(plugin), slugOrId);
}

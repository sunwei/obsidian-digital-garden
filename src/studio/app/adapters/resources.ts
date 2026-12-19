/**
 * Studio Resources adapter.
 *
 * Fake catalog for UI flow. Swap the body of these functions to the real
 * access-service calls when wiring:
 *   loadStudioResources  → listScopes(plugin, projectName)
 *   saveStudioResource   → createScope(...) or PATCH /scopes/:slug { name }
 *
 * Real GET /v1/projects/:id/scopes items:
 *   slug, name, declaredIn, root, epoch, pageCount, activeKeyCount, sharedKeyEnabled
 * Real POST body: { slug, name? }
 * Real PATCH body: { name?, sharedKeyEnabled? }
 */
import type {
	ManageResourceDraft,
	ManageResourceItem
} from '@mdfriday/ui/manage-resources';
import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** In-memory fake store keyed by project name. */
const catalogs = new Map<string, ManageResourceItem[]>();

function seedCatalog(): ManageResourceItem[] {
	return [
		{
			slug: 'member-guide',
			name: 'Member guide',
			pageCount: 3,
			activeKeyCount: 2,
			inProject: true,
			declaredIn: 'member-guide',
			sharedKeyEnabled: false
		},
		{
			slug: 'library',
			name: 'Library',
			pageCount: 12,
			activeKeyCount: 4,
			inProject: true,
			declaredIn: 'library',
			sharedKeyEnabled: false
		},
		{
			slug: 'welcome',
			name: 'Welcome',
			pageCount: 1,
			activeKeyCount: 3,
			inProject: true,
			declaredIn: 'welcome',
			sharedKeyEnabled: true
		},
		{
			slug: 'templates',
			name: 'Publish templates',
			pageCount: 0,
			activeKeyCount: 1,
			inProject: false,
			declaredIn: null,
			sharedKeyEnabled: false
		},
		{
			slug: 'vip',
			name: 'VIP archive',
			pageCount: 0,
			activeKeyCount: 1,
			inProject: false,
			declaredIn: null,
			sharedKeyEnabled: false
		}
	];
}

function catalogFor(projectName: string): ManageResourceItem[] {
	const key = projectName || '_';
	let list = catalogs.get(key);
	if (!list) {
		list = seedCatalog();
		catalogs.set(key, list);
	}
	return list;
}

function cloneItems(items: ManageResourceItem[]): ManageResourceItem[] {
	return items.map((item) => ({ ...item }));
}

/**
 * Reserved signature for the real request:
 * `listScopes(plugin, projectName)` then map ScopeListItem + extras.
 */
export async function loadStudioResources(
	plugin: FridayPlugin,
	projectName: string
): Promise<ManageResourceItem[]> {
	void plugin;
	await sleep(140);
	return cloneItems(catalogFor(projectName));
}

export type SaveStudioResourceResult =
	| { ok: true; resource: ManageResourceItem }
	| { ok: false; message: string };

/**
 * Reserved signature for the real request:
 * - create: `createScope(plugin, projectName, { slug, name? })`
 * - edit: PATCH `/v1/projects/:id/scopes/:slug` `{ name }`
 */
export async function saveStudioResource(
	plugin: FridayPlugin,
	projectName: string,
	draft: ManageResourceDraft
): Promise<SaveStudioResourceResult> {
	await sleep(280);
	const list = catalogFor(projectName);
	const slug = draft.slug.trim().toLowerCase();
	const name = draft.name.trim() || slug;

	if (draft.id) {
		const index = list.findIndex((item) => item.slug === draft.id);
		if (index < 0) return { ok: false, message: studioT(plugin, 'manage_resources_missing') };
		list[index] = { ...list[index]!, name };
		return { ok: true, resource: { ...list[index]! } };
	}

	if (!SLUG_RE.test(slug)) {
		return { ok: false, message: studioT(plugin, 'manage_resources_slug_invalid') };
	}
	if (list.some((item) => item.slug === slug)) {
		return { ok: false, message: studioT(plugin, 'manage_resources_exists') };
	}

	const created: ManageResourceItem = {
		slug,
		name,
		pageCount: 0,
		activeKeyCount: 0,
		inProject: false,
		declaredIn: null,
		sharedKeyEnabled: false
	};
	list.unshift(created);
	return { ok: true, resource: { ...created } };
}

export function countStudioResources(projectName: string): number {
	return catalogFor(projectName).length;
}

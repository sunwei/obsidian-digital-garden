import type { ManageHubCard } from '@mdfriday/ui/manage-hub';
import type FridayPlugin from '../../../main';
import type { ProjectInfo } from '../../../services/project';
import type { LocalProjectPathInfo } from '../../../services/project-path';
import { studioT } from '../i18n';
import { loadStudioProjectContext } from './project-run';
import { formatVaultPath, vaultRelativeProjectPath } from './projects';
import { loadStudioManageResource, readCachedStudioManageResource } from './manage-data';
export type StudioManageHub = {
	name: string;
	liveLabel: string;
	folderPath: string;
	previewSrc?: string;
	cards: ManageHubCard[];
};

function asRecord(value: unknown): Record<string, unknown> {
	return value && typeof value === 'object' && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

function asString(value: unknown): string {
	return typeof value === 'string' ? value.trim() : '';
}

function titleCase(value: string): string {
	if (!value) return value;
	return value.charAt(0).toUpperCase() + value.slice(1);
}

function brandingStatus(plugin: FridayPlugin, config: Record<string, unknown>): string {
	return asString(config.title) || studioT(plugin, 'manage_not_set');
}

function themeStatus(plugin: FridayPlugin, params: Record<string, unknown>): string {
	const mdfriday = asRecord(params.mdfriday);
	const family = asString(mdfriday.family);
	const variant = asString(mdfriday.variant);
	if (family && variant && family !== variant) return `${titleCase(family)} · ${variant}`;
	if (family) return titleCase(family);
	if (variant) return variant;
	return studioT(plugin, 'manage_not_set');
}

function storeStatus(plugin: FridayPlugin, count: number): string {
	if (count === 0) return studioT(plugin, 'manage_off');
	if (count === 1) return studioT(plugin, 'manage_store_one');
	return studioT(plugin, 'manage_store_many', { count });
}

function resourcesStatus(plugin: FridayPlugin, count: number): string {
	if (count === 0) return studioT(plugin, 'manage_off');
	if (count === 1) return studioT(plugin, 'manage_resources_one');
	return studioT(plugin, 'manage_resources_many', { count });
}

function accessStatus(plugin: FridayPlugin, count: number): string {
	if (count === 0) return studioT(plugin, 'manage_off');
	if (count === 1) return studioT(plugin, 'manage_keys_one');
	return studioT(plugin, 'manage_keys_many', { count });
}

function formsStatus(plugin: FridayPlugin, count: number): string {
	if (count === 0) return studioT(plugin, 'manage_off');
	if (count === 1) return studioT(plugin, 'manage_forms_one');
	return studioT(plugin, 'manage_forms_many', { count });
}

function hubCards(
	plugin: FridayPlugin,
	config: Record<string, unknown>,
	counts: { forms: number; resources: number; keys: number; products: number }
): ManageHubCard[] {
	const params = asRecord(config.params);
	const { forms, resources, keys, products } = counts;
	return [
		{
			id: 'branding',
			title: studioT(plugin, 'manage_branding'),
			description: studioT(plugin, 'manage_branding_desc'),
			status: brandingStatus(plugin, config)
		},
		{
			id: 'theme',
			title: studioT(plugin, 'manage_theme'),
			description: studioT(plugin, 'manage_theme_desc'),
			status: themeStatus(plugin, params)
		},
		{
			id: 'forms',
			title: studioT(plugin, 'manage_forms'),
			description: studioT(plugin, 'manage_forms_desc'),
			status: formsStatus(plugin, forms)
		},
		{
			id: 'resources',
			title: studioT(plugin, 'manage_resources'),
			description: studioT(plugin, 'manage_resources_desc'),
			status: resourcesStatus(plugin, resources)
		},
		{
			id: 'access',
			title: studioT(plugin, 'manage_access'),
			description: studioT(plugin, 'manage_access_desc'),
			status: accessStatus(plugin, keys)
		},
		{
			id: 'store',
			title: studioT(plugin, 'manage_store'),
			description: studioT(plugin, 'manage_store_desc'),
			status: storeStatus(plugin, products)
		}
	];
}

function liveLabelFor(plugin: FridayPlugin, ctx: { liveUrl: string; host: string }): string {
	return ctx.liveUrl
		? `${studioT(plugin, 'manage_live')} · ${ctx.host}`
		: studioT(plugin, 'manage_not_published');
}

/** Publication label from the local project-state cache, without a remote request. */
export async function loadCachedStudioManageStatus(
	plugin: FridayPlugin,
	projectName: string
): Promise<{ liveLabel: string; liveUrl: string }> {
	const ctx = await loadStudioProjectContext(plugin, projectName, { cachedOnly: true });
	return { liveLabel: liveLabelFor(plugin, ctx), liveUrl: ctx.liveUrl };
}

/** Publication label through the core cache. The remote list is requested only when the cache is empty or older than 60 seconds. */
export async function loadStudioManageStatus(
	plugin: FridayPlugin,
	projectName: string
): Promise<{ liveLabel: string; liveUrl: string }> {
	const ctx = await loadStudioProjectContext(plugin, projectName);
	return { liveLabel: liveLabelFor(plugin, ctx), liveUrl: ctx.liveUrl };
}

export async function loadStudioManagePath(plugin: FridayPlugin, projectName: string): Promise<string> {
	const mgr = plugin.projectServiceManager;
	const info = mgr ? await mgr.getProjectInfo(projectName) : null;
	return info
		? vaultRelativeProjectPath(plugin, info as ProjectInfo & LocalProjectPathInfo)
		: formatVaultPath(projectName);
}

export async function loadStudioManageHub(
	plugin: FridayPlugin,
	projectName: string
): Promise<StudioManageHub> {
	const mgr = plugin.projectServiceManager;
	const [config, folderPath] = await Promise.all([
		mgr ? mgr.getConfig(projectName) : Promise.resolve({} as Record<string, unknown>),
		loadStudioManagePath(plugin, projectName)
	]);
	const [forms, resources, accessKeys, products] = await Promise.all([
		loadStudioManageResource(plugin, projectName, 'forms'),
		loadStudioManageResource(plugin, projectName, 'resources'),
		loadStudioManageResource(plugin, projectName, 'accessKeys'),
		loadStudioManageResource(plugin, projectName, 'products')
	]);
	console.log('[studio]', 'manage-hub', projectName);
	return {
		name: projectName,
		liveLabel: '',
		folderPath,
		cards: hubCards(plugin, config, {
			forms: forms.length,
			resources: resources.length,
			keys: accessKeys.filter((row) => String(row.id ?? '').trim()).length,
			products: products.length
		})
	};
}

/** Manage cards built from local project config and the workspace cache, without a remote request. */
export async function loadCachedStudioManageHub(
	plugin: FridayPlugin,
	projectName: string
): Promise<ManageHubCard[]> {
	const mgr = plugin.projectServiceManager;
	const [config, forms, resources, accessKeys, products] = await Promise.all([
		mgr ? mgr.getConfig(projectName) : Promise.resolve({} as Record<string, unknown>),
		readCachedStudioManageResource(plugin, projectName, 'forms'),
		readCachedStudioManageResource(plugin, projectName, 'resources'),
		readCachedStudioManageResource(plugin, projectName, 'accessKeys'),
		readCachedStudioManageResource(plugin, projectName, 'products')
	]);
	return hubCards(plugin, config, {
		forms: forms?.length ?? 0,
		resources: resources?.length ?? 0,
		keys: (accessKeys ?? []).filter((row) => String(row.id ?? '').trim()).length,
		products: products?.length ?? 0
	});
}
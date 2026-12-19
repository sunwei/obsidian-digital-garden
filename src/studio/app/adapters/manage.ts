import type { ManageHubCard } from '@mdfriday/ui/manage-hub';
import type FridayPlugin from '../../../main';
import { readSubscribeParams } from '../../../subscribe/subscribe-core';
import { studioT } from '../i18n';
import { loadStudioProjectContext } from './project-run';
import { countStudioResources } from './resources';
import { countStudioAccessKeys } from './manage-access';
import { countStudioStoreProducts } from './manage-store';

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
	projectName: string
): ManageHubCard[] {
	const params = asRecord(config.params);
	const subscribe = readSubscribeParams(params.subscribe);
	const forms = Array.isArray(params.forms) ? params.forms.length : subscribe ? 1 : 0;
	const resources = countStudioResources(projectName);
	const keys = countStudioAccessKeys(projectName);
	const products = countStudioStoreProducts(projectName);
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

export async function loadStudioManageHub(
	plugin: FridayPlugin,
	projectName: string
): Promise<StudioManageHub> {
	const mgr = plugin.projectServiceManager;
	const [ctx, config, info] = await Promise.all([
		loadStudioProjectContext(plugin, projectName),
		mgr ? mgr.getConfig(projectName) : Promise.resolve({} as Record<string, unknown>),
		mgr ? mgr.getProjectInfo(projectName) : Promise.resolve(null)
	]);
	const folderPath = info?.path
		? info.path.replace(/\\/g, '/').split('/').slice(-2).join('/')
		: `workspace/${projectName}`;
	console.log('[studio]', 'manage-hub', projectName);
	return {
		name: projectName,
		liveLabel: ctx.liveUrl
			? `${studioT(plugin, 'manage_live')} · ${ctx.host}`
			: studioT(plugin, 'manage_not_published'),
		folderPath,
		cards: hubCards(plugin, config, projectName)
	};
}

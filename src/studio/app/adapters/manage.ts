import type { ManageHubCard } from '@mdfriday/ui/manage-hub';
import type FridayPlugin from '../../../main';
import { readSubscribeParams } from '../../../subscribe/subscribe-core';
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

function brandingStatus(config: Record<string, unknown>): string {
	return asString(config.title) || 'Not set';
}

function themeStatus(params: Record<string, unknown>): string {
	const mdfriday = asRecord(params.mdfriday);
	const family = asString(mdfriday.family);
	const variant = asString(mdfriday.variant);
	if (family && variant && family !== variant) return `${titleCase(family)} · ${variant}`;
	if (family) return titleCase(family);
	if (variant) return variant;
	return 'Not set';
}

function storeStatus(count: number): string {
	if (count === 0) return 'Off';
	if (count === 1) return '1 product';
	return `${count} products`;
}

function resourcesStatus(count: number): string {
	if (count === 0) return 'Off';
	if (count === 1) return '1 resource';
	return `${count} resources`;
}

function accessStatus(count: number): string {
	if (count === 0) return 'Off';
	if (count === 1) return '1 key';
	return `${count} keys`;
}

function hubCards(config: Record<string, unknown>, projectName: string): ManageHubCard[] {
	const params = asRecord(config.params);
	const subscribe = readSubscribeParams(params.subscribe);
	const forms = Array.isArray(params.forms) ? params.forms.length : subscribe ? 1 : 0;
	const resources = countStudioResources(projectName);
	const keys = countStudioAccessKeys(projectName);
	const products = countStudioStoreProducts(projectName);
	return [
		{
			id: 'branding',
			title: 'Branding',
			description: 'Title, logo, favicon, and navigation links',
			status: brandingStatus(config)
		},
		{
			id: 'theme',
			title: 'Theme',
			description: 'The look visitors see on this site',
			status: themeStatus(params)
		},
		{
			id: 'forms',
			title: 'Forms',
			description: 'Create forms that collect visitor contacts',
			status: forms === 0 ? 'Off' : forms === 1 ? '1 form' : `${forms} forms`
		},
		{
			id: 'resources',
			title: 'Resources',
			description: 'Named access groups for protected pages and products',
			status: resourcesStatus(resources)
		},
		{
			id: 'access',
			title: 'Access',
			description: 'Create keys, choose resources, and assign optional Audience contacts',
			status: accessStatus(keys)
		},
		{
			id: 'store',
			title: 'Store',
			description: 'Sell products and digital goods from this site',
			status: storeStatus(products)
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
		liveLabel: ctx.liveUrl ? `Live · ${ctx.host}` : 'Not published yet',
		folderPath,
		cards: hubCards(config, projectName)
	};
}

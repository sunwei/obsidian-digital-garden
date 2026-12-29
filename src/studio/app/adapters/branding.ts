import type { ImageSearchItem } from '@mdfriday/ui/image-search-dialog';
import type { ManageBrandingValue } from '@mdfriday/ui/manage-branding';
import type { NavLinkItem } from '@mdfriday/ui/sortable-nav-links';
import { Notice } from 'obsidian';
import type FridayPlugin from '../../../main';
import { brandPathForUi, userBrandPath } from '../../../branding/brand-path';
import { listVaultImageChoices, vaultImageSrc } from '../../../branding/pick-vault-image';
import {
	ensureStoreNavLink,
	isCommerceEnabled,
	isStoreNavUrl,
	isZhLocale
} from '../../../commerce/commerce-core';
import { studioT } from '../i18n';
import { canRemoveBranding } from '../../../settings/domains/domain-view';
import { authToken, manageOperations, workspacePath } from './manage-data';

export type StudioBranding = {
	title: string;
	logoPath: string;
	logoSrc: string | null;
	faviconPath: string;
	faviconSrc: string | null;
	navLinks: NavLinkItem[];
	images: ImageSearchItem[];
	showBadge: boolean;
};

function asRecord(value: unknown): Record<string, unknown> {
	return value && typeof value === 'object' && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

function asString(value: unknown): string {
	return typeof value === 'string' ? value.trim() : '';
}

function toNavLinks(raw: unknown): NavLinkItem[] {
	if (!Array.isArray(raw)) return [];
	return raw
		.map((item, index) => {
			if (!item || typeof item !== 'object') return null;
			const rec = item as Record<string, unknown>;
			const label = asString(rec.title) || asString(rec.label);
			const href = asString(rec.url) || asString(rec.href);
			if (!label || !href) return null;
			return { id: `nav-${index}-${label}`, label, href };
		})
		.filter((row): row is NavLinkItem => !!row);
}

export function resolveStudioBrandSrc(plugin: FridayPlugin, path: string): string | null {
	const rel = brandPathForUi(path);
	if (!rel) return null;
	if (/^https?:\/\//i.test(rel) || rel.startsWith('data:')) return rel;
	return vaultImageSrc(plugin.app, rel) || null;
}

/** Remote branding settings can predate the store; keep the Store link while commerce is on. */
async function keepStoreNavLink(
	plugin: FridayPlugin,
	projectName: string,
	config: Record<string, unknown>,
	params: Record<string, unknown>
): Promise<unknown> {
	const mgr = plugin.projectServiceManager;
	const services = asRecord(config.services);
	if (!mgr || !isCommerceEnabled(config) || !services.mdfriday) return params.navLinks;
	const current = Array.isArray(params.navLinks) ? params.navLinks : [];
	const hasStore = current.some((item) => {
		const row = asRecord(item);
		return isStoreNavUrl(asString(row.url) || asString(row.href));
	});
	if (hasStore) return params.navLinks;
	const title = isZhLocale(plugin.i18n?.getCurrentLanguage?.()) ? '商店' : 'Store';
	const next = ensureStoreNavLink(current, title);
	await mgr.saveConfig(projectName, 'params', { ...params, navLinks: next });
	return next;
}

export async function loadStudioBranding(
	plugin: FridayPlugin,
	projectName: string
): Promise<StudioBranding> {
	const ops = plugin.foundryPublishService?.workspaceManageOperations?.();
	const config =
		ops && plugin.absWorkspacePath
			? await ops.getBranding(plugin.absWorkspacePath, projectName, await authToken(plugin))
			: plugin.projectServiceManager
				? await plugin.projectServiceManager.getConfig(projectName)
				: {};
	const params = asRecord(config.params);
	const navLinks = await keepStoreNavLink(plugin, projectName, config, params);
	const logoPath = brandPathForUi(params.logo);
	const faviconPath = brandPathForUi(params.favicon);
	return {
		title: asString(config.title) || projectName,
		logoPath,
		logoSrc: resolveStudioBrandSrc(plugin, logoPath),
		faviconPath,
		faviconSrc: resolveStudioBrandSrc(plugin, faviconPath),
		navLinks: toNavLinks(navLinks),
		images: listVaultImageChoices(plugin.app),
		showBadge: params.branding !== false
	};
}

function rejectReservedBrand(plugin: FridayPlugin, path: string): boolean {
	if (!path) return true;
	if (userBrandPath(path)) return true;
	new Notice(studioT(plugin, 'branding_image_folder'));
	return false;
}

export async function saveStudioBranding(
	plugin: FridayPlugin,
	projectName: string,
	value: ManageBrandingValue
): Promise<boolean> {
	const mgr = plugin.projectServiceManager;
	if (!mgr) {
		new Notice(studioT(plugin, 'project_unavailable'));
		return false;
	}
	if (!rejectReservedBrand(plugin, value.logoPath) || !rejectReservedBrand(plugin, value.faviconPath)) {
		return false;
	}
	try {
		const ops = plugin.foundryPublishService?.workspaceManageOperations?.();
		if (!ops || !plugin.absWorkspacePath) {
			new Notice(studioT(plugin, 'branding_save_failed'));
			return false;
		}
		const saved = await ops.saveBranding(
			plugin.absWorkspacePath,
			projectName,
			{
				title: value.title,
				logoPath: value.logoPath,
				faviconPath: value.faviconPath,
				navLinks: value.navLinks.map((link) => ({ label: link.label, href: link.href }))
			},
			await authToken(plugin)
		);
		if (!saved.ok) {
			new Notice(studioT(plugin, 'branding_save_failed'));
			return false;
		}
		return true;
	} catch (error) {
		new Notice(error instanceof Error ? error.message : studioT(plugin, 'branding_save_failed'));
		return false;
	}
}

export async function saveStudioBadge(
	plugin: FridayPlugin,
	projectName: string,
	showBadge: boolean
): Promise<boolean> {
	const hide = !showBadge && canRemoveBranding(plugin);
	const branding = hide ? false : true;
	const mgr = plugin.projectServiceManager;
	if (mgr) {
		const config = await mgr.getConfig(projectName);
		const params =
			config.params && typeof config.params === 'object' && !Array.isArray(config.params)
				? { ...(config.params as Record<string, unknown>) }
				: {};
		params.branding = branding;
		await mgr.saveConfig(projectName, 'params', params);
	}
	const ops = manageOperations(plugin);
	if (!ops) return true;
	const saved = await ops.saveProjectSettings(workspacePath(plugin), projectName, await authToken(plugin), {
		paramOverrides: { mdfridayBranding: branding },
	});
	if (!saved.ok) {
		new Notice(studioT(plugin, 'branding_save_failed'));
		return false;
	}
	return true;
}

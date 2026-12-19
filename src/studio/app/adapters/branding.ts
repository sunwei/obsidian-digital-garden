import type { ImageSearchItem } from '@mdfriday/ui/image-search-dialog';
import type { ManageBrandingValue } from '@mdfriday/ui/manage-branding';
import type { NavLinkItem } from '@mdfriday/ui/sortable-nav-links';
import { Notice } from 'obsidian';
import type FridayPlugin from '../../../main';
import { brandPathForUi, userBrandPath } from '../../../branding/brand-path';
import { listVaultImageChoices, vaultImageSrc } from '../../../branding/pick-vault-image';
import { studioT } from '../i18n';

export type StudioBranding = {
	title: string;
	logoPath: string;
	logoSrc: string | null;
	faviconPath: string;
	faviconSrc: string | null;
	navLinks: NavLinkItem[];
	images: ImageSearchItem[];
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

export async function loadStudioBranding(
	plugin: FridayPlugin,
	projectName: string
): Promise<StudioBranding> {
	const config = plugin.projectServiceManager
		? await plugin.projectServiceManager.getConfig(projectName)
		: {};
	const params = asRecord(config.params);
	const logoPath = brandPathForUi(params.logo);
	const faviconPath = brandPathForUi(params.favicon);
	return {
		title: asString(config.title) || projectName,
		logoPath,
		logoSrc: resolveStudioBrandSrc(plugin, logoPath),
		faviconPath,
		faviconSrc: resolveStudioBrandSrc(plugin, faviconPath),
		navLinks: toNavLinks(params.navLinks),
		images: listVaultImageChoices(plugin.app)
	};
}

function serializeNavLinks(links: NavLinkItem[]): Array<{ title: string; url: string }> {
	return links
		.map((link) => ({ title: link.label.trim(), url: link.href.trim() }))
		.filter((link) => link.title && link.url);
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
		const config = await mgr.getConfig(projectName);
		const params = { ...asRecord(config.params) };
		params.logo = value.logoPath;
		params.favicon = value.faviconPath;
		params.navLinks = serializeNavLinks(value.navLinks);
		const titleOk = await mgr.saveConfig(projectName, 'title', value.title);
		const paramsOk = await mgr.saveConfig(projectName, 'params', params);
		if (!titleOk || !paramsOk) {
			new Notice(studioT(plugin, 'branding_save_failed'));
			return false;
		}
		console.log('[studio]', 'branding-save', projectName);
		return true;
	} catch (error) {
		console.log('[studio]', 'branding-save-failed', error);
		new Notice(error instanceof Error ? error.message : studioT(plugin, 'branding_save_failed'));
		return false;
	}
}

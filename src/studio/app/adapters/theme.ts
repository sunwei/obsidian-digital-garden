import type { ManageThemeFilter, ManageThemeItem } from '@mdfriday/ui/manage-theme';
import { digitalGardenThemeCategories, digitalGardenThemes } from '@mdfriday/core';
import { Notice } from 'obsidian';
import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';
import { resolveSiteBaseUrl } from '../../../cloudflare-env';
import { themeApiService } from '../../../theme/themeApiService';
import { buildThemeConfigPatch } from '../../../theme/theme-config';
import type { CatalogEntry } from '../../../theme/types';
import { authToken } from './manage-data';

export type StudioThemeCatalog = {
	themes: ManageThemeItem[];
	filters: ManageThemeFilter[];
	selectedId: string;
};

function asRecord(value: unknown): Record<string, unknown> {
	return value && typeof value === 'object' && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

function titleCaseKind(id: string): string {
	if (id === 'digital-garden') return 'Digital Garden';
	return id
		.split('-')
		.filter(Boolean)
		.map((part) => part.charAt(0).toUpperCase() + part.slice(1))
		.join(' ');
}

function themeDescription(entry: CatalogEntry): string {
	const raw = entry.description?.trim() ?? '';
	const tagsJoined = entry.tags.join(' · ');
	if (raw && raw !== entry.name && raw !== tagsJoined) {
		return raw;
	}
	if (entry.kinds.length) return entry.kinds.map(titleCaseKind).join(' · ');
	if (entry.tags.length) return entry.tags.join(' · ');
	return entry.name;
}

function toThemeItem(entry: CatalogEntry): ManageThemeItem {
	return {
		id: entry.slug,
		name: entry.name,
		version: entry.version,
		description: themeDescription(entry),
		thumbnail: entry.coverUrl || entry.thumbnail || null,
		kinds: entry.kinds,
		tags: entry.tags,
		entitled: Boolean(entry.entitled && entry.packUrl)
	};
}

export function filtersFromThemes(plugin: FridayPlugin, themes: CatalogEntry[]): ManageThemeFilter[] {
	return [
		{ id: 'all', label: studioT(plugin, 'manage_theme_filter_all') },
		...digitalGardenThemeCategories(themes).map((id) => ({ id, label: titleCaseKind(id) }))
	];
}

async function resolveCurrentTheme(
	plugin: FridayPlugin,
	projectName: string
): Promise<CatalogEntry | null> {
	const mgr = plugin.projectServiceManager;
	const config = mgr ? await mgr.getConfig(projectName) : {};
	const mdfriday = asRecord(asRecord(config.params).mdfriday);
	const family = typeof mdfriday.family === 'string' ? mdfriday.family : '';
	const variant = typeof mdfriday.variant === 'string' ? mdfriday.variant : '';
	if (family && variant) {
		const matched = await themeApiService.findByFamilyVariant(family, variant, plugin);
		if (matched) return matched;
	}
	const imports = asRecord(config.module).imports;
	const first = Array.isArray(imports) ? asRecord(imports[0]).path : '';
	if (typeof first === 'string' && first) {
		const themes = await themeApiService.getAllThemes(plugin);
		return themes.find((theme) => theme.packUrl === first) ?? null;
	}
	return null;
}

async function catalogView(
	plugin: FridayPlugin,
	projectName: string,
	catalog: CatalogEntry[]
): Promise<StudioThemeCatalog> {
	const ops = plugin.foundryPublishService?.workspaceManageOperations?.();
	const selectedId = ops
		? await ops.currentThemeId(plugin.absWorkspacePath, projectName, catalog)
		: ((await resolveCurrentTheme(plugin, projectName))?.slug ?? '');
	const gardenThemes = digitalGardenThemes(catalog);
	const listed = gardenThemes.map(toThemeItem);
	const current = catalog.find((theme) => theme.slug === selectedId);
	if (current && !listed.some((theme) => theme.id === current.slug)) {
		listed.push({ ...toThemeItem(current), hiddenFromList: true });
	}
	return {
		themes: listed,
		filters: filtersFromThemes(plugin, gardenThemes),
		selectedId
	};
}

export async function loadStudioThemes(
	plugin: FridayPlugin,
	projectName: string
): Promise<StudioThemeCatalog> {
	plugin.currentProjectName = projectName;
	const catalog = await themeApiService.getAllThemes(plugin);
	return catalogView(plugin, projectName, catalog);
}

/** Theme catalog stored in the workspace cache, without a remote request. Null when nothing is cached. */
export async function loadCachedStudioThemes(
	plugin: FridayPlugin,
	projectName: string
): Promise<StudioThemeCatalog | null> {
	const catalog = await themeApiService.getCachedThemes(plugin);
	if (!catalog) return null;
	return catalogView(plugin, projectName, catalog);
}

export function previewStudioTheme(plugin: FridayPlugin, themeId: string) {
	void (async () => {
		const entry = await themeApiService.getThemeBySlug(themeId, plugin);
		const site = resolveSiteBaseUrl(plugin.settings);
		const url = entry?.demoUrl || `${site.replace(/\/$/, '')}/demo/${themeId}/`;
		window.open(url, '_blank', 'noopener');
	})();
}

export async function applyStudioTheme(
	plugin: FridayPlugin,
	projectName: string,
	themeId: string
): Promise<boolean> {
	const mgr = plugin.projectServiceManager;
	if (!mgr) {
		new Notice(studioT(plugin, 'project_unavailable'));
		return false;
	}
	plugin.currentProjectName = projectName;
	try {
		const theme = await themeApiService.getThemeBySlug(themeId, plugin);
		if (!theme) {
			new Notice(studioT(plugin, 'theme_not_found'));
			return false;
		}
		if (!theme.packUrl) {
			new Notice(studioT(plugin, 'theme_locked', { name: theme.name }));
			return false;
		}
		const ops = plugin.foundryPublishService?.workspaceManageOperations?.();
		if (!ops || !plugin.absWorkspacePath) {
			new Notice(studioT(plugin, 'theme_apply_failed'));
			return false;
		}
		const applied = await ops.applyTheme(plugin.absWorkspacePath, projectName, theme, await authToken(plugin));
		if (!applied.ok) {
			new Notice(
				applied.code === 'theme_locked'
					? studioT(plugin, 'theme_locked', { name: theme.name })
					: studioT(plugin, 'theme_apply_failed')
			);
			return false;
		}
		await mgr.syncUserStaticConfig(projectName, theme);
		console.log('[studio]', 'theme-apply', projectName, theme.slug);
		return true;
	} catch (error) {
		console.log('[studio]', 'theme-apply-failed', error);
		new Notice(error instanceof Error ? error.message : studioT(plugin, 'theme_apply_failed'));
		return false;
	}
}

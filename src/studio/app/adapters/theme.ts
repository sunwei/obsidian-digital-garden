import type { ManageThemeFilter, ManageThemeItem } from '@mdfriday/ui/manage-theme';
import { Notice } from 'obsidian';
import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';
import { resolveSiteBaseUrl } from '../../../cloudflare-env';
import { themeApiService } from '../../../theme/themeApiService';
import { buildThemeConfigPatch } from '../../../theme/theme-config';
import type { CatalogEntry } from '../../../theme/types';

export type StudioThemeCatalog = {
	themes: ManageThemeItem[];
	filters: ManageThemeFilter[];
	selectedId: string;
};

const PREFERRED_KINDS = ['docs', 'wiki', 'digital-garden'];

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
	const kinds = new Set<string>();
	for (const theme of themes) {
		for (const kind of theme.kinds) {
			if (kind) kinds.add(kind);
		}
	}
	const extra = [...kinds].filter((kind) => !PREFERRED_KINDS.includes(kind)).sort();
	const ordered = [...PREFERRED_KINDS.filter((kind) => kinds.has(kind)), ...extra];
	return [
		{ id: 'all', label: studioT(plugin, 'manage_theme_filter_all') },
		...ordered.map((id) => ({ id, label: titleCaseKind(id) }))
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

export async function loadStudioThemes(
	plugin: FridayPlugin,
	projectName: string
): Promise<StudioThemeCatalog> {
	plugin.currentProjectName = projectName;
	const catalog = await themeApiService.getAllThemes(plugin);
	const current = await resolveCurrentTheme(plugin, projectName);
	return {
		themes: catalog.map(toThemeItem),
		filters: filtersFromThemes(plugin, catalog),
		selectedId: current?.slug ?? ''
	};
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
		const config = await mgr.getConfig(projectName);
		const patch = buildThemeConfigPatch(theme, undefined, asRecord(config.params));
		const moduleOk = await mgr.saveConfig(projectName, 'module', patch.module);
		const paramsOk = await mgr.saveConfig(projectName, 'params', patch.params);
		const markdown = { ...asRecord(config.markdown), useInternalRenderer: true };
		const markdownOk = await mgr.saveConfig(projectName, 'markdown', markdown);
		if (!moduleOk || !paramsOk || !markdownOk) {
			new Notice(studioT(plugin, 'theme_apply_failed'));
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

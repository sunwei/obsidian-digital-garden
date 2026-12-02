/**
 * Initial `config.json` for a new Garden project (pure; no Obsidian runtime).
 *
 * Shared by the plugin (`main.ts` collectInitialConfig) and the headless e2e driver so the
 * two cannot drift. The plugin owns this document; core only reads it.
 */
import type { CatalogEntry } from '../theme/types';
// `.ts` suffix: this module is also loaded by `node --test` (see tests/), which has no resolver.
import { buildThemeConfigPatch } from '../theme/theme-config.ts';

/**
 * `baseURL` a project is created with.
 *
 * Root-relative, so the generated HTML works on whatever origin serves it — local preview
 * picks a random port every time and must not be baked into the files. Publishing overrides
 * it per target right before the build (`ensureShareBaseUrl`): `/s/<siteId>/` for share
 * hosting, `/` for a custom domain. Core cannot choose for us: an empty `baseURL` makes the
 * build fall back to `http://localhost` (no port), which breaks every link in the preview.
 */
export const INITIAL_BASE_URL = '/';

export function buildInitialProjectConfig(opts: {
	projectName: string;
	publishMethod: string;
	/** Default theme from the catalog; null when the catalog is unavailable. */
	defaultEntry: CatalogEntry | null | undefined;
	useInternalRenderer: boolean;
}): Record<string, unknown> {
	const { projectName, publishMethod, defaultEntry, useInternalRenderer } = opts;
	const patch = defaultEntry?.packUrl ? buildThemeConfigPatch(defaultEntry) : null;

	return {
		// Basic settings
		baseURL: INITIAL_BASE_URL,
		title: projectName,
		contentDir: 'content',
		publishDir: 'public',
		defaultContentLanguage: 'en',

		// Taxonomies (default Hugo taxonomies)
		taxonomies: {
			tag: 'tags',
			category: 'categories',
		},

		// Theme — Foundry downloads pack.zip from module.imports[0].path at build time
		...(patch ? { module: patch.module } : {}),

		// Markdown renderer settings
		markdown: {
			useInternalRenderer,
		},

		// Site parameters
		params: {
			branding: true,
			...(patch ? patch.params : {}),
		},

		// Publish configuration
		publish: {
			method: publishMethod,
		},
	};
}

import type {CatalogEntry, MdfridayThemeParams} from './types';

/** Generate a temporary project ID for preview mode (not yet published). */
function generatePreviewProjectId(): string {
	return `local-${Date.now()}`;
}

/** User / plugin keys preserved across theme switches. */
const PRESERVED_PARAM_KEYS = new Set([
	'branding',
	'password',
	'logo',
	'favicon',
	'navLinks',
	'disqusShortname',
	'autoPublish',
	'lastPublishUrl',
	'mdfriday',
	// Plugin-owned per site (enabled/title/description/project/endpoint) — survives theme switches.
	'subscribe',
	'forms',
]);

/**
 * Standard Base capability roots. Always replaced from the theme.
 * Keep aligned with theme-pack CAP_ACTIVATION_DEFAULTS.
 * Every other siteParams key is a customParam default: write only when absent.
 */
const THEME_CAPABILITY_PARAM_KEYS = new Set([
	'search',
	'explorer',
	'graph',
	'clipboard',
	'breadcrumbs',
	'readerMode',
	'toc',
	'llmCopy',
	'subscribe',
]);

export function entryToMdfridayParams(
	entry: CatalogEntry,
	userStatic?: Record<string, true>,
): MdfridayThemeParams {
	const params: MdfridayThemeParams = {
		family: entry.family,
		variant: entry.variant,
		version: entry.version,
	};
	// Quartz 2.x Beer-source stack; keep defaults when catalog omits them.
	// Colors beyond the default seed are ThemePreset swatches (not layout variants).
	if (entry.family === 'quartz') {
		params.beerVersion = '5.0.5';
		params.beerSeed = '#3366cc';
		params.capsCssRoot = 'caps-v2';
	}
	if (userStatic && Object.keys(userStatic).length > 0) {
		params.userStatic = userStatic;
	}
	return params;
}

export function entryToModuleImport(entry: CatalogEntry): { path: string } {
	if (!entry.packUrl) {
		throw new Error(`Theme "${entry.slug}" is not entitled (${entry.lockReason ?? 'locked'})`);
	}
	return { path: entry.packUrl };
}

/** Empty logo/favicon must not lock out theme defaults (race can write ""). */
function isEmptyBrandString(value: unknown): boolean {
	return typeof value === 'string' && value.trim() === '';
}

function hasMeaningfulParam(prev: Record<string, unknown>, key: string): boolean {
	if (!(key in prev)) return false;
	if ((key === 'logo' || key === 'favicon') && isEmptyBrandString(prev[key])) return false;
	return true;
}

/**
 * Merge theme siteParams into existing config.params.
 * Capability keys always follow the theme. customParams fill only when the project
 * does not already have that key, so a user logo survives the next apply.
 * Empty logo/favicon strings are treated as unset so a wiped config can recover.
 * navLinks are owned by Advanced settings: never seed from the theme; keep the
 * project's value (or [] for new projects).
 */
export function mergeThemeSiteParams(
	existingParams: Record<string, unknown> | undefined,
	entry: CatalogEntry,
	userStatic?: Record<string, true>,
): Record<string, unknown> {
	const prev = existingParams ?? {};
	const preserved: Record<string, unknown> = {};
	for (const key of PRESERVED_PARAM_KEYS) {
		if (key === 'mdfriday') continue;
		if (!hasMeaningfulParam(prev, key)) continue;
		preserved[key] = prev[key];
	}

	const prevMdfriday = (prev.mdfriday as Record<string, unknown> | undefined) ?? {};
	const mdfriday = entryToMdfridayParams(entry, userStatic) as unknown as Record<string, unknown>;
	// Keep prior userStatic when caller did not pass a fresh scan.
	if (!userStatic && prevMdfriday.userStatic) {
		mdfriday.userStatic = prevMdfriday.userStatic;
	}

	const siteParams = entry.siteParams ?? {};
	const params: Record<string, unknown> = {};
	for (const [key, value] of Object.entries(siteParams)) {
		// Advanced owns navLinks — do not overwrite with theme defaults.
		if (key === 'navLinks') continue;
		if (THEME_CAPABILITY_PARAM_KEYS.has(key) || !hasMeaningfulParam(prev, key)) {
			// Special handling for subscribe: generate preview project ID if not set
			if (key === 'subscribe' && typeof value === 'object' && value !== null) {
				const sub = { ...value } as Record<string, unknown>;
				if (!sub.project) {
					sub.project = generatePreviewProjectId();
				}
				params[key] = sub;
			} else {
				params[key] = value;
			}
		} else {
			params[key] = prev[key];
		}
	}
	for (const [key, value] of Object.entries(preserved)) {
		if (!(key in params)) params[key] = value;
	}
	params.mdfriday = mdfriday;
	params.navLinks = 'navLinks' in prev ? prev.navLinks : [];
	return params;
}

export function buildThemeConfigPatch(
	entry: CatalogEntry,
	userStatic?: Record<string, true>,
	existingParams?: Record<string, unknown>,
): {
	module: { imports: Array<{ path: string }> };
	params: Record<string, unknown>;
} {
	return {
		module: { imports: [entryToModuleImport(entry)] },
		params: mergeThemeSiteParams(existingParams, entry, userStatic),
	};
}

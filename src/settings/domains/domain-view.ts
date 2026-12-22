import { dnsShortHost } from '../../services/dns-host';
import type FridayPlugin from '../../main';

export type UiT = (key: string, params?: Record<string, string | number>) => string;

/** `plugin.i18n.t` for `ui.*` keys. Short keys: `uiT(plugin)('domains_add')`. */
export function uiT(plugin: FridayPlugin): UiT {
	return (key, params) => plugin.i18n?.t?.(`ui.${key}`, params) ?? key;
}

/** Prefer server `quota.features`; fall back to plan name when features not yet refreshed. */
function hasQuotaFeature(plugin: FridayPlugin, feature: string, planFallback: string[]): boolean {
	const s = plugin.settings;
	const features = s.mdfQuotaFeatures || [];
	if (features.length > 0) return features.includes(feature);
	return planFallback.includes((s.mdfKeyPlan || '').toLowerCase());
}

/** Account can own custom domains (Personal+ / `custom_domain` feature). */
export function canUseCustomDomains(plugin: FridayPlugin): boolean {
	return hasQuotaFeature(plugin, 'custom_domain', ['personal', 'pro']);
}

/** Account can enable Selling / commerce (Personal+ / `commerce` feature from account API). */
export function canUseCommerce(plugin: FridayPlugin): boolean {
	return hasQuotaFeature(plugin, 'commerce', ['personal', 'pro']);
}

/** Tell open UIs (settings tab, sidebar picker) that domains / selection changed. */
export function notifyDomainsChanged(plugin: FridayPlugin, options: { listChanged?: boolean } = {}): void {
	const service = plugin.foundryPublishService;
	if (
		options.listChanged !== false &&
		service &&
		plugin.absWorkspacePath &&
		typeof service.workspaceManageOperations === 'function'
	) {
		void service.workspaceManageOperations().invalidateDomains(plugin.absWorkspacePath).catch(() => undefined);
	}
	plugin.app.workspace.trigger('friday:domains-changed');
}

export function isApexHost(hostname: string): boolean {
	return dnsShortHost(hostname) === '@';
}

export function stripScheme(url: string): string {
	return url.replace(/^https?:\/\//, '').replace(/\/$/, '');
}

export function siteUrlOrHost(url: string | null | undefined, fallbackHost: string): string {
	return url && url.trim() ? url : `https://${fallbackHost}/`;
}

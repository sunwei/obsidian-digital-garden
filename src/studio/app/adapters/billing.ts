import type FridayPlugin from '../../../main';
import { resolveAccountBaseUrl, resolveSiteBaseUrl } from '../../../cloudflare-env';
import { OBSIDIAN_PROTOCOL_ACTION, OBSIDIAN_PROTOCOL_PLUGIN } from '../../../setting';
import { studioApi, studioError } from './studio-api';

export type BillingSubscription = {
	plan: string;
	trial: { active: boolean; endsAt: number | null };
	subscription: {
		interval: 'month' | 'year' | null;
		currentPeriodEnd: number | null;
	} | null;
	usage: {
		storage: { used: number; limit: number };
		domains: { used: number; limit: number };
		campaignEmail: { used: number; limit: number };
		transactionalEmail: { used: number };
	};
	upgrades: { personal: boolean; pro: boolean; domainAddon: boolean };
	portalAvailable: boolean;
};

function asRecord(value: unknown): Record<string, unknown> {
	return value && typeof value === 'object' && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

function asNumber(value: unknown): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

export function siteUrl(plugin: FridayPlugin, path: string): string {
	const base = resolveSiteBaseUrl(plugin.settings);
	return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

/** Creem success URL that returns a signed-in plugin checkout to Usage & billing. */
export function pluginCheckoutSuccessUrl(plugin: FridayPlugin): string {
	const account = resolveAccountBaseUrl(plugin.settings);
	const returnProtocol =
		`obsidian://${OBSIDIAN_PROTOCOL_ACTION}?plugin=${OBSIDIAN_PROTOCOL_PLUGIN}` +
		`&event=upgrade&status=ok&return=billing`;
	const u = new URL(`${account}/`);
	u.searchParams.set('upgraded', '1');
	u.searchParams.set('purpose', 'upgrade');
	u.searchParams.set('source', 'plugin');
	u.searchParams.set('plugin', OBSIDIAN_PROTOCOL_PLUGIN);
	u.searchParams.set('claimed', '1');
	u.searchParams.set('return', 'billing');
	u.searchParams.set('return_protocol', returnProtocol);
	return u.toString();
}

export async function loadBillingSubscription(
	plugin: FridayPlugin
): Promise<{ data: BillingSubscription | null; error: string }> {
	const res = await studioApi(plugin, 'GET', '/v1/billing/subscription');
	if (res.status === 401) return { data: null, error: 'login' };
	if (res.status < 200 || res.status >= 300 || !res.json) {
		return { data: null, error: studioError(res.json, 'Could not load billing') };
	}
	const trial = asRecord(res.json.trial);
	const subscription = res.json.subscription ? asRecord(res.json.subscription) : null;
	const usage = asRecord(res.json.usage);
	const storage = asRecord(usage.storage);
	const domains = asRecord(usage.domains);
	const campaign = asRecord(usage.campaignEmail);
	const transactional = asRecord(usage.transactionalEmail);
	const upgrades = asRecord(res.json.upgrades);
	const interval = subscription?.interval === 'month' || subscription?.interval === 'year' ? subscription.interval : null;
	return {
		error: '',
		data: {
			plan: typeof res.json.plan === 'string' ? res.json.plan : 'free',
			trial: {
				active: trial.active === true,
				endsAt: typeof trial.endsAt === 'number' ? trial.endsAt : null,
			},
			subscription: subscription
				? {
						interval,
						currentPeriodEnd:
							typeof subscription.currentPeriodEnd === 'number' ? subscription.currentPeriodEnd : null,
					}
				: null,
			usage: {
				storage: { used: asNumber(storage.used), limit: asNumber(storage.limit) },
				domains: { used: asNumber(domains.used), limit: asNumber(domains.limit) },
				campaignEmail: { used: asNumber(campaign.used), limit: asNumber(campaign.limit) },
				transactionalEmail: { used: asNumber(transactional.used) },
			},
			upgrades: {
				personal: upgrades.personal === true,
				pro: upgrades.pro === true,
				domainAddon: upgrades.domainAddon === true,
			},
			portalAvailable: res.json.portalAvailable === true,
		},
	};
}

export async function startBillingCheckout(
	plugin: FridayPlugin,
	body: { kind: 'plan' | 'domain'; plan?: 'personal' | 'pro'; interval: 'month' | 'year' }
): Promise<{ checkoutUrl: string | null; error: string }> {
	const res = await studioApi(plugin, 'POST', '/v1/billing/checkout', {
		...body,
		quantity: 1,
		successUrl: pluginCheckoutSuccessUrl(plugin),
	});
	if (res.status < 200 || res.status >= 300 || !res.json) {
		return { checkoutUrl: null, error: studioError(res.json, 'Checkout failed') };
	}
	if (typeof res.json.checkoutUrl === 'string' && res.json.checkoutUrl) {
		return { checkoutUrl: res.json.checkoutUrl, error: '' };
	}
	if (res.json.mode === 'dev_mock') {
		const path = body.kind === 'domain' ? '/v1/billing/dev/activate-domain' : '/v1/billing/dev/activate-plan';
		const activated = await studioApi(plugin, 'POST', path, {
			plan: body.plan,
			interval: body.interval,
		});
		if (activated.status < 200 || activated.status >= 300) {
			return { checkoutUrl: null, error: studioError(activated.json, 'Checkout failed') };
		}
		return { checkoutUrl: null, error: '' };
	}
	return { checkoutUrl: null, error: studioError(res.json, 'Checkout failed') };
}

export async function openBillingPortal(plugin: FridayPlugin): Promise<string> {
	const res = await studioApi(plugin, 'GET', '/v1/billing/portal');
	if (res.status < 200 || res.status >= 300 || !res.json) {
		return studioError(res.json, 'Portal unavailable');
	}
	if (typeof res.json.url === 'string' && res.json.url) {
		window.open(res.json.url, '_blank', 'noreferrer');
		return '';
	}
	return 'Portal unavailable';
}

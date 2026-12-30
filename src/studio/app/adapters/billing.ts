import type FridayPlugin from '../../../main';
import { resolveAccountBaseUrl, resolveSiteBaseUrl } from '../../../cloudflare-env';
import { OBSIDIAN_PROTOCOL_ACTION, OBSIDIAN_PROTOCOL_PLUGIN } from '../../../setting';
import { studioApi, studioError } from './studio-api';

export type BillingInterval = 'month' | 'year';

export type BillingSubscription = {
	plan: string;
	trial: { active: boolean; ended: boolean; endsAt: number | null };
	subscription: {
		status: string;
		interval: BillingInterval | null;
		amount: number | null;
		currentPeriodEnd: number | null;
		cancelAtPeriodEnd: boolean;
	} | null;
	usage: {
		storage: { used: number; limit: number };
		domains: { used: number; limit: number; addons: number; addonsEnding: number };
		campaignEmail: { used: number; limit: number };
		transactionalEmail: { used: number };
	};
	upgrades: {
		personal: boolean;
		pro: boolean;
		domainAddon: boolean;
		/** Set when upgrading changes the existing subscription in place. */
		changePlan: { plan: 'pro'; interval: BillingInterval; amount: number } | null;
	};
	domainAddonOptions: Array<{ interval: BillingInterval; amount: number }>;
	portalAvailable: boolean;
};

function asInterval(value: unknown): BillingInterval | null {
	return value === 'month' || value === 'year' ? value : null;
}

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
export function pluginCheckoutSuccessUrl(plugin: FridayPlugin, addonsBefore?: number): string {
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
	if (addonsBefore !== undefined) {
		u.searchParams.set('kind', 'domain');
		u.searchParams.set('addons', String(addonsBefore));
	}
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
	const interval = asInterval(subscription?.interval);
	const change = asRecord(upgrades.changePlan);
	const changeInterval = asInterval(change.interval);
	const options = Array.isArray(res.json.domainAddonOptions)
		? res.json.domainAddonOptions.map(asRecord)
		: [{ interval: 'year', amount: 9.99, available: true }];
	return {
		error: '',
		data: {
			plan: typeof res.json.plan === 'string' ? res.json.plan : 'free',
			trial: {
				active: trial.active === true,
				ended: trial.ended === true,
				endsAt: typeof trial.endsAt === 'number' ? trial.endsAt : null,
			},
			subscription: subscription
				? {
						status: typeof subscription.status === 'string' ? subscription.status : 'active',
						interval,
						amount: typeof subscription.amount === 'number' ? subscription.amount : null,
						cancelAtPeriodEnd: subscription.cancelAtPeriodEnd === true,
						currentPeriodEnd:
							typeof subscription.currentPeriodEnd === 'number' ? subscription.currentPeriodEnd : null,
					}
				: null,
			usage: {
				storage: { used: asNumber(storage.used), limit: asNumber(storage.limit) },
				domains: {
					used: asNumber(domains.used),
					limit: asNumber(domains.limit),
					addons: asNumber(domains.addons),
					addonsEnding: asNumber(domains.addonsEnding),
				},
				campaignEmail: { used: asNumber(campaign.used), limit: asNumber(campaign.limit) },
				transactionalEmail: { used: asNumber(transactional.used) },
			},
			upgrades: {
				personal: upgrades.personal === true,
				pro: upgrades.pro === true,
				domainAddon: upgrades.domainAddon === true,
				changePlan:
					change.plan === 'pro' && changeInterval
						? { plan: 'pro', interval: changeInterval, amount: asNumber(change.amount) }
						: null,
			},
			domainAddonOptions: options.flatMap((o) => {
				const i = asInterval(o.interval);
				return i && o.available === true ? [{ interval: i, amount: asNumber(o.amount) }] : [];
			}),
			portalAvailable: res.json.portalAvailable === true,
		},
	};
}

export async function startBillingCheckout(
	plugin: FridayPlugin,
	body: { kind: 'plan' | 'domain'; plan?: 'personal' | 'pro'; interval: BillingInterval },
	addonsBefore = 0
): Promise<{ checkoutUrl: string | null; error: string }> {
	const res = await studioApi(plugin, 'POST', '/v1/billing/checkout', {
		...body,
		quantity: 1,
		successUrl: pluginCheckoutSuccessUrl(plugin, body.kind === 'domain' ? addonsBefore : undefined),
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

/** Charges the prorated difference now. Call only after the user confirmed. */
export async function changeBillingPlan(plugin: FridayPlugin, plan: 'pro'): Promise<boolean> {
	const res = await studioApi(plugin, 'POST', '/v1/billing/change-plan', { plan, confirm: true });
	return res.status >= 200 && res.status < 300;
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

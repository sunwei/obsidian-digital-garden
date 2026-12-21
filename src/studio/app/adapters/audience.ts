import type {
	AudienceOverview,
	AudiencePersonDetail,
	AudiencePersonDraft,
	AudiencePersonRow
} from '@mdfriday/ui/audience-shared';
import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';
import { authToken, manageOperations, workspacePath } from './manage-data';
import {
	asArray,
	asNumber,
	asString,
	formatDay,
	moneyLabel,
	studioError
} from './studio-api';

function tagsFor(row: Record<string, unknown>): AudiencePersonRow['tags'] {
	const tags: AudiencePersonRow['tags'] = [];
	if (asNumber(row.subscriptionCount) > 0) tags.push('subscriber');
	if (asNumber(row.orderCount) > 0) tags.push('customer');
	return tags;
}

function toRow(row: Record<string, unknown>): AudiencePersonRow {
	return {
		id: asString(row.id),
		name: asString(row.name) || undefined,
		email: asString(row.email),
		tags: tagsFor(row),
		addedAtLabel: formatDay(row.createdAt),
		sourceLabel: asNumber(row.orderCount) > 0 ? 'Checkout' : 'Site form'
	};
}

function toOverview(plugin: FridayPlugin, people: Record<string, unknown>[]): AudienceOverview {
	const subscribers = people.filter((p) => asNumber(p.subscriptionCount) > 0).length;
	const customers = people.filter((p) => asNumber(p.orderCount) > 0).length;
	return {
		metrics: [
			{
				id: 'total',
				label: studioT(plugin, 'audience_metric_total'),
				value: String(people.length),
				hint: studioT(plugin, 'audience_metric_total_hint', { count: subscribers }),
				tone: 'up'
			},
			{
				id: 'subscribers',
				label: studioT(plugin, 'audience_metric_subscribers'),
				value: String(subscribers),
				hint: studioT(plugin, 'audience_metric_subscribers_hint', { count: subscribers }),
				tone: 'up'
			},
			{
				id: 'customers',
				label: studioT(plugin, 'audience_metric_customers'),
				value: String(customers),
				hint: studioT(plugin, 'audience_metric_customers_hint'),
				tone: 'neutral'
			},
			{
				id: 'access',
				label: studioT(plugin, 'audience_metric_access'),
				value: String(customers),
				hint: studioT(plugin, 'audience_metric_access_hint', { count: customers }),
				tone: 'up'
			}
		],
		people: people.map(toRow)
	};
}

/** Audience across the account, loaded through the core service and its workspace cache. */
export async function loadAudienceOverview(plugin: FridayPlugin): Promise<AudienceOverview> {
	const ops = manageOperations(plugin);
	const people = ops ? ((await ops.listPeople(workspacePath(plugin), await authToken(plugin))) ?? []) : [];
	return toOverview(plugin, people);
}

/** Audience already stored in the workspace cache. Null when nothing is cached. */
export async function loadCachedAudienceOverview(plugin: FridayPlugin): Promise<AudienceOverview | null> {
	const ops = manageOperations(plugin);
	if (!ops) return null;
	const people = await ops.listPeople(workspacePath(plugin), null, true);
	return people ? toOverview(plugin, people) : null;
}

function toPersonDetail(
	plugin: FridayPlugin,
	id: string,
	json: Record<string, unknown>
): AudiencePersonDetail {
	const person = (json.person ?? {}) as Record<string, unknown>;
	const subscriptions = asArray(json.subscriptions);
	const orders = asArray(json.orders);
	const resources = asArray(json.resources);
	return {
		id: asString(person.id) || id,
		name: asString(person.name) || undefined,
		email: asString(person.email),
		tags: [
			...(subscriptions.some((s) => asString(s.status) === 'subscribed') ? (['subscriber'] as const) : []),
			...(orders.length ? (['customer'] as const) : [])
		],
		addedAtLabel: formatDay(person.createdAt),
		sourceLabel: orders.length ? studioT(plugin, 'audience_source_checkout') : studioT(plugin, 'audience_source_form'),
		orders: orders.map((order) => ({
			id: asString(order.id),
			title: asString(order.id),
			amountLabel: moneyLabel(asNumber(order.amountMinor), asString(order.currency) || 'USD'),
			statusLabel: studioT(plugin, 'audience_order_paid'),
			placedAtLabel: formatDay(order.createdAt)
		})),
		resources: resources.map((resource) => ({
			id: asString(resource.id),
			title: asString(resource.title) || asString(resource.slug),
			kind: 'folder' as const,
			keyLabel: asString(resource.slug),
			grantedAtLabel: ''
		}))
	};
}

/** Person detail loaded through the core service and its workspace cache. */
export async function loadAudiencePerson(
	plugin: FridayPlugin,
	id: string
): Promise<AudiencePersonDetail | null> {
	const ops = manageOperations(plugin);
	if (!ops) return null;
	const json = await ops.getPerson(workspacePath(plugin), id, await authToken(plugin));
	return json ? toPersonDetail(plugin, id, json) : null;
}

/** Person detail already stored in the workspace cache. Null when nothing is cached. */
export async function loadCachedAudiencePerson(
	plugin: FridayPlugin,
	id: string
): Promise<AudiencePersonDetail | null> {
	const ops = manageOperations(plugin);
	if (!ops) return null;
	const json = await ops.getPerson(workspacePath(plugin), id, null, { cachedOnly: true });
	return json ? toPersonDetail(plugin, id, json) : null;
}

export async function loadAudiencePeople(plugin: FridayPlugin): Promise<AudiencePersonRow[]>;
export async function loadAudiencePeople(
	plugin: FridayPlugin,
	options: { cachedOnly: true }
): Promise<AudiencePersonRow[] | null>;
export async function loadAudiencePeople(
	plugin: FridayPlugin,
	options: { cachedOnly?: boolean } = {}
): Promise<AudiencePersonRow[] | null> {
	if (options.cachedOnly) {
		const overview = await loadCachedAudienceOverview(plugin);
		return overview ? overview.people : null;
	}
	const overview = await loadAudienceOverview(plugin);
	return overview.people;
}

export type CreateAudiencePersonResult =
	| { ok: true; person: AudiencePersonRow }
	| { ok: false; message: string };

export async function createAudiencePerson(
	plugin: FridayPlugin,
	draft: AudiencePersonDraft
): Promise<CreateAudiencePersonResult> {
	const email = draft.email.trim().toLowerCase();
	if (!email.includes('@')) {
		return { ok: false, message: studioT(plugin, 'audience_email_invalid') };
	}
	const ops = manageOperations(plugin);
	if (!ops) return { ok: false, message: studioT(plugin, 'audience_email_invalid') };
	const res = await ops.createPerson(workspacePath(plugin), await authToken(plugin), {
		email,
		...(draft.name?.trim() ? { name: draft.name.trim() } : {})
	});
	if (!res.ok) {
		return { ok: false, message: res.message || studioT(plugin, 'audience_email_invalid') };
	}
	return {
		ok: true,
		person: {
			id: asString(res.data?.id),
			name: draft.name?.trim() || undefined,
			email,
			tags: [],
			addedAtLabel: studioT(plugin, 'audience_just_now'),
			sourceLabel: studioT(plugin, 'audience_source_manual')
		}
	};
}

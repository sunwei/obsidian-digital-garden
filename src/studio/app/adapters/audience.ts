/**
 * Fake Audience adapter for Studio UI development.
 * Replace with real CRM / subscribers / commerce / access APIs later.
 */
import type {
	AudienceOverview,
	AudiencePersonDetail,
	AudiencePersonDraft,
	AudiencePersonRow
} from '@mdfriday/ui/audience-shared';
import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';

const PEOPLE: AudiencePersonDetail[] = [
	{
		id: 'p-alex',
		name: 'Alex Chen',
		email: 'alex@example.com',
		tags: ['subscriber', 'customer', 'member'],
		addedAtLabel: '12 Mar 2026',
		sourceLabel: 'Site form',
		orders: [
			{
				id: 'ord_1042',
				title: 'Annual membership',
				amountLabel: '$89.00',
				statusLabel: 'Paid',
				placedAtLabel: '3 Mar 2026'
			},
			{
				id: 'ord_0988',
				title: 'Essay pack',
				amountLabel: '$19.00',
				statusLabel: 'Paid',
				placedAtLabel: '18 Jan 2026'
			}
		],
		resources: [
			{
				id: 'res-guide',
				title: 'Member guide.pdf',
				kind: 'pdf',
				keyLabel: 'alex-annual',
				grantedAtLabel: '3 Mar 2026'
			},
			{
				id: 'res-library',
				title: '/library',
				kind: 'folder',
				keyLabel: 'alex-annual',
				grantedAtLabel: '3 Mar 2026'
			},
			{
				id: 'res-welcome',
				title: '/welcome',
				kind: 'page',
				keyLabel: 'alex-annual',
				grantedAtLabel: '3 Mar 2026'
			}
		]
	},
	{
		id: 'p-sam',
		email: 'sam.lee@newsletter.test',
		tags: ['subscriber'],
		addedAtLabel: '2 Apr 2026',
		sourceLabel: 'Newsletter',
		orders: [],
		resources: []
	},
	{
		id: 'p-jordan',
		name: 'Jordan Blake',
		email: 'jordan@studio.test',
		tags: ['customer'],
		addedAtLabel: '28 Feb 2026',
		sourceLabel: 'Checkout',
		orders: [
			{
				id: 'ord_1101',
				title: 'Course unlock',
				amountLabel: '$49.00',
				statusLabel: 'Paid',
				placedAtLabel: '28 Feb 2026'
			}
		],
		resources: [
			{
				id: 'res-course',
				title: '/courses/intro',
				kind: 'folder',
				keyLabel: 'jordan-course',
				grantedAtLabel: '28 Feb 2026'
			}
		]
	},
	{
		id: 'p-mina',
		name: 'Mina Okada',
		email: 'mina@members.test',
		tags: ['member'],
		addedAtLabel: '9 Jan 2026',
		sourceLabel: 'Access key',
		orders: [],
		resources: [
			{
				id: 'res-vault',
				title: 'Private notes vault',
				kind: 'folder',
				keyLabel: 'mina-staff',
				grantedAtLabel: '9 Jan 2026'
			},
			{
				id: 'res-handbook',
				title: 'Staff handbook.pdf',
				kind: 'pdf',
				keyLabel: 'mina-staff',
				grantedAtLabel: '9 Jan 2026'
			}
		]
	},
	{
		id: 'p-manual',
		name: 'Pat Rivera',
		email: 'pat@manual.test',
		tags: [],
		addedAtLabel: '15 Apr 2026',
		sourceLabel: 'Manual',
		orders: [],
		resources: []
	},
	{
		id: 'p-rui',
		email: 'rui@readers.test',
		tags: ['subscriber', 'member'],
		addedAtLabel: '21 Mar 2026',
		sourceLabel: 'Import',
		orders: [],
		resources: [
			{
				id: 'res-archive',
				title: '/archive/2025',
				kind: 'page',
				keyLabel: 'rui-reader',
				grantedAtLabel: '21 Mar 2026'
			}
		]
	}
];

function localizeSourceLabel(plugin: FridayPlugin, label?: string): string | undefined {
	if (!label) return label;
	switch (label) {
		case 'Site form':
			return studioT(plugin, 'audience_source_form');
		case 'Newsletter':
			return studioT(plugin, 'audience_source_newsletter');
		case 'Checkout':
			return studioT(plugin, 'audience_source_checkout');
		case 'Access key':
			return studioT(plugin, 'audience_source_access_key');
		case 'Import':
			return studioT(plugin, 'audience_source_import');
		case 'Manual':
			return studioT(plugin, 'audience_source_manual');
		default:
			return label;
	}
}

function localizePerson(plugin: FridayPlugin, person: AudiencePersonDetail): AudiencePersonDetail {
	return {
		...structuredClone(person),
		sourceLabel: localizeSourceLabel(plugin, person.sourceLabel),
		orders: person.orders.map((order) => ({
			...order,
			statusLabel:
				order.statusLabel === 'Paid' || order.statusLabel === studioT(plugin, 'audience_order_paid')
					? studioT(plugin, 'audience_order_paid')
					: order.statusLabel
		}))
	};
}

function toRow(plugin: FridayPlugin, person: AudiencePersonDetail): AudiencePersonRow {
	const localized = localizePerson(plugin, person);
	return {
		id: localized.id,
		name: localized.name,
		email: localized.email,
		tags: [...localized.tags],
		addedAtLabel: localized.addedAtLabel,
		sourceLabel: localized.sourceLabel
	};
}

export async function loadAudienceOverview(plugin: FridayPlugin): Promise<AudienceOverview> {
	await new Promise((r) => setTimeout(r, 180));
	return {
		metrics: [
			{
				id: 'total',
				label: studioT(plugin, 'audience_metric_total'),
				value: String(PEOPLE.length),
				hint: studioT(plugin, 'audience_metric_total_hint', { count: 2 }),
				tone: 'up'
			},
			{
				id: 'subscribers',
				label: studioT(plugin, 'audience_metric_subscribers'),
				value: String(PEOPLE.filter((p) => p.tags.includes('subscriber')).length),
				hint: studioT(plugin, 'audience_metric_subscribers_hint', { count: 1 }),
				tone: 'up'
			},
			{
				id: 'customers',
				label: studioT(plugin, 'audience_metric_customers'),
				value: String(PEOPLE.filter((p) => p.tags.includes('customer')).length),
				hint: studioT(plugin, 'audience_metric_customers_hint'),
				tone: 'neutral'
			},
			{
				id: 'access',
				label: studioT(plugin, 'audience_metric_access'),
				value: String(PEOPLE.filter((p) => p.resources.length > 0).length),
				hint: studioT(plugin, 'audience_metric_access_hint', { count: 1 }),
				tone: 'up'
			}
		],
		people: PEOPLE.map((person) => toRow(plugin, person))
	};
}

export async function loadAudiencePerson(
	plugin: FridayPlugin,
	id: string
): Promise<AudiencePersonDetail | null> {
	await new Promise((r) => setTimeout(r, 120));
	const found = PEOPLE.find((p) => p.id === id);
	return found ? localizePerson(plugin, found) : null;
}

/**
 * Reserved for the real Audience list API.
 * Manage Access only references this Business Audience catalog.
 */
export async function loadAudiencePeople(plugin: FridayPlugin): Promise<AudiencePersonRow[]> {
	await new Promise((r) => setTimeout(r, 80));
	return PEOPLE.map((person) => toRow(plugin, person));
}

export type CreateAudiencePersonResult =
	| { ok: true; person: AudiencePersonRow }
	| { ok: false; message: string };

/**
 * Reserved for the real Audience create API.
 * Fake: append to the in-memory Business Audience catalog.
 */
export async function createAudiencePerson(
	plugin: FridayPlugin,
	draft: AudiencePersonDraft
): Promise<CreateAudiencePersonResult> {
	await new Promise((r) => setTimeout(r, 220));
	const email = draft.email.trim().toLowerCase();
	if (!email.includes('@')) {
		return { ok: false, message: studioT(plugin, 'audience_email_invalid') };
	}
	const existing = PEOPLE.find((p) => p.email.toLowerCase() === email);
	if (existing) {
		return { ok: true, person: toRow(plugin, existing) };
	}
	const person: AudiencePersonDetail = {
		id: `p-${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`,
		name: draft.name?.trim() || undefined,
		email,
		tags: [],
		addedAtLabel: studioT(plugin, 'audience_just_now'),
		sourceLabel: studioT(plugin, 'audience_source_manual'),
		orders: [],
		resources: []
	};
	PEOPLE.unshift(person);
	return { ok: true, person: toRow(plugin, person) };
}

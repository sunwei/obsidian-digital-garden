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

function toRow(person: AudiencePersonDetail): AudiencePersonRow {
	return {
		id: person.id,
		name: person.name,
		email: person.email,
		tags: [...person.tags],
		addedAtLabel: person.addedAtLabel,
		sourceLabel: person.sourceLabel
	};
}

export async function loadAudienceOverview(): Promise<AudienceOverview> {
	await new Promise((r) => setTimeout(r, 180));
	return {
		metrics: [
			{
				id: 'total',
				label: 'Total people',
				value: String(PEOPLE.length),
				hint: '↑ 2 this month',
				tone: 'up'
			},
			{
				id: 'subscribers',
				label: 'Subscribers',
				value: String(PEOPLE.filter((p) => p.tags.includes('subscriber')).length),
				hint: '↑ 1 on the previous 30 days',
				tone: 'up'
			},
			{
				id: 'customers',
				label: 'Customers',
				value: String(PEOPLE.filter((p) => p.tags.includes('customer')).length),
				hint: 'Same as last month',
				tone: 'neutral'
			},
			{
				id: 'access',
				label: 'Active Access',
				value: String(PEOPLE.filter((p) => p.resources.length > 0).length),
				hint: '↑ 1 new key grant',
				tone: 'up'
			}
		],
		people: PEOPLE.map(toRow)
	};
}

export async function loadAudiencePerson(id: string): Promise<AudiencePersonDetail | null> {
	await new Promise((r) => setTimeout(r, 120));
	const found = PEOPLE.find((p) => p.id === id);
	return found ? structuredClone(found) : null;
}

/**
 * Reserved for the real Audience list API.
 * Manage Access only references this Business Audience catalog.
 */
export async function loadAudiencePeople(): Promise<AudiencePersonRow[]> {
	await new Promise((r) => setTimeout(r, 80));
	return PEOPLE.map(toRow);
}

export type CreateAudiencePersonResult =
	| { ok: true; person: AudiencePersonRow }
	| { ok: false; message: string };

/**
 * Reserved for the real Audience create API.
 * Fake: append to the in-memory Business Audience catalog.
 */
export async function createAudiencePerson(
	draft: AudiencePersonDraft
): Promise<CreateAudiencePersonResult> {
	await new Promise((r) => setTimeout(r, 220));
	const email = draft.email.trim().toLowerCase();
	if (!email.includes('@')) {
		return { ok: false, message: 'Enter a valid email.' };
	}
	const existing = PEOPLE.find((p) => p.email.toLowerCase() === email);
	if (existing) {
		return { ok: true, person: toRow(existing) };
	}
	const person: AudiencePersonDetail = {
		id: `p-${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`,
		name: draft.name?.trim() || undefined,
		email,
		tags: [],
		addedAtLabel: 'Just now',
		sourceLabel: 'Manual',
		orders: [],
		resources: []
	};
	PEOPLE.unshift(person);
	return { ok: true, person: toRow(person) };
}

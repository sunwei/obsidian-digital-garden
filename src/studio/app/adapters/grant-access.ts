/**
 * Fake Grant Access / Access Key editor adapter.
 * Mirrors createAccessKey + patchAccessKey + showAccessSecretOnce.
 * Key format: Crockford base32 grouped (K7QM-2XPA-9RTD-4HNB-Y).
 */
import type {
	AccessKeyChoice,
	AccessKeyEditorDraft,
	AccessKeyEditorMode,
	AccessKeyEditorSaveResult,
	AccessPersonSuggestion,
	AccessResourceChoice,
	GrantAccessDraft,
	GrantAccessOptions,
	GrantAccessResult
} from '@mdfriday/ui/access-shared';
import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const ACCESS_PEOPLE: AccessPersonSuggestion[] = [
	{ id: 'p-alex', email: 'alex@example.com', name: 'Alex Chen' },
	{ id: 'p-jordan', email: 'jordan@studio.test', name: 'Jordan Blake' },
	{ id: 'p-sam', email: 'sam.lee@newsletter.test' },
	{ id: 'p-morgan', email: 'morgan@example.com', name: 'Morgan Lee' }
];

/** Aligned with Access overview grantsSummary + create-product scopes. */
export const ACCESS_RESOURCES: AccessResourceChoice[] = [
	{
		id: 'member-guide',
		slug: 'member-guide',
		name: 'Member guide',
		pageCount: 3,
		inProject: true
	},
	{
		id: 'library',
		slug: 'library',
		name: 'Library',
		pageCount: 12,
		inProject: true
	},
	{
		id: 'welcome',
		slug: 'welcome',
		name: 'Welcome',
		pageCount: 1,
		inProject: true
	},
	{
		id: 'vip',
		slug: 'vip',
		name: 'VIP archive',
		pageCount: 0,
		inProject: false
	},
	{
		id: 'essay-pack',
		slug: 'essay-pack',
		name: 'Essay pack',
		pageCount: 4,
		inProject: true
	},
	{
		id: 'templates',
		slug: 'templates',
		name: 'Publish templates',
		pageCount: 0,
		inProject: false
	}
];

type KeyRecord = AccessKeyChoice & {
	assignedEmail: string | null;
	assignedName: string | null;
};

const KEYS: KeyRecord[] = [
	{
		id: 'key_alex_annual',
		label: 'alex-annual',
		secretHint: '9f2a',
		resourceIds: ['member-guide', 'library', 'welcome'],
		expiresAtLabel: '17 Mar 2027',
		assignedEmail: 'alex@example.com',
		assignedName: 'Alex Chen'
	},
	{
		id: 'key_alex_shared',
		label: 'alex-shared-preview',
		secretHint: 'c41b',
		resourceIds: ['welcome'],
		expiresAtLabel: 'Never',
		assignedEmail: 'alex@example.com',
		assignedName: 'Alex Chen'
	},
	{
		id: 'key_jordan_vip',
		label: 'jordan-vip',
		secretHint: 'a8e0',
		resourceIds: ['vip', 'library', 'essay-pack'],
		expiresAtLabel: '12 Jan 2027',
		assignedEmail: 'jordan@studio.test',
		assignedName: 'Jordan Blake'
	},
	{
		id: 'key_sam_essay',
		label: 'sam-essay',
		secretHint: '11cd',
		resourceIds: ['essay-pack'],
		expiresAtLabel: '4 Jun 2027',
		assignedEmail: 'sam.lee@newsletter.test',
		assignedName: null
	},
	{
		id: 'key_unassigned_batch',
		label: 'batch-dec-18',
		secretHint: '77ea',
		resourceIds: ['templates'],
		expiresAtLabel: 'Never',
		assignedEmail: null,
		assignedName: null
	},
	{
		id: 'key_revoked_old',
		label: 'legacy-trial',
		secretHint: '0042',
		resourceIds: ['welcome'],
		expiresAtLabel: '—',
		assignedEmail: 'morgan@example.com',
		assignedName: 'Morgan Lee'
	}
];

const GRANT_TO_EMAIL: Record<string, string> = {
	'g-alex-masterclass': 'alex@example.com',
	'g-jordan-vip': 'jordan@studio.test',
	'g-sam-manual': 'sam.lee@newsletter.test',
	'g-morgan-pending': 'morgan@example.com'
};

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function checkChar(body: string): string {
	let sum = 0;
	for (let i = 0; i < body.length; i++) {
		const idx = ALPHABET.indexOf(body[i]!);
		if (idx < 0) return '';
		sum = (sum + idx * (i + 1)) % 32;
	}
	return ALPHABET[sum]!;
}

function formatAccessKeyGrouped(normalized: string): string {
	const n = normalized.toUpperCase().replace(/[-\s]/g, '');
	if (n.length !== 17) return n;
	const b = n.slice(0, 16);
	return `${b.slice(0, 4)}-${b.slice(4, 8)}-${b.slice(8, 12)}-${b.slice(12, 16)}-${n[16]}`;
}

function generateAccessKey(): { normalized: string; grouped: string } {
	const bytes = new Uint8Array(10);
	crypto.getRandomValues(bytes);
	let body = '';
	let bits = 0;
	let value = 0;
	for (let i = 0; i < bytes.length && body.length < 16; i++) {
		value = (value << 8) | bytes[i]!;
		bits += 8;
		while (bits >= 5 && body.length < 16) {
			body += ALPHABET[(value >>> (bits - 5)) & 31]!;
			bits -= 5;
		}
	}
	while (body.length < 16) body += ALPHABET[0]!;
	const normalized = body + checkChar(body);
	return { normalized, grouped: formatAccessKeyGrouped(normalized) };
}

function localizeExpiry(plugin: FridayPlugin, label: string): string {
	if (label === 'Never' || label === studioT(plugin, 'access_never')) {
		return studioT(plugin, 'access_never');
	}
	return label;
}

function toChoice(plugin: FridayPlugin, key: KeyRecord): AccessKeyChoice {
	return {
		id: key.id,
		label: key.label,
		secretHint: key.secretHint,
		resourceIds: [...key.resourceIds],
		expiresAtLabel: localizeExpiry(plugin, key.expiresAtLabel)
	};
}

function findPerson(email: string): AccessPersonSuggestion | undefined {
	return ACCESS_PEOPLE.find((p) => p.email.toLowerCase() === email.toLowerCase());
}

export async function loadGrantAccessOptions(): Promise<GrantAccessOptions> {
	await sleep(100);
	return {
		people: ACCESS_PEOPLE.map((p) => ({ ...p })),
		resources: ACCESS_RESOURCES.map((r) => ({ ...r }))
	};
}

export type GrantEditorBundle = {
	person: AccessPersonSuggestion;
	keys: AccessKeyChoice[];
	resources: AccessResourceChoice[];
};

export async function loadGrantEditor(
	plugin: FridayPlugin,
	grantId: string
): Promise<GrantEditorBundle> {
	await sleep(120);
	const email = GRANT_TO_EMAIL[grantId];
	if (!email) throw new Error(studioT(plugin, 'access_grant_not_found'));
	const person = findPerson(email) ?? { id: `email:${email}`, email };
	const keys = KEYS.filter((k) => k.assignedEmail?.toLowerCase() === email.toLowerCase()).map(
		(key) => toChoice(plugin, key)
	);
	return {
		person: { ...person },
		keys,
		resources: ACCESS_RESOURCES.map((r) => ({ ...r }))
	};
}

export type KeyEditorBundle = {
	key: AccessKeyChoice;
	personEmail: string;
	personName: string;
	people: AccessPersonSuggestion[];
	resources: AccessResourceChoice[];
};

export async function loadKeyEditor(
	plugin: FridayPlugin,
	keyId: string
): Promise<KeyEditorBundle> {
	await sleep(120);
	const key = KEYS.find((k) => k.id === keyId);
	if (!key) throw new Error(studioT(plugin, 'access_key_missing'));
	return {
		key: toChoice(plugin, key),
		personEmail: key.assignedEmail ?? '',
		personName: key.assignedName ?? '',
		people: ACCESS_PEOPLE.map((p) => ({ ...p })),
		resources: ACCESS_RESOURCES.map((r) => ({ ...r }))
	};
}

export type GrantAccessCreateResult =
	| { ok: true; result: GrantAccessResult }
	| { ok: false; message: string };

export async function createGrantedAccessKey(
	plugin: FridayPlugin,
	draft: GrantAccessDraft
): Promise<GrantAccessCreateResult> {
	await sleep(650);
	const email = draft.personEmail.trim().toLowerCase();
	if (email && !email.includes('@')) {
		return { ok: false, message: studioT(plugin, 'access_need_email') };
	}
	if (draft.resourceIds.length === 0) {
		return { ok: false, message: studioT(plugin, 'access_need_resource') };
	}
	if (draft.duration === 'expires' && !draft.expiresAt) {
		return { ok: false, message: studioT(plugin, 'access_need_expiry') };
	}

	const selected = ACCESS_RESOURCES.filter((r) => draft.resourceIds.includes(r.id));
	const issued = generateAccessKey();
	const label =
		draft.personName.trim() ||
		(email ? email.split('@')[0] : '') ||
		'access-key';

	const record: KeyRecord = {
		id: `key_${Date.now()}`,
		label,
		secretHint: issued.normalized.slice(0, 4).toLowerCase(),
		resourceIds: selected.map((r) => r.id),
		expiresAtLabel:
			draft.duration === 'lifetime'
				? studioT(plugin, 'access_never')
				: draft.expiresAt || studioT(plugin, 'access_never'),
		assignedEmail: email || null,
		assignedName: draft.personName.trim() || null
	};
	KEYS.unshift(record);

	return {
		ok: true,
		result: {
			keyId: record.id,
			label,
			secret: issued.normalized,
			secretGrouped: issued.grouped,
			personEmail: email || undefined,
			personName: draft.personName.trim() || undefined,
			resourceCount: selected.length,
			durationLabel:
				draft.duration === 'lifetime'
					? studioT(plugin, 'access_lifetime_access')
					: studioT(plugin, 'access_expires_on_date', { date: draft.expiresAt }),
			grantsSummary: selected.map((r) => r.slug)
		}
	};
}

export type SaveAccessKeyEditorResult =
	| { ok: true; result: AccessKeyEditorSaveResult }
	| { ok: false; message: string };

export async function saveAccessKeyEditor(
	plugin: FridayPlugin,
	mode: Exclude<AccessKeyEditorMode, 'create'>,
	draft: AccessKeyEditorDraft
): Promise<SaveAccessKeyEditorResult> {
	await sleep(450);
	if (!draft.keyId) {
		return { ok: false, message: studioT(plugin, 'access_need_key') };
	}
	if (draft.resourceIds.length === 0) {
		return { ok: false, message: studioT(plugin, 'access_need_resource') };
	}
	const email = draft.personEmail.trim().toLowerCase();
	if (email && !email.includes('@')) {
		return { ok: false, message: studioT(plugin, 'access_need_email') };
	}

	const key = KEYS.find((k) => k.id === draft.keyId);
	if (!key) return { ok: false, message: studioT(plugin, 'access_key_missing') };

	const selected = ACCESS_RESOURCES.filter((r) => draft.resourceIds.includes(r.id));
	key.resourceIds = selected.map((r) => r.id);

	if (mode === 'edit-key') {
		key.assignedEmail = email || null;
		key.assignedName = draft.personName.trim() || null;
	}

	return {
		ok: true,
		result: {
			keyId: key.id,
			personEmail: key.assignedEmail ?? undefined,
			personName: key.assignedName ?? undefined,
			resourceCount: selected.length,
			grantsSummary: selected.map((r) => r.slug)
		}
	};
}

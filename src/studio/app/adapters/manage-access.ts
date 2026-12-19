/**
 * Studio Manage Access adapter (project entry).
 *
 * Fake keys for UI flow. Swap bodies to real access-service later:
 *   loadStudioAccessKeys   → ensureProjectRegistered + listAccessKeys
 *   createStudioAccessKey  → createAccessKey({ label, note, grants, expiresAt })
 *   saveStudioAccessKey    → patchAccessKey({ label, note, grants, expiresAt })
 *
 * Real POST /v1/projects/:id/access-keys:
 *   { label (1..120), note?, grants: [{ scope }], expiresAt?: epoch ms }
 * Real PATCH: { label?, note?, grants?, expiresAt?, status? }
 * Secret is returned once on create (`secret`, `secretGrouped`, `shareLink`).
 *
 * Person assignment is a Business Audience link (not a first-class API field yet).
 * Fake stores assignedEmail / assignedName; reserved mapping:
 *   label ← person name or "Reader"
 *   note  ← person email
 */
import type {
	AccessKeyEditorDraft,
	AccessKeyRow,
	AccessPersonSuggestion,
	AccessResourceChoice,
	GrantAccessResult
} from '@mdfriday/ui/access-shared';
import type { ManageAccessKeyItem } from '@mdfriday/ui/manage-access';
import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';
import { loadAudiencePeople } from './audience';
import { loadStudioResources } from './resources';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type KeyRecord = ManageAccessKeyItem & {
	resourceIds: string[];
};

const catalogs = new Map<string, KeyRecord[]>();

function seedKeys(): KeyRecord[] {
	return [
		{
			id: 'key_alex_annual',
			label: 'alex-annual',
			secretHint: '9f2a',
			status: 'active',
			kind: 'reader',
			assignedName: 'Alex Chen',
			assignedEmail: 'alex@example.com',
			grantsSummary: ['member-guide', 'library', 'welcome'],
			resourceIds: ['member-guide', 'library', 'welcome'],
			expiresAtLabel: '17 Mar 2027',
			createdAtLabel: '3 Mar 2026'
		},
		{
			id: 'key_jordan_vip',
			label: 'jordan-vip',
			secretHint: 'a8e0',
			status: 'active',
			kind: 'reader',
			assignedName: 'Jordan Blake',
			assignedEmail: 'jordan@studio.test',
			grantsSummary: ['vip', 'library'],
			resourceIds: ['vip', 'library'],
			expiresAtLabel: '12 Jan 2027',
			createdAtLabel: '12 Dec 2026'
		},
		{
			id: 'key_unassigned',
			label: 'Reader',
			secretHint: '77ea',
			status: 'active',
			kind: 'reader',
			assignedName: null,
			assignedEmail: null,
			grantsSummary: ['templates'],
			resourceIds: ['templates'],
			expiresAtLabel: 'Never',
			createdAtLabel: '18 Dec 2026'
		}
	];
}

function catalogFor(projectName: string): KeyRecord[] {
	const key = projectName || '_';
	let list = catalogs.get(key);
	if (!list) {
		list = seedKeys();
		catalogs.set(key, list);
	}
	return list;
}

function localizeExpiry(plugin: FridayPlugin, label: string): string {
	if (label === 'Never' || label === studioT(plugin, 'access_never')) {
		return studioT(plugin, 'access_never');
	}
	return label;
}

function toItem(plugin: FridayPlugin, key: KeyRecord): ManageAccessKeyItem {
	return {
		id: key.id,
		label: key.label,
		secretHint: key.secretHint,
		status: key.status,
		kind: key.kind,
		assignedName: key.assignedName,
		assignedEmail: key.assignedEmail,
		grantsSummary: [...key.resourceIds],
		expiresAtLabel: localizeExpiry(plugin, key.expiresAtLabel),
		createdAtLabel: key.createdAtLabel
	};
}

function keyLabel(draft: AccessKeyEditorDraft): string {
	return (
		draft.personName.trim() ||
		draft.personEmail.trim().split('@')[0] ||
		'Reader'
	).slice(0, 120);
}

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

export async function loadStudioAccessKeys(
	plugin: FridayPlugin,
	projectName: string
): Promise<ManageAccessKeyItem[]> {
	await sleep(140);
	return catalogFor(projectName).map((key) => toItem(plugin, key));
}

export async function loadStudioAccessEditorOptions(
	plugin: FridayPlugin,
	projectName: string
): Promise<{
	resources: AccessResourceChoice[];
	people: AccessPersonSuggestion[];
}> {
	const [resources, people] = await Promise.all([
		loadStudioResources(plugin, projectName),
		loadAudiencePeople(plugin)
	]);
	return {
		resources: resources.map((r) => ({
			id: r.slug,
			slug: r.slug,
			name: r.name,
			pageCount: r.pageCount,
			inProject: r.inProject !== false
		})),
		people: people.map((p) => ({
			id: p.id,
			email: p.email,
			name: p.name
		}))
	};
}

export type CreateStudioAccessKeyResult =
	| { ok: true; result: GrantAccessResult }
	| { ok: false; message: string };

export async function createStudioAccessKey(
	plugin: FridayPlugin,
	projectName: string,
	draft: AccessKeyEditorDraft
): Promise<CreateStudioAccessKeyResult> {
	await sleep(520);
	if (draft.resourceIds.length === 0) {
		return { ok: false, message: studioT(plugin, 'access_need_resource') };
	}
	if (draft.duration === 'expires' && !draft.expiresAt) {
		return { ok: false, message: studioT(plugin, 'access_need_expiry') };
	}
	const email = draft.personEmail.trim().toLowerCase();
	if (email && !email.includes('@')) {
		return { ok: false, message: studioT(plugin, 'access_need_email') };
	}

	const issued = generateAccessKey();
	const record: KeyRecord = {
		id: `key_${Date.now()}`,
		label: keyLabel(draft),
		secretHint: issued.normalized.slice(0, 4).toLowerCase(),
		status: 'active',
		kind: 'reader',
		assignedEmail: email || null,
		assignedName: draft.personName.trim() || null,
		resourceIds: [...draft.resourceIds],
		grantsSummary: [...draft.resourceIds],
		expiresAtLabel:
			draft.duration === 'lifetime'
				? studioT(plugin, 'access_never')
				: draft.expiresAt || studioT(plugin, 'access_never'),
		createdAtLabel: studioT(plugin, 'audience_just_now')
	};
	catalogFor(projectName).unshift(record);

	return {
		ok: true,
		result: {
			keyId: record.id,
			label: record.label,
			secret: issued.normalized,
			secretGrouped: issued.grouped,
			personEmail: email || undefined,
			personName: draft.personName.trim() || undefined,
			resourceCount: record.resourceIds.length,
			durationLabel:
				draft.duration === 'lifetime'
					? studioT(plugin, 'access_lifetime_access')
					: studioT(plugin, 'access_expires_on_date', { date: draft.expiresAt }),
			grantsSummary: [...record.resourceIds]
		}
	};
}

export type SaveStudioAccessKeyResult =
	| { ok: true; key: AccessKeyRow }
	| { ok: false; message: string };

export async function saveStudioAccessKey(
	plugin: FridayPlugin,
	projectName: string,
	draft: AccessKeyEditorDraft
): Promise<SaveStudioAccessKeyResult> {
	await sleep(360);
	if (!draft.keyId) return { ok: false, message: studioT(plugin, 'access_need_key') };
	if (draft.resourceIds.length === 0) {
		return { ok: false, message: studioT(plugin, 'access_need_resource') };
	}
	const email = draft.personEmail.trim().toLowerCase();
	if (email && !email.includes('@')) {
		return { ok: false, message: studioT(plugin, 'access_need_email') };
	}
	const list = catalogFor(projectName);
	const index = list.findIndex((k) => k.id === draft.keyId);
	if (index < 0) return { ok: false, message: studioT(plugin, 'access_key_missing') };
	const next: KeyRecord = {
		...list[index]!,
		resourceIds: [...draft.resourceIds],
		grantsSummary: [...draft.resourceIds],
		assignedEmail: email || null,
		assignedName: draft.personName.trim() || null,
		label: email || draft.personName.trim() ? keyLabel(draft) : list[index]!.label
	};
	list[index] = next;
	return { ok: true, key: toItem(plugin, next) };
}

export function countStudioAccessKeys(projectName: string): number {
	return catalogFor(projectName).length;
}

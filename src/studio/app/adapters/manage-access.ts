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
import { type AccessKeyRow as RemoteAccessKeyRow } from '../../../access/access-service';
import { authToken, manageOperations, workspacePath } from './manage-data';
import { loadAudiencePeople } from './audience';
import { loadStudioProjectResourceChoices } from './resources';
import { formatDay } from './studio-api';

function accessError(plugin: FridayPlugin, code: string | undefined, message: string | undefined, fallback: string): string {
	if (code === 'need_key') return studioT(plugin, 'access_need_key');
	if (code === 'need_resource') return studioT(plugin, 'access_need_resource');
	if (code === 'need_expiry') return studioT(plugin, 'access_need_expiry');
	if (code === 'need_email') return studioT(plugin, 'access_need_email');
	if (code === 'project_unavailable') return studioT(plugin, 'manage_access_load_failed');
	if (code === 'missing' && !message) return studioT(plugin, 'access_key_missing');
	return message || studioT(plugin, fallback);
}

function fromRaw(row: Record<string, unknown>): RemoteAccessKeyRow {
	const grantsRaw = Array.isArray(row.grants) ? row.grants : [];
	const grants = grantsRaw
		.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
		.map((grant) => ({ scope: String(grant.scope ?? '').trim() }))
		.filter((grant) => grant.scope);
	const summaryRaw = Array.isArray(row.grantsSummary) ? row.grantsSummary.map((item) => String(item)).filter(Boolean) : [];
	const label = String(row.label ?? 'Key');
	return {
		id: String(row.id ?? '').trim(),
		label,
		kind: String(row.kind ?? 'reader'),
		status: String(row.status ?? 'active'),
		secretHint: typeof row.secretHint === 'string' ? row.secretHint : null,
		note: typeof row.note === 'string' ? row.note : null,
		grants,
		grantsSummary: summaryRaw.length ? summaryRaw : grants.map((grant) => grant.scope),
		expiresAt: typeof row.expiresAt === 'number' ? row.expiresAt : null
	};
}

function toItem(plugin: FridayPlugin, key: RemoteAccessKeyRow): ManageAccessKeyItem {
	const email = key.note && key.note.includes('@') ? key.note : key.label.includes('@') ? key.label : null;
	return {
		id: key.id,
		label: key.label,
		secretHint: key.secretHint,
		status: key.status === 'paused' || key.status === 'revoked' ? key.status : 'active',
		kind: key.kind,
		assignedEmail: email,
		assignedName: email ? key.label : null,
		grantsSummary: key.grantsSummary?.length ? key.grantsSummary : key.grants.map((g) => g.scope),
		expiresAtLabel: key.expiresAt ? formatDay(key.expiresAt) : studioT(plugin, 'access_never'),
		createdAtLabel: ''
	};
}

function keyItems(plugin: FridayPlugin, rows: Record<string, unknown>[]): ManageAccessKeyItem[] {
	return rows
		.map(fromRaw)
		.filter((key) => key.id)
		.map((key) => toItem(plugin, key));
}

export async function loadStudioAccessKeys(
	plugin: FridayPlugin,
	projectName: string
): Promise<ManageAccessKeyItem[]> {
	const ops = manageOperations(plugin);
	if (!ops) return [];
	const rows = await ops.listAccessKeys(workspacePath(plugin), projectName, await authToken(plugin));
	return keyItems(plugin, rows ?? []);
}

/** Access keys stored in the workspace cache, without a remote request. Null when nothing is cached. */
export async function loadCachedStudioAccessKeys(
	plugin: FridayPlugin,
	projectName: string
): Promise<ManageAccessKeyItem[] | null> {
	const ops = manageOperations(plugin);
	if (!ops) return null;
	const rows = await ops.listAccessKeys(workspacePath(plugin), projectName, null, true);
	return rows ? keyItems(plugin, rows) : null;
}

export async function loadStudioAccessEditorOptions(
	plugin: FridayPlugin,
	projectName: string
): Promise<{
	resources: AccessResourceChoice[];
	people: AccessPersonSuggestion[];
}> {
	const [resources, people] = await Promise.all([
		loadStudioProjectResourceChoices(plugin, projectName),
		loadAudiencePeople(plugin)
	]);
	return {
		resources: resources.map((r) => ({
			id: r.slug,
			slug: r.slug,
			name: r.name,
			pageCount: r.pageCount,
			inProject: r.inProject !== false,
			projectTitle: r.projectTitle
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
	const ops = manageOperations(plugin);
	if (!ops) return { ok: false, message: studioT(plugin, 'manage_access_load_failed') };
	const email = draft.personEmail.trim().toLowerCase();
	const created = await ops.createAccessKey(workspacePath(plugin), projectName, await authToken(plugin), {
		resourceIds: draft.resourceIds,
		duration: draft.duration,
		...(draft.expiresAt ? { expiresAt: draft.expiresAt } : {}),
		personEmail: draft.personEmail,
		personName: draft.personName
	});
	if (!created.ok || !created.data) {
		return { ok: false, message: accessError(plugin, created.code, created.message, 'manage_access_load_failed') };
	}
	const body = created.data;
	const key = fromRaw(
		(body.key && typeof body.key === 'object' ? body.key : body.accessKey && typeof body.accessKey === 'object' ? body.accessKey : body) as Record<string, unknown>
	);
	const secret = typeof body.secret === 'string' ? body.secret : '';
	return {
		ok: true,
		result: {
			keyId: key.id,
			label: key.label || draft.personName.trim() || email || 'Reader',
			secret,
			secretGrouped: typeof body.secretGrouped === 'string' ? body.secretGrouped : secret,
			personEmail: email || undefined,
			personName: draft.personName.trim() || undefined,
			resourceCount: draft.resourceIds.length,
			durationLabel:
				draft.duration === 'lifetime'
					? studioT(plugin, 'access_lifetime_access')
					: studioT(plugin, 'access_expires_on_date', { date: draft.expiresAt }),
			grantsSummary: [...draft.resourceIds]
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
	const ops = manageOperations(plugin);
	if (!ops) return { ok: false, message: studioT(plugin, 'manage_access_load_failed') };
	const updated = await ops.updateAccessKey(workspacePath(plugin), projectName, await authToken(plugin), {
		...(draft.keyId ? { keyId: draft.keyId } : {}),
		resourceIds: draft.resourceIds,
		duration: draft.duration,
		personEmail: draft.personEmail,
		personName: draft.personName
	});
	if (!updated.ok || !updated.data || !String(updated.data.id ?? '').trim()) {
		return { ok: false, message: accessError(plugin, updated.code, updated.message, 'access_key_missing') };
	}
	return { ok: true, key: toItem(plugin, fromRaw(updated.data)) };
}

export async function countStudioAccessKeys(projectName: string, plugin?: FridayPlugin): Promise<number> {
	if (!plugin) return 0;
	return (await loadStudioAccessKeys(plugin, projectName)).length;
}

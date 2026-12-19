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
import {
	createAccessKey,
	listAccessKeys,
	patchAccessKey
} from '../../../access/access-service';
import { loadAudiencePeople } from './audience';
import { loadStudioResources } from './resources';
import { formatDay, resolveStudioProjectId } from './studio-api';

function toItem(plugin: FridayPlugin, key: Awaited<ReturnType<typeof listAccessKeys>>[number]): ManageAccessKeyItem {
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

export async function loadStudioAccessKeys(
	plugin: FridayPlugin,
	projectName: string
): Promise<ManageAccessKeyItem[]> {
	const projectId = await resolveStudioProjectId(plugin, projectName);
	if (!projectId) return [];
	const keys = await listAccessKeys(plugin, projectId);
	return keys.map((key) => toItem(plugin, key));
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
	const projectId = await resolveStudioProjectId(plugin, projectName);
	if (!projectId) return { ok: false, message: studioT(plugin, 'manage_access_load_failed') };
	try {
		const issued = await createAccessKey(plugin, projectId, {
			label: draft.personName.trim() || email || 'Reader',
			note: email || null,
			grants: draft.resourceIds.map((scope) => ({ scope }))
		});
		return {
			ok: true,
			result: {
				keyId: issued.key.id,
				label: issued.key.label,
				secret: issued.secret || '',
				secretGrouped: issued.secretGrouped || issued.secret || '',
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
	} catch (error) {
		return { ok: false, message: error instanceof Error ? error.message : studioT(plugin, 'manage_access_load_failed') };
	}
}

export type SaveStudioAccessKeyResult =
	| { ok: true; key: AccessKeyRow }
	| { ok: false; message: string };

export async function saveStudioAccessKey(
	plugin: FridayPlugin,
	projectName: string,
	draft: AccessKeyEditorDraft
): Promise<SaveStudioAccessKeyResult> {
	if (!draft.keyId) return { ok: false, message: studioT(plugin, 'access_need_key') };
	if (draft.resourceIds.length === 0) {
		return { ok: false, message: studioT(plugin, 'access_need_resource') };
	}
	const projectId = await resolveStudioProjectId(plugin, projectName);
	if (!projectId) return { ok: false, message: studioT(plugin, 'manage_access_load_failed') };
	const email = draft.personEmail.trim().toLowerCase();
	try {
		const updated = await patchAccessKey(plugin, projectId, draft.keyId, {
			label: draft.personName.trim() || email || undefined,
			note: email || null,
			grants: draft.resourceIds.map((scope) => ({ scope }))
		});
		if (!updated) return { ok: false, message: studioT(plugin, 'access_key_missing') };
		return { ok: true, key: toItem(plugin, updated) };
	} catch (error) {
		return { ok: false, message: error instanceof Error ? error.message : studioT(plugin, 'access_key_missing') };
	}
}

export async function countStudioAccessKeys(projectName: string, plugin?: FridayPlugin): Promise<number> {
	if (!plugin) return 0;
	return (await loadStudioAccessKeys(plugin, projectName)).length;
}

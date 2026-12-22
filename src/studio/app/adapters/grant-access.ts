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
import type { ManageAccessKeyItem } from '@mdfriday/ui/manage-access';
import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';
import { loadAudiencePeople } from './audience';
import { authToken, manageOperations, workspacePath } from './manage-data';
import {
	createStudioAccessKey,
	loadStudioAccessKeys,
	saveStudioAccessKey
} from './manage-access';

async function firstProjectName(plugin: FridayPlugin): Promise<string | null> {
	const ops = manageOperations(plugin);
	const name = ops ? await ops.firstWorkspaceProject(workspacePath(plugin)) : null;
	return name ?? plugin.currentProjectName ?? null;
}

/** Resources of every workspace project, read through the core workspace cache. */
async function allResources(plugin: FridayPlugin, cachedOnly = false): Promise<AccessResourceChoice[] | null> {
	const ops = manageOperations(plugin);
	if (!ops) return [];
	const resources = await ops.listWorkspaceResources(
		workspacePath(plugin),
		cachedOnly ? null : await authToken(plugin),
		{ cachedOnly }
	);
	if (!resources) return null;
	return resources.map((resource) => ({
		id: resource.slug,
		slug: resource.slug,
		name: resource.name,
		pageCount: resource.pageCount,
		inProject: true,
		projectTitle: resource.projectTitle
	}));
}

function peopleSuggestions(
	people: Awaited<ReturnType<typeof loadAudiencePeople>>
): AccessPersonSuggestion[] {
	return people.map((p) => ({ id: p.id, email: p.email, name: p.name }));
}

export async function loadGrantAccessOptions(
	plugin?: FridayPlugin,
	options: { cachedOnly?: boolean } = {}
): Promise<GrantAccessOptions | null> {
	if (!plugin) return { people: [], resources: [] };
	const cachedOnly = options.cachedOnly === true;
	const [people, resources] = await Promise.all([
		cachedOnly ? loadAudiencePeople(plugin, { cachedOnly: true }) : loadAudiencePeople(plugin),
		allResources(plugin, cachedOnly)
	]);
	if (cachedOnly && (people === null || resources === null)) return null;
	return {
		people: peopleSuggestions(people ?? []),
		resources: resources ?? []
	};
}

/** Keys of the project that owns `keyId`, and that project's name. */
async function keysForAccessKey(
	plugin: FridayPlugin,
	keyId: string
): Promise<{ projectName: string | null; keys: ManageAccessKeyItem[] }> {
	const ops = manageOperations(plugin);
	const owner = ops ? await ops.findAccessKeyProject(workspacePath(plugin), keyId, await authToken(plugin)) : null;
	const projectName = owner?.projectName ?? (await firstProjectName(plugin));
	const keys = projectName ? await loadStudioAccessKeys(plugin, projectName) : [];
	return { projectName, keys };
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
	const [{ keys }, people, resources] = await Promise.all([
		keysForAccessKey(plugin, grantId),
		loadAudiencePeople(plugin),
		allResources(plugin)
	]);
	const key = keys.find((k) => k.id === grantId);
	const email = key?.assignedEmail || key?.label || '';
	const person = (people ?? []).find((p) => p.email === email) ?? { id: `email:${email}`, email };
	return {
		person: { id: person.id, email: person.email, name: 'name' in person ? person.name : undefined },
		keys: keys
			.filter((k) => (k.assignedEmail || k.label) === email)
			.map((k) => ({
				id: k.id,
				label: k.label,
				secretHint: k.secretHint,
				resourceIds: k.grantsSummary,
				expiresAtLabel: k.expiresAtLabel || studioT(plugin, 'access_never')
			})),
		resources: resources ?? []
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
	const [{ keys }, people, resources] = await Promise.all([
		keysForAccessKey(plugin, keyId),
		loadAudiencePeople(plugin),
		allResources(plugin)
	]);
	const key = keys.find((k) => k.id === keyId);
	if (!key) throw new Error(studioT(plugin, 'access_key_missing'));
	return {
		key: {
			id: key.id,
			label: key.label,
			secretHint: key.secretHint,
			resourceIds: key.grantsSummary,
			expiresAtLabel: key.expiresAtLabel || studioT(plugin, 'access_never')
		},
		personEmail: key.assignedEmail ?? '',
		personName: key.assignedName ?? '',
		people: peopleSuggestions(people ?? []),
		resources: resources ?? []
	};
}

export type GrantAccessCreateResult =
	| { ok: true; result: GrantAccessResult }
	| { ok: false; message: string };

export async function createGrantedAccessKey(
	plugin: FridayPlugin,
	draft: GrantAccessDraft
): Promise<GrantAccessCreateResult> {
	const projectName = await firstProjectName(plugin);
	if (!projectName) return { ok: false, message: studioT(plugin, 'project_unavailable') };
	return createStudioAccessKey(plugin, projectName, {
		resourceIds: draft.resourceIds,
		personEmail: draft.personEmail,
		personName: draft.personName,
		duration: draft.duration,
		expiresAt: draft.expiresAt
	} as AccessKeyEditorDraft);
}

export type SaveAccessKeyEditorResult =
	| { ok: true; result: AccessKeyEditorSaveResult }
	| { ok: false; message: string };

export async function saveAccessKeyEditor(
	plugin: FridayPlugin,
	_mode: Exclude<AccessKeyEditorMode, 'create'>,
	draft: AccessKeyEditorDraft
): Promise<SaveAccessKeyEditorResult> {
	const ops = manageOperations(plugin);
	const owner =
		ops && draft.keyId
			? await ops.findAccessKeyProject(workspacePath(plugin), draft.keyId, await authToken(plugin))
			: null;
	const projectName = owner?.projectName ?? (await firstProjectName(plugin));
	if (!projectName) return { ok: false, message: studioT(plugin, 'project_unavailable') };
	const saved = await saveStudioAccessKey(plugin, projectName, draft);
	if (saved.ok === false) return saved;
	return {
		ok: true,
		result: {
			keyId: saved.key.id,
			personEmail: draft.personEmail || undefined,
			personName: draft.personName || undefined,
			resourceCount: draft.resourceIds.length,
			grantsSummary: [...draft.resourceIds]
		}
	};
}

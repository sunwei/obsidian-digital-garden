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
import { loadAudiencePeople } from './audience';
import { loadStudioResources } from './resources';
import { listStudioRemoteProjects } from './studio-api';
import {
	createStudioAccessKey,
	loadStudioAccessKeys,
	saveStudioAccessKey
} from './manage-access';

async function firstProjectName(plugin: FridayPlugin): Promise<string | null> {
	const projects = await listStudioRemoteProjects(plugin);
	return projects[0]?.name ?? plugin.currentProjectName ?? null;
}

async function allResources(plugin: FridayPlugin): Promise<AccessResourceChoice[]> {
	const projects = await listStudioRemoteProjects(plugin);
	const out: AccessResourceChoice[] = [];
	const seen = new Set<string>();
	for (const project of projects) {
		const resources = await loadStudioResources(plugin, project.name);
		for (const resource of resources) {
			if (seen.has(resource.slug)) continue;
			seen.add(resource.slug);
			out.push({
				id: resource.slug,
				slug: resource.slug,
				name: resource.name,
				pageCount: resource.pageCount,
				inProject: true
			});
		}
	}
	return out;
}

export async function loadGrantAccessOptions(plugin?: FridayPlugin): Promise<GrantAccessOptions> {
	if (!plugin) return { people: [], resources: [] };
	const [people, resources] = await Promise.all([loadAudiencePeople(plugin), allResources(plugin)]);
	return {
		people: people.map((p) => ({ id: p.id, email: p.email, name: p.name })),
		resources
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
	const projectName = await firstProjectName(plugin);
	const keys = projectName ? await loadStudioAccessKeys(plugin, projectName) : [];
	const key = keys.find((k) => k.id === grantId);
	const people = await loadAudiencePeople(plugin);
	const email = key?.assignedEmail || key?.label || '';
	const person = people.find((p) => p.email === email) ?? { id: `email:${email}`, email };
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
		resources: await allResources(plugin)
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
	const projectName = await firstProjectName(plugin);
	const keys = projectName ? await loadStudioAccessKeys(plugin, projectName) : [];
	const key = keys.find((k) => k.id === keyId);
	if (!key) throw new Error(studioT(plugin, 'access_key_missing'));
	const people = await loadAudiencePeople(plugin);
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
		people: people.map((p) => ({ id: p.id, email: p.email, name: p.name })),
		resources: await allResources(plugin)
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
	const projectName = await firstProjectName(plugin);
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

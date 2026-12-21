import type {
	ManageFormDraft,
	ManageFormItem,
	ManageFormPlacement,
	ManageFormScope
} from '@mdfriday/ui/manage-forms';
import { Notice } from 'obsidian';
import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';
import { authToken, manageOperations, workspacePath } from './manage-data';
import { asString } from './studio-api';

function asRecord(value: unknown): Record<string, unknown> {
	return value && typeof value === 'object' && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

function placementOf(value: unknown): ManageFormPlacement {
	return value === 'sidebar' ? 'sidebar' : 'below';
}

function scopeOf(value: unknown): ManageFormScope {
	return value === 'pages' ? 'pages' : 'all';
}

function toItem(row: Record<string, unknown>, count: number): ManageFormItem {
	const placement = asRecord(row.placement);
	return {
		id: asString(row.id),
		title: asString(row.title),
		description: asString(row.description),
		contactCount: asString(row.status) === 'published' ? count : 0,
		placement: placementOf(placement.placement ?? row.placement),
		scope: scopeOf(placement.scope),
		pages: Array.isArray(placement.pages) ? placement.pages.map((p) => String(p)) : []
	};
}

function subscriptionCount(rows: Record<string, unknown>[]): number {
	return rows.filter((row) => asString(row.status) === 'subscribed').length;
}

function formItems(data: { forms: Record<string, unknown>[]; subscriptions: Record<string, unknown>[] }): ManageFormItem[] {
	const count = subscriptionCount(data.subscriptions);
	return data.forms.map((row) => toItem(row, count));
}

export async function loadStudioForms(
	plugin: FridayPlugin,
	projectName: string
): Promise<ManageFormItem[]> {
	plugin.currentProjectName = projectName;
	const ops = manageOperations(plugin);
	if (!ops) return [];
	const data = await ops.listForms(workspacePath(plugin), projectName, await authToken(plugin));
	return data ? formItems(data) : [];
}

/** Forms stored in the workspace cache, without a remote request. Null when nothing is cached. */
export async function loadCachedStudioForms(
	plugin: FridayPlugin,
	projectName: string
): Promise<ManageFormItem[] | null> {
	const ops = manageOperations(plugin);
	if (!ops) return null;
	const data = await ops.listForms(workspacePath(plugin), projectName, null, true);
	return data ? formItems(data) : null;
}

export async function saveStudioForm(
	plugin: FridayPlugin,
	projectName: string,
	draft: ManageFormDraft
): Promise<boolean> {
	const ops = manageOperations(plugin);
	if (!ops) {
		new Notice(studioT(plugin, 'project_unavailable'));
		return false;
	}
	const result = await ops.saveForm(
		workspacePath(plugin),
		projectName,
		await authToken(plugin),
		{
			...(draft.id ? { id: draft.id } : {}),
			title: draft.title,
			description: draft.description,
			placement: draft.placement,
			scope: draft.scope,
			pages: draft.pages
		},
		{ guest: plugin.settings.mdfKeyKind !== 'user' }
	);
	if (result.ok) return true;
	if (result.code === 'title_required') new Notice(studioT(plugin, 'manage_forms_title_required'));
	else if (result.code === 'project_unavailable') new Notice(studioT(plugin, 'project_unavailable'));
	else new Notice(result.message || studioT(plugin, 'manage_forms_save_failed'));
	return false;
}

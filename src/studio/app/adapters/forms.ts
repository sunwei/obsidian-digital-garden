import type {
	ManageFormDraft,
	ManageFormItem,
	ManageFormPlacement,
	ManageFormScope
} from '@mdfriday/ui/manage-forms';
import { Notice } from 'obsidian';
import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';
import { resolveApiBaseUrl } from '../../../cloudflare-env';
import { mergeSubscribeUi, subscribeEndpoint } from '../../../subscribe/subscribe-core';
import {
	asArray,
	asString,
	resolveStudioProjectId,
	studioApi,
	studioError
} from './studio-api';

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

async function subscriptionCount(plugin: FridayPlugin, projectId: string): Promise<number> {
	const res = await studioApi(
		plugin,
		'GET',
		`/v1/projects/${encodeURIComponent(projectId)}/subscriptions`
	);
	return asArray(res.json?.subscriptions).filter((row) => asString(row.status) === 'subscribed').length;
}

async function stampSubscribeParams(
	plugin: FridayPlugin,
	projectName: string,
	projectId: string,
	form: ManageFormItem | null
): Promise<void> {
	const mgr = plugin.projectServiceManager;
	if (!mgr) return;
	const config = await mgr.getConfig(projectName);
	const params = { ...asRecord(config.params) };
	const subscribe = mergeSubscribeUi(
		params.subscribe,
		{
			enabled: Boolean(form),
			title: form?.title ?? '',
			description: form?.description ?? ''
		},
		{ guest: plugin.settings.mdfKeyKind !== 'user' }
	);
	if (subscribe) {
		const next = {
			...subscribe,
			project: projectId,
			endpoint: subscribe.endpoint || subscribeEndpoint(resolveApiBaseUrl(plugin.settings))
		};
		if (form?.id) next.form = form.id;
		else delete next.form;
		params.subscribe = next;
	}
	await mgr.saveConfig(projectName, 'params', params);
}

export async function loadStudioForms(
	plugin: FridayPlugin,
	projectName: string
): Promise<ManageFormItem[]> {
	plugin.currentProjectName = projectName;
	const projectId = await resolveStudioProjectId(plugin, projectName);
	if (!projectId) return [];
	const [formsRes, count] = await Promise.all([
		studioApi(plugin, 'GET', `/v1/projects/${encodeURIComponent(projectId)}/forms`),
		subscriptionCount(plugin, projectId)
	]);
	return asArray(formsRes.json?.forms).map((row) => toItem(row, count));
}

export async function saveStudioForm(
	plugin: FridayPlugin,
	projectName: string,
	draft: ManageFormDraft
): Promise<boolean> {
	if (!draft.title.trim()) {
		new Notice(studioT(plugin, 'manage_forms_title_required'));
		return false;
	}
	const projectId = await resolveStudioProjectId(plugin, projectName);
	if (!projectId) {
		new Notice(studioT(plugin, 'project_unavailable'));
		return false;
	}
	const placement = {
		placement: draft.placement,
		scope: draft.scope,
		pages: draft.scope === 'pages' ? draft.pages : []
	};
	const res = draft.id
		? await studioApi(
				plugin,
				'PATCH',
				`/v1/projects/${encodeURIComponent(projectId)}/forms/${encodeURIComponent(draft.id)}`,
				{
					title: draft.title.trim(),
					description: draft.description.trim(),
					status: 'published',
					placement
				}
			)
		: await studioApi(plugin, 'POST', `/v1/projects/${encodeURIComponent(projectId)}/forms`, {
				title: draft.title.trim(),
				description: draft.description.trim(),
				placement
			});
	if (res.status !== 200 && res.status !== 201) {
		new Notice(studioError(res.json, studioT(plugin, 'manage_forms_save_failed')));
		return false;
	}
	const forms = await loadStudioForms(plugin, projectName);
	await stampSubscribeParams(plugin, projectName, projectId, forms[0] ?? null);
	return true;
}

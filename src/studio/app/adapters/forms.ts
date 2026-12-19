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
import {
	mergeSubscribeUi,
	readSubscribeParams,
	subscribeDefaults,
	subscribeEndpoint
} from '../../../subscribe/subscribe-core';
import { getAudienceStatus } from '../../../subscribe/subscribe-service';

type StoredForm = {
	id: string;
	title: string;
	description: string;
	placement: ManageFormPlacement;
	scope: ManageFormScope;
	pages: string[];
	enabled: boolean;
};

function asRecord(value: unknown): Record<string, unknown> {
	return value && typeof value === 'object' && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

function asString(value: unknown): string {
	return typeof value === 'string' ? value.trim() : '';
}

function asPages(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	return value.map((item) => asString(item)).filter(Boolean);
}

function placementOf(value: unknown): ManageFormPlacement {
	return value === 'sidebar' ? 'sidebar' : 'below';
}

function scopeOf(value: unknown): ManageFormScope {
	return value === 'pages' ? 'pages' : 'all';
}

function newFormId(): string {
	return `frm_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
}

function readStoredForms(raw: unknown): StoredForm[] {
	if (!Array.isArray(raw)) return [];
	return raw
		.map((item) => {
			const rec = asRecord(item);
			const id = asString(rec.id);
			if (!id) return null;
			return {
				id,
				title: asString(rec.title),
				description: asString(rec.description),
				placement: placementOf(rec.placement),
				scope: scopeOf(rec.scope),
				pages: asPages(rec.pages),
				enabled: rec.enabled !== false
			};
		})
		.filter((row): row is StoredForm => !!row);
}

function formFromSubscribe(params: Record<string, unknown>): StoredForm | null {
	const subscribe = readSubscribeParams(params.subscribe);
	if (!subscribe) return null;
	const defaults = subscribeDefaults(undefined);
	return {
		id: subscribe.project || newFormId(),
		title: subscribe.title || defaults.title,
		description: subscribe.description || defaults.description,
		placement: 'below',
		scope: 'all',
		pages: [],
		enabled: subscribe.enabled
	};
}

function isGuest(plugin: FridayPlugin): boolean {
	return plugin.settings.mdfKeyKind !== 'user';
}

async function contactCount(plugin: FridayPlugin, projectName: string): Promise<number> {
	const status = await getAudienceStatus(plugin, projectName);
	return status?.subscriberCount ?? 0;
}

function toItem(form: StoredForm, count: number): ManageFormItem {
	return {
		id: form.id,
		title: form.title,
		description: form.description,
		contactCount: form.enabled ? count : 0,
		placement: form.placement,
		scope: form.scope,
		pages: form.pages
	};
}

async function readForms(
	plugin: FridayPlugin,
	projectName: string
): Promise<{ forms: StoredForm[]; params: Record<string, unknown> }> {
	const mgr = plugin.projectServiceManager;
	const config = mgr ? await mgr.getConfig(projectName) : {};
	const params = { ...asRecord(config.params) };
	let forms = readStoredForms(params.forms);
	if (forms.length === 0) {
		const migrated = formFromSubscribe(params);
		if (migrated) forms = [migrated];
	}
	return { forms, params };
}

async function writeForms(
	plugin: FridayPlugin,
	projectName: string,
	forms: StoredForm[],
	params: Record<string, unknown>
): Promise<boolean> {
	const mgr = plugin.projectServiceManager;
	if (!mgr) return false;
	const primary = forms.find((form) => form.enabled) ?? forms[0] ?? null;
	const subscribe = mergeSubscribeUi(
		params.subscribe,
		{
			enabled: Boolean(primary?.enabled),
			title: primary?.title ?? '',
			description: primary?.description ?? ''
		},
		{ guest: isGuest(plugin) }
	);
	const nextSubscribe = subscribe
		? {
				...subscribe,
				endpoint: subscribe.endpoint || subscribeEndpoint(resolveApiBaseUrl(plugin.settings))
			}
		: params.subscribe;
	params.forms = forms;
	if (nextSubscribe) params.subscribe = nextSubscribe;
	return mgr.saveConfig(projectName, 'params', params);
}

export async function loadStudioForms(
	plugin: FridayPlugin,
	projectName: string
): Promise<ManageFormItem[]> {
	plugin.currentProjectName = projectName;
	const { forms, params } = await readForms(plugin, projectName);
	if (!Array.isArray(params.forms) && forms.length > 0) {
		await writeForms(plugin, projectName, forms, params);
	}
	const count = await contactCount(plugin, projectName);
	return forms.map((form) => toItem(form, count));
}

export async function saveStudioForm(
	plugin: FridayPlugin,
	projectName: string,
	draft: ManageFormDraft
): Promise<boolean> {
	const mgr = plugin.projectServiceManager;
	if (!mgr) {
		new Notice(studioT(plugin, 'project_unavailable'));
		return false;
	}
	if (!draft.title.trim()) {
		new Notice(studioT(plugin, 'manage_forms_title_required'));
		return false;
	}
	try {
		const { forms, params } = await readForms(plugin, projectName);
		const next: StoredForm = {
			id: draft.id || newFormId(),
			title: draft.title.trim(),
			description: draft.description.trim(),
			placement: draft.placement,
			scope: draft.scope,
			pages: draft.scope === 'pages' ? draft.pages : [],
			enabled: true
		};
		const index = forms.findIndex((form) => form.id === next.id);
		if (index >= 0) forms[index] = { ...forms[index], ...next };
		else forms.push(next);
		const ok = await writeForms(plugin, projectName, forms, params);
		if (!ok) {
			new Notice(studioT(plugin, 'manage_forms_save_failed'));
			return false;
		}
		console.log('[studio]', draft.id ? 'form-save' : 'form-create', projectName, next.id);
		return true;
	} catch (error) {
		console.log('[studio]', 'form-save-failed', error);
		new Notice(error instanceof Error ? error.message : studioT(plugin, 'manage_forms_save_failed'));
		return false;
	}
}

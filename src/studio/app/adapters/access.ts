import { Notice } from 'obsidian';
import type { AccessOverview } from '@mdfriday/ui/access-shared';
import type { WorkspaceAccessKey } from '@mdfriday/core';
import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';
import { formatDay } from './studio-api';
import { authToken, manageOperations, workspacePath } from './manage-data';

type AccessKeyView = {
	id: string;
	label: string;
	kind: string;
	status: string;
	source: string;
	secretHint: string | null;
	note: string | null;
	grants: string[];
	grantsSummary: string[];
	expiresAt: number | null;
	projectName: string;
};

function str(value: unknown): string {
	return typeof value === 'string' ? value : '';
}

function toKey(row: WorkspaceAccessKey): AccessKeyView {
	const grants = Array.isArray(row.grants)
		? row.grants
				.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
				.map((grant) => str(grant.scope).trim())
				.filter(Boolean)
		: [];
	const summary = Array.isArray(row.grantsSummary) ? row.grantsSummary.map((item) => String(item)).filter(Boolean) : [];
	return {
		id: str(row.id).trim(),
		label: str(row.label) || 'Key',
		kind: str(row.kind) || 'reader',
		status: str(row.status) || 'active',
		source: str(row.source),
		secretHint: typeof row.secretHint === 'string' ? row.secretHint : null,
		note: typeof row.note === 'string' ? row.note : null,
		grants,
		grantsSummary: summary.length ? summary : grants,
		expiresAt: typeof row.expiresAt === 'number' ? row.expiresAt : null,
		projectName: row.projectName
	};
}

function toOverview(plugin: FridayPlugin, rows: WorkspaceAccessKey[]): AccessOverview {
	const keys = rows.filter((row) => str(row.id).trim()).map(toKey);
	const active = keys.filter((k) => k.status === 'active');
	const people = new Set(active.map((k) => (k.note && k.note.includes('@') ? k.note : k.label)).filter(Boolean));
	return {
		metrics: [
			{
				id: 'people',
				label: studioT(plugin, 'access_metric_people'),
				value: String(people.size),
				hint: studioT(plugin, 'access_metric_people_hint')
			},
			{
				id: 'grants',
				label: studioT(plugin, 'access_metric_grants'),
				value: String(active.reduce((sum, k) => sum + (k.grantsSummary.length || k.grants.length), 0)),
				hint: studioT(plugin, 'access_metric_grants_hint')
			},
			{
				id: 'keys',
				label: studioT(plugin, 'access_metric_keys'),
				value: String(active.length),
				hint: studioT(plugin, 'access_metric_keys_hint')
			},
			{
				id: 'expiring',
				label: studioT(plugin, 'access_metric_expiring'),
				value: String(keys.filter((k) => k.expiresAt && k.expiresAt < Date.now() + 14 * 86400_000).length),
				hint: studioT(plugin, 'access_metric_expiring_hint'),
				tone: 'down'
			}
		],
		grants: active.map((key) => {
			const email = key.note && key.note.includes('@') ? key.note : key.label.includes('@') ? key.label : key.label;
			return {
				id: key.id,
				personName: key.label,
				personEmail: email,
				resourcesTitle: key.grantsSummary[0] || key.grants[0] || '',
				resourcesDetail: key.grantsSummary.join(' + '),
				keyCount: 1,
				sourceLabel: studioT(plugin, key.source === 'purchase' ? 'access_source_purchase' : 'access_source_manual_grant'),
				grantedAtLabel: '',
				status: 'active' as const
			};
		}),
		keys: keys.map((key) => ({
			id: key.id,
			label: key.label,
			secretHint: key.secretHint,
			status: key.status === 'paused' || key.status === 'revoked' ? key.status : 'active',
			kind: key.kind,
			assignedEmail: key.note && key.note.includes('@') ? key.note : null,
			assignedName: key.label,
			grantsSummary: key.grantsSummary,
			expiresAtLabel: key.expiresAt ? formatDay(key.expiresAt) : studioT(plugin, 'access_never'),
			expiresAt: key.expiresAt,
			createdAtLabel: ''
		}))
	};
}

/** Access overview across the workspace, loaded through the core service and its workspace cache. */
export async function loadAccessOverview(plugin: FridayPlugin): Promise<AccessOverview> {
	const ops = manageOperations(plugin);
	const keys = ops ? await ops.loadWorkspaceAccessKeys(workspacePath(plugin), await authToken(plugin)) : [];
	return toOverview(plugin, keys ?? []);
}

/** Access overview already stored in the workspace cache. Null when nothing is cached. */
export async function loadCachedAccessOverview(plugin: FridayPlugin): Promise<AccessOverview | null> {
	const ops = manageOperations(plugin);
	if (!ops) return null;
	const keys = await ops.loadWorkspaceAccessKeys(workspacePath(plugin), null, { cachedOnly: true });
	return keys ? toOverview(plugin, keys) : null;
}

type ActionOutcome = { ok: true } | { ok: false; message: string };

function failed(plugin: FridayPlugin, message?: string): ActionOutcome {
	return { ok: false, message: message || studioT(plugin, 'access_action_failed') };
}

async function operations(plugin: FridayPlugin) {
	const ops = manageOperations(plugin);
	if (!ops) return null;
	return { ops, workspace: workspacePath(plugin), token: await authToken(plugin) };
}

/** Copy the secret of an access key to the clipboard through the core service. */
export async function copyAccessKey(plugin: FridayPlugin, keyId: string): Promise<ActionOutcome> {
	const context = await operations(plugin);
	if (!context) return failed(plugin);
	const result = await context.ops.getWorkspaceAccessKeySecret(context.workspace, keyId, context.token);
	if (!result.ok || !result.data) return failed(plugin, result.message);
	try {
		await navigator.clipboard.writeText(result.data.secret);
	} catch {
		return failed(plugin, studioT(plugin, 'access_copy_failed'));
	}
	new Notice(studioT(plugin, 'access_copied'), 2500);
	return { ok: true };
}

/** Suspend or resume an access key through the core service. */
export async function setAccessKeySuspended(
	plugin: FridayPlugin,
	keyId: string,
	suspended: boolean,
): Promise<ActionOutcome> {
	const context = await operations(plugin);
	if (!context) return failed(plugin);
	const result = await context.ops.setWorkspaceAccessKeyStatus(
		context.workspace,
		keyId,
		context.token,
		suspended ? 'paused' : 'active',
	);
	if (!result.ok) return failed(plugin, result.message);
	new Notice(studioT(plugin, suspended ? 'access_suspended_notice' : 'access_resumed_notice'), 2500);
	return { ok: true };
}

/** Set a new expiration date (YYYY-MM-DD) for an access key through the core service. */
export async function extendAccessKey(
	plugin: FridayPlugin,
	keyId: string,
	expiresOn: string,
): Promise<ActionOutcome> {
	const context = await operations(plugin);
	if (!context) return failed(plugin);
	const result = await context.ops.extendWorkspaceAccessKey(context.workspace, keyId, context.token, expiresOn);
	if (!result.ok) return failed(plugin, result.message);
	new Notice(studioT(plugin, 'access_extended_notice'), 2500);
	return { ok: true };
}

/** Replace an access key with a new key through the core service and return the new secret. */
export async function reissueAccessKey(
	plugin: FridayPlugin,
	keyId: string,
): Promise<{ ok: true; secret: string; secretGrouped: string } | { ok: false; message: string }> {
	const context = await operations(plugin);
	if (!context) return failed(plugin) as { ok: false; message: string };
	const result = await context.ops.reissueWorkspaceAccessKey(context.workspace, keyId, context.token);
	if (!result.ok || !result.data) return failed(plugin, result.message) as { ok: false; message: string };
	return { ok: true, secret: result.data.secret, secretGrouped: result.data.secretGrouped };
}

/** Revoke an access key through the core service. */
export async function revokeAccessKey(plugin: FridayPlugin, keyId: string): Promise<ActionOutcome> {
	const context = await operations(plugin);
	if (!context) return failed(plugin);
	const result = await context.ops.revokeWorkspaceAccessKey(context.workspace, keyId, context.token);
	if (!result.ok) return failed(plugin, result.message);
	new Notice(studioT(plugin, 'access_revoked_notice'), 2500);
	return { ok: true };
}

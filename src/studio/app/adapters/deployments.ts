import { Notice } from 'obsidian';
import type FridayPlugin from '../../../main';
import { remoteProjectContext } from '../../../services/remote-project-context';
import { canUseCustomDomains } from '../../../settings/domains/domain-view';
import { studioT } from '../i18n';
import { loadStudioProjectContext } from './project-run';

export type StudioDeployment = {
	id: string;
	seq: number;
	publishedAt: number | null;
	current: boolean;
};

export type StudioDeploymentHistory = {
	projectId: string | null;
	liveReleaseId: string | null;
	liveUrl: string;
	items: StudioDeployment[];
	error: string;
	/** False when the release list could not confirm whether the site is live. */
	known: boolean;
};

async function authToken(plugin: FridayPlugin): Promise<string | null> {
	const auth = await plugin.projectServiceManager?.resolveAuthToken();
	return auth?.token ?? null;
}

export function canRollbackStudioDeployments(plugin: FridayPlugin): boolean {
	const kind = (plugin.settings.mdfKeyKind || '').toLowerCase();
	const plan = (plugin.settings.mdfKeyPlan || '').toLowerCase();
	if (!plugin.settings.mdfKey || kind === 'guest' || plan === 'guest') return false;
	return plan === 'personal' || plan === 'pro';
}

export async function loadStudioDeployments(
	plugin: FridayPlugin,
	projectName: string
): Promise<StudioDeploymentHistory> {
	const empty: StudioDeploymentHistory = {
		projectId: null,
		liveReleaseId: null,
		liveUrl: '',
		items: [],
		error: '',
		known: true
	};
	const foundry = plugin.foundryPublishService;
	if (!foundry || !projectName) return empty;
	try {
		const identity = await remoteProjectContext.resolve(plugin, {
			projectName,
			rematch: true,
			verify: false
		});
		if (!identity?.projectId) return empty;
		const token = await authToken(plugin);
		if (!token) return { ...empty, projectId: identity.projectId, known: false, error: 'No MDF Key' };
		const listed = await foundry.listReleases(token, identity.projectId);
		if (!listed.success) {
			return {
				...empty,
				projectId: identity.projectId,
				known: false,
				error: listed.error || studioT(plugin, 'history_load_failed')
			};
		}
		const liveReleaseId = listed.liveReleaseId ?? null;
		const items = (listed.releases || [])
			.filter((release) => release.state === 'published' || release.state === 'superseded')
			.map((release) => ({
				id: release.id,
				seq: release.seq,
				publishedAt: release.publishedAt ?? null,
				current: Boolean(liveReleaseId) && release.id === liveReleaseId
			}))
			.sort((a, b) => b.seq - a.seq);
		const context = liveReleaseId ? await loadStudioProjectContext(plugin, projectName) : null;
		return {
			projectId: identity.projectId,
			liveReleaseId,
			liveUrl: liveReleaseId ? context?.liveUrl || '' : '',
			items,
			error: '',
			known: true
		};
	} catch (error) {
		console.log('[studio]', 'deployment-history-failed', error);
		return { ...empty, known: false, error: studioT(plugin, 'history_load_failed') };
	}
}

export async function rollbackStudioDeployment(
	plugin: FridayPlugin,
	projectId: string,
	releaseId: string
): Promise<{ ok: boolean; error?: string }> {
	if (!canRollbackStudioDeployments(plugin)) {
		return { ok: false, error: plugin.i18n.t('ui.account_history_personal_only') };
	}
	const foundry = plugin.foundryPublishService;
	const token = await authToken(plugin);
	if (!foundry || !token) return { ok: false, error: studioT(plugin, 'history_rollback_failed') };
	const result = await foundry.rollbackRelease(token, projectId, releaseId);
	if (!result.success) {
		return {
			ok: false,
			error:
				result.code === 'plan_required'
					? result.error || plugin.i18n.t('ui.account_history_personal_only')
					: result.error || studioT(plugin, 'history_rollback_failed')
		};
	}
	return { ok: true };
}

/** Same unpublish behavior as the old sidebar: take the live site offline and clear local publish state. */
export async function unpublishStudioDeployment(
	plugin: FridayPlugin,
	projectName: string,
	projectId: string
): Promise<{ ok: boolean; error?: string }> {
	const foundry = plugin.foundryPublishService;
	const token = await authToken(plugin);
	if (!foundry || !token) return { ok: false, error: studioT(plugin, 'history_unpublish_failed') };
	const result = await foundry.unpublishProject(token, projectId);
	if (!result.success) {
		return { ok: false, error: result.error || studioT(plugin, 'history_unpublish_failed') };
	}

	try {
		const customDomains = plugin.foundryCustomDomainService;
		if (customDomains && canUseCustomDomains(plugin)) {
			plugin.syncCloudflareSession();
			const bound = await customDomains.forProject(projectId);
			const entries = bound.success && bound.data ? bound.data.domains : [];
			for (const entry of entries) {
				const detached = await customDomains.detach(entry.id);
				if (!detached.success) {
					console.warn('[studio] unpublish detach failed:', entry.hostname, detached.error);
				}
			}
			if (entries.length) {
				await foundry.markBindingShare({
					workspacePath: plugin.absWorkspacePath,
					projectName,
					publicBaseUrl: plugin.settings.cloudflarePublicBaseUrl
				});
			}
		}
	} catch (error) {
		console.warn('[studio] unpublish domain cleanup failed:', error);
	}

	remoteProjectContext.invalidate(projectName);
	const manager = plugin.projectServiceManager;
	if (manager) {
		const config = await manager.getConfig(projectName);
		const params =
			config.params && typeof config.params === 'object' && !Array.isArray(config.params)
				? { ...(config.params as Record<string, unknown>) }
				: {};
		params.lastPublishUrl = '';
		await manager.saveConfig(projectName, 'params', params);
		await manager.clearCloudflarePublishManifest(projectName);
	}
	new Notice(plugin.i18n.t('ui.revoke_share_done'), 4000);
	return { ok: true };
}

export function formatDeploymentTime(plugin: FridayPlugin, ms: number | null): string {
	if (ms == null || !Number.isFinite(ms)) return '—';
	const date = new Date(ms);
	const language = plugin.i18n?.getCurrentLanguage?.() || undefined;
	const zh = (language || '').toLowerCase().startsWith('zh');
	const day = date.toLocaleDateString(zh ? 'zh-CN' : language || 'en-US', {
		month: zh ? 'numeric' : 'short',
		day: 'numeric',
		year: 'numeric'
	});
	const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
	return `${day} · ${time}`;
}

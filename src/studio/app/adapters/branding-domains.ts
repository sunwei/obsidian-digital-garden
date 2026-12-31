/**
 * Manage → Branding custom domain selection.
 * Local domainSelection is the publish intent: empty = share, otherwise custom host.
 */
import type { ManageBrandingDomains, ManageDomainItem, ObsidianDomainSelection } from '@mdfriday/core';
import { authToken, manageOperations, workspacePath } from './manage-data';
import { Notice } from 'obsidian';
import type FridayPlugin from '../../../main';
import {
	canUseCustomDomains,
	isApexHost,
	notifyDomainsChanged,
} from '../../../settings/domains/domain-view';
import { confirmMoveDomain } from '../../../settings/domains/move-domain-modal';
import { studioT } from '../i18n';
import { saveShareSelection } from '../../../services/domain-fallback';
import { shareHostingPlan } from '../../../services/publish-base-url';
import { resolvePublicBaseUrl } from '../../../cloudflare-env';

export type StudioBrandingDomain = {
	id: string;
	hostname: string;
	usable: boolean;
	apex: boolean;
	selected: boolean;
	primary: boolean;
	status: string;
	meta: string;
	/** Bound to another project, so selecting it moves it on publish. */
	boundElsewhere: boolean;
	boundProjectId: string;
	boundProjectTitle: string;
	boundProjectUrl: string | null;
	moveAllowed: boolean;
	isPrimaryOnBoundProject: boolean;
};

export type StudioBrandingDomains = {
	allowed: boolean;
	lockedHint: string;
	loading: boolean;
	error: string;
	shareSelected: boolean;
	pendingPublish: boolean;
	needsRepublish: boolean;
	domains: StudioBrandingDomain[];
	/** Set when the plan lost custom domains while this site still had one selected. */
	fallback?: { message: string; shareUrl: string };
};

async function loadDomainFallback(
	plugin: FridayPlugin,
	projectName: string,
	cachedOnly: boolean,
): Promise<StudioBrandingDomains['fallback']> {
	const ops = manageOperations(plugin);
	if (!ops || plugin.settings.mdfKeyKind !== 'user') return undefined;
	try {
		const token = await authToken(plugin);
		const data = cachedOnly
			? await ops.readCachedBrandingDomains(workspacePath(plugin), projectName, token)
			: await ops.getBrandingDomains(workspacePath(plugin), projectName, token);
		if (!data || data.selection.isShare) return undefined;
		const hosts = data.domains
			.filter((domain) => data.selection.domainIds.includes(domain.id))
			.map((domain) => domain.hostname);
		if (hosts.length === 0) return undefined;
		const binding = await plugin.foundryPublishService?.getCloudflareBinding({
			workspacePath: plugin.absWorkspacePath,
			projectName,
		});
		return {
			message: studioT(plugin, 'domain_fallback_message', { host: hosts.join(', ') }),
			shareUrl: binding?.siteId
				? shareHostingPlan(resolvePublicBaseUrl(plugin.settings), binding.siteId).publicUrl
				: '',
		};
	} catch (error) {
		console.warn('[studio] Could not load the unavailable custom domain', error);
		return undefined;
	}
}

/** Switch a site whose plan lost custom domains to the default share link. */
export async function selectStudioShareFallback(plugin: FridayPlugin, projectName: string): Promise<boolean> {
	const token = await authToken(plugin);
	if (token && (await saveShareSelection(plugin, projectName, token))) return true;
	new Notice(studioT(plugin, 'branding_domain_save_failed'));
	return false;
}

function statusLabel(plugin: FridayPlugin, domain: ManageDomainItem): string {
	if (domain.certStatus === 'failed') return studioT(plugin, 'domains_status_failed');
	if (domain.usable) return studioT(plugin, 'domains_status_active');
	if (domain.status === 'paused') return studioT(plugin, 'domains_status_paused');
	if (domain.certStatus === 'provisioning' || domain.certStatus === 'pending') {
		return studioT(plugin, 'domains_status_provisioning');
	}
	if (domain.status === 'pending') return studioT(plugin, 'domains_status_pending');
	return domain.status;
}

function metaLabel(
	plugin: FridayPlugin,
	domain: ManageDomainItem,
	selection: ManageBrandingDomains['selection'] | null,
	remoteProjectId: string | null,
): string {
	if (!domain.boundProject) return studioT(plugin, 'branding_domain_unbound');
	if (domain.projectId === remoteProjectId) return studioT(plugin, 'branding_domain_this_site');
	if (selection?.allowMoveFrom.includes(domain.id)) {
		return studioT(plugin, 'branding_domain_moves', { title: domain.boundProject.title });
	}
	return studioT(plugin, 'branding_domain_used_by', { title: domain.boundProject.title });
}

export async function remoteProjectId(plugin: FridayPlugin, projectName: string): Promise<string | null> {
	const foundry = plugin.foundryPublishService;
	if (!foundry || !plugin.absWorkspacePath) return null;
	try {
		const binding = await foundry.getCloudflareBinding({
			workspacePath: plugin.absWorkspacePath,
			projectName,
		});
		return binding.success && binding.cloudflareProjectId ? binding.cloudflareProjectId : null;
	} catch {
		return null;
	}
}

export async function loadStudioBrandingDomains(
	plugin: FridayPlugin,
	projectName: string,
	options: { cachedOnly?: boolean } = {},
): Promise<StudioBrandingDomains> {
	const allowed = canUseCustomDomains(plugin);
	if (!allowed) {
		const fallback = await loadDomainFallback(plugin, projectName, options.cachedOnly === true);
		return {
			allowed: false,
			lockedHint: studioT(plugin, 'branding_domain_locked'),
			loading: false,
			error: '',
			shareSelected: !fallback,
			pendingPublish: false,
			needsRepublish: false,
			domains: [],
			...(fallback ? { fallback } : {}),
		};
	}

	const service = plugin.foundryCustomDomainService;
	if (!service) {
		return {
			allowed: true,
			lockedHint: '',
			loading: false,
			error: studioT(plugin, 'branding_domain_unavailable'),
			shareSelected: true,
			pendingPublish: false,
			needsRepublish: false,
			domains: [],
		};
	}

	plugin.syncCloudflareSession();
	const ops = manageOperations(plugin);
	if (!ops) {
		return {
			allowed: true,
			lockedHint: '',
			loading: false,
			error: studioT(plugin, 'branding_domain_unavailable'),
			shareSelected: true,
			pendingPublish: false,
			needsRepublish: false,
			domains: [],
		};
	}
	const token = await authToken(plugin);
	const data = options.cachedOnly
		? await ops.readCachedBrandingDomains(workspacePath(plugin), projectName, token)
		: await ops.getBrandingDomains(workspacePath(plugin), projectName, token);
	if (!data) return { ...emptyDomains(), loading: true };
	if (!token) {
		return {
			...emptyDomains(),
			error: studioT(plugin, 'branding_domain_need_login'),
		};
	}
	return presentDomains(plugin, data);
}

function emptyDomains(): StudioBrandingDomains {
	return {
		allowed: true,
		lockedHint: '',
		loading: false,
		error: '',
		shareSelected: true,
		pendingPublish: false,
		needsRepublish: false,
		domains: [],
	};
}

function presentDomains(plugin: FridayPlugin, data: ManageBrandingDomains): StudioBrandingDomains {
	const selection = data.selection;
	const projectId = data.remoteProjectId;
	const domains = data.domains
		.filter((domain) => domain.status !== 'removed')
		.map((domain) => ({
			id: domain.id,
			hostname: domain.hostname,
			usable: domain.usable,
			apex: isApexHost(domain.hostname),
			selected: selection.domainIds.includes(domain.id),
			primary: selection.primaryDomainId === domain.id,
			status: statusLabel(plugin, domain),
			meta: metaLabel(plugin, domain, selection, projectId),
			boundElsewhere: Boolean(domain.projectId && domain.projectId !== projectId),
			boundProjectId: domain.boundProject?.id ?? domain.projectId ?? '',
			boundProjectTitle: domain.boundProject?.title ?? '',
			boundProjectUrl: domain.boundProject?.publicUrl ?? null,
			moveAllowed: selection.allowMoveFrom.includes(domain.id),
			isPrimaryOnBoundProject: domain.isPrimary,
		}));

	return {
		allowed: true,
		lockedHint: '',
		loading: false,
		error: '',
		shareSelected: selection.isShare,
		pendingPublish: data.pendingPublish,
		needsRepublish: false,
		domains,
	};
}

/** Domain list stored in the workspace cache, without a remote request. */
export async function loadCachedStudioBrandingDomains(
	plugin: FridayPlugin,
	projectName: string
): Promise<StudioBrandingDomains> {
	return loadStudioBrandingDomains(plugin, projectName, { cachedOnly: true });
}

async function currentSelection(
	plugin: FridayPlugin,
	projectName: string,
): Promise<{ projectId: string | null; selection: ObsidianDomainSelection | null }> {
	const service = plugin.foundryCustomDomainService;
	const projectId = await remoteProjectId(plugin, projectName);
	if (!service) return { projectId, selection: null };
	plugin.syncCloudflareSession();
	const sel = await service.getSelection(projectName, projectId);
	return { projectId, selection: sel.success && sel.data ? sel.data : null };
}

/** Save the domain selection from the branding editor with one backend request. */
export async function saveStudioBrandingDomains(
	plugin: FridayPlugin,
	projectName: string,
	draft: { domainIds: string[]; primaryDomainId: string | null; allowMoveFrom: string[] }
): Promise<boolean> {
	const ops = manageOperations(plugin);
	if (!ops) {
		new Notice(studioT(plugin, 'branding_domain_save_failed'));
		return false;
	}
	const saved = await ops.saveBrandingDomainSelection(
		workspacePath(plugin),
		projectName,
		await authToken(plugin),
		draft
	);
	if (!saved.ok) {
		new Notice(saved.message || studioT(plugin, 'branding_domain_save_failed'));
		return false;
	}
	notifyDomainsChanged(plugin, { listChanged: false });
	return true;
}

export async function setStudioBrandingShare(
	plugin: FridayPlugin,
	projectName: string,
): Promise<boolean> {
	const service = plugin.foundryCustomDomainService;
	if (!service) return false;
	const ops = manageOperations(plugin);
	const previous = ops ? await ops.localDomainSelection(workspacePath(plugin), projectName) : null;
	const { projectId, selection } = await currentSelection(plugin, projectName);
	const ids = [...(selection?.domainIds ?? [])];
	for (const id of ids) {
		const res = await service.toggleDomain(projectName, id, false, projectId, {
			currentWorkspaceId: plugin.getWorkspaceId(),
		});
		if (!res.success) {
			new Notice(res.error || studioT(plugin, 'branding_domain_save_failed'));
			return false;
		}
	}
	if (!(await syncSelection(plugin, projectName, previous))) return false;
	notifyDomainsChanged(plugin);
	return true;
}

async function syncSelection(
	plugin: FridayPlugin,
	projectName: string,
	previous: Record<string, unknown> | null,
): Promise<boolean> {
	const ops = manageOperations(plugin);
	if (!ops) return false;
	const saved = await ops.syncDomainSelection(
		workspacePath(plugin),
		projectName,
		await authToken(plugin),
		previous
	);
	if (!saved.ok) {
		new Notice(saved.message || studioT(plugin, 'branding_domain_save_failed'));
		return false;
	}
	return true;
}

export async function toggleStudioBrandingDomain(
	plugin: FridayPlugin,
	projectName: string,
	domainId: string,
	hostname: string,
	on: boolean,
): Promise<boolean> {
	const service = plugin.foundryCustomDomainService;
	if (!service) return false;
	const projectId = await remoteProjectId(plugin, projectName);
	const ops = manageOperations(plugin);
	const previous = ops ? await ops.localDomainSelection(workspacePath(plugin), projectName) : null;
	plugin.syncCloudflareSession();
	const res = await service.toggleDomain(projectName, domainId, on, projectId, {
		currentWorkspaceId: plugin.getWorkspaceId(),
		confirmMove: (impact) => confirmMoveDomain(plugin, hostname, impact),
	});
	if (!res.success || !res.data) {
		new Notice(res.error || studioT(plugin, 'branding_domain_save_failed'));
		return false;
	}
	if (!(await syncSelection(plugin, projectName, previous))) return false;
	notifyDomainsChanged(plugin);
	return true;
}

export async function setStudioBrandingPrimary(
	plugin: FridayPlugin,
	projectName: string,
	domainId: string,
): Promise<boolean> {
	const service = plugin.foundryCustomDomainService;
	if (!service) return false;
	const ops = manageOperations(plugin);
	const previous = ops ? await ops.localDomainSelection(workspacePath(plugin), projectName) : null;
	plugin.syncCloudflareSession();
	const res = await service.setPrimary(projectName, domainId);
	if (!res.success || !res.data) {
		new Notice(res.error || studioT(plugin, 'branding_domain_save_failed'));
		return false;
	}
	if (!(await syncSelection(plugin, projectName, previous))) return false;
	notifyDomainsChanged(plugin);
	return true;
}

export async function attachAddedStudioDomain(
	plugin: FridayPlugin,
	projectName: string,
	hostname: string,
): Promise<void> {
	const service = plugin.foundryCustomDomainService;
	if (!service) return;
	plugin.syncCloudflareSession();
	await manageOperations(plugin)?.invalidateDomains(workspacePath(plugin));
	const list = await service.list();
	const host = hostname.trim().toLowerCase();
	const domain = (list.data ?? []).find((row) => row.hostname === host);
	if (!domain) return;
	if (!domain.usable) {
		new Notice(studioT(plugin, 'branding_domain_pending_ready', { host: domain.hostname }));
		return;
	}
	const ok = await toggleStudioBrandingDomain(plugin, projectName, domain.id, domain.hostname, true);
	if (ok) {
		new Notice(studioT(plugin, 'branding_domain_selected', { host: domain.hostname }));
	}
}

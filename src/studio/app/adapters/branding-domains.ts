/**
 * Manage → Branding custom domain selection.
 * Local domainSelection is the publish intent: empty = share, otherwise custom host.
 */
import type { ObsidianCustomDomain, ObsidianDomainSelection } from '@mdfriday/core';
import { Notice } from 'obsidian';
import type FridayPlugin from '../../../main';
import {
	canUseCustomDomains,
	isApexHost,
	notifyDomainsChanged,
	selectionDiffersFromServer,
} from '../../../settings/domains/domain-view';
import { confirmMoveDomain } from '../../../settings/domains/move-domain-modal';
import { studioT } from '../i18n';

export type StudioBrandingDomain = {
	id: string;
	hostname: string;
	usable: boolean;
	apex: boolean;
	selected: boolean;
	primary: boolean;
	status: string;
	meta: string;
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
};

function statusLabel(plugin: FridayPlugin, domain: ObsidianCustomDomain): string {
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
	domain: ObsidianCustomDomain,
	selection: ObsidianDomainSelection | null,
	remoteProjectId: string | null,
): string {
	if (!domain.boundProject) return studioT(plugin, 'branding_domain_unbound');
	if (domain.projectId === remoteProjectId) return studioT(plugin, 'branding_domain_this_site');
	if (selection?.allowMoveFrom.includes(domain.id)) {
		return studioT(plugin, 'branding_domain_moves', { title: domain.boundProject.title });
	}
	return studioT(plugin, 'branding_domain_used_by', { title: domain.boundProject.title });
}

async function remoteProjectId(plugin: FridayPlugin, projectName: string): Promise<string | null> {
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
): Promise<StudioBrandingDomains> {
	const allowed = canUseCustomDomains(plugin);
	if (!allowed) {
		return {
			allowed: false,
			lockedHint: studioT(plugin, 'branding_domain_locked'),
			loading: false,
			error: '',
			shareSelected: true,
			pendingPublish: false,
			needsRepublish: false,
			domains: [],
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
	const projectId = await remoteProjectId(plugin, projectName);
	const [list, sel, bound] = await Promise.all([
		service.list(),
		service.getSelection(projectName, projectId),
		projectId ? service.forProject(projectId) : Promise.resolve(null),
	]);

	if (!list.success || !list.data) {
		return {
			allowed: true,
			lockedHint: '',
			loading: false,
			error:
				list.code === 'unauthenticated'
					? studioT(plugin, 'branding_domain_need_login')
					: list.error || studioT(plugin, 'branding_domain_load_failed'),
			shareSelected: true,
			pendingPublish: false,
			needsRepublish: false,
			domains: [],
		};
	}

	const selection = sel.success && sel.data ? sel.data : null;
	const boundDomains = bound?.success && bound.data ? bound.data : null;
	const domains = list.data
		.filter((domain) => domain.status !== 'removed')
		.map((domain) => ({
			id: domain.id,
			hostname: domain.hostname,
			usable: domain.usable,
			apex: isApexHost(domain.hostname),
			selected: !!selection?.domainIds.includes(domain.id),
			primary: selection?.primaryDomainId === domain.id,
			status: statusLabel(plugin, domain),
			meta: metaLabel(plugin, domain, selection, projectId),
		}));

	return {
		allowed: true,
		lockedHint: '',
		loading: false,
		error: '',
		shareSelected: !selection || selection.isShare,
		pendingPublish: selection ? selectionDiffersFromServer(selection, boundDomains) : false,
		needsRepublish: false,
		domains,
	};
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

export async function setStudioBrandingShare(
	plugin: FridayPlugin,
	projectName: string,
): Promise<boolean> {
	const service = plugin.foundryCustomDomainService;
	if (!service) return false;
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
	notifyDomainsChanged(plugin);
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
	plugin.syncCloudflareSession();
	const res = await service.toggleDomain(projectName, domainId, on, projectId, {
		currentWorkspaceId: plugin.getWorkspaceId(),
		confirmMove: (impact) => confirmMoveDomain(plugin, hostname, impact),
	});
	if (!res.success || !res.data) {
		new Notice(res.error || studioT(plugin, 'branding_domain_save_failed'));
		return false;
	}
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
	plugin.syncCloudflareSession();
	const res = await service.setPrimary(projectName, domainId);
	if (!res.success || !res.data) {
		new Notice(res.error || studioT(plugin, 'branding_domain_save_failed'));
		return false;
	}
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

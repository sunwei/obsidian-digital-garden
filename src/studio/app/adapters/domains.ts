import { Notice } from 'obsidian';
import type { DomainRow } from '@mdfriday/ui/domain-table';
import type { ObsidianCustomDomain } from '@mdfriday/core';
import type FridayPlugin from '../../../main';
import {
	domainImpact,
	domainImpactMessage,
	selectionWithoutDomain,
	type DomainImpact
} from '../../../services/domain-removal';
import { confirmModal } from '../../../settings/domains/confirm-modal';
import { notifyDomainsChanged } from '../../../settings/domains/domain-view';
import { studioT } from '../i18n';
import { remoteProjectId } from './branding-domains';
import { authToken, manageOperations, workspacePath } from './manage-data';
import { studioApi } from './studio-api';

function formatStatus(plugin: FridayPlugin, domain: ObsidianCustomDomain): string {
	if (domain.certStatus === 'failed') return studioT(plugin, 'domains_status_failed');
	if (domain.status === 'active' && domain.certStatus === 'active') {
		return studioT(plugin, 'domains_status_active');
	}
	if (domain.status === 'pending') return studioT(plugin, 'domains_status_pending');
	if (domain.status === 'paused') return studioT(plugin, 'domains_status_paused');
	if (domain.status === 'unbound') return studioT(plugin, 'domains_status_unbound');
	if (domain.certStatus === 'provisioning' || domain.certStatus === 'pending') {
		return studioT(plugin, 'domains_status_provisioning');
	}
	return domain.status;
}

export function mapDomainToRow(plugin: FridayPlugin, domain: ObsidianCustomDomain): DomainRow {
	return {
		id: domain.id,
		name: domain.hostname,
		type: domain.boundProject?.title ?? studioT(plugin, 'domains_type_custom'),
		status: formatStatus(plugin, domain),
		href: `#/domains/${domain.id}`,
		bound: Boolean(domain.boundProject ?? domain.projectId)
	};
}

export async function listStudioDomains(plugin: FridayPlugin): Promise<DomainRow[]> {
	try {
		const service = plugin.foundryCustomDomainService;
		if (!service) {
			return [];
		}
		const result = await service.list();
		if (!result.success) {
			return [];
		}
		const domains = result.data ?? [];
		return domains.map((domain) => mapDomainToRow(plugin, domain));
	} catch {
		return [];
	}
}

/**
 * Take the domain out of the stored selection of local projects, or the next publish would bind it
 * again. After an unbind, only the site that lost the domain changes.
 */
async function dropFromSelections(
	plugin: FridayPlugin,
	domainId: string,
	onlyProjectId: string | null
): Promise<void> {
	const manager = plugin.projectServiceManager;
	if (!manager) return;
	for (const project of await manager.listProjects()) {
		const name = project.name;
		if (!name) continue;
		const next = selectionWithoutDomain((await manager.getConfig(name)).domainSelection, domainId);
		if (!next) continue;
		if (onlyProjectId && (await remoteProjectId(plugin, name)) !== onlyProjectId) continue;
		const saved = await manageOperations(plugin)
			?.saveDomainSelection(workspacePath(plugin), name, await authToken(plugin), { ...next })
			.catch((): null => null);
		if (!saved?.ok) await manager.saveConfig(name, 'domainSelection', next);
	}
}

function confirmDomainAction(
	plugin: FridayPlugin,
	action: 'unbind' | 'delete',
	impact: DomainImpact
): Promise<boolean> {
	const t = (key: string, params?: Record<string, string>) => studioT(plugin, key, params);
	const host = impact.hostname;
	return confirmModal(plugin.app, {
		title: t(`domains_${action}_title`, { host }),
		message: domainImpactMessage(action, impact, t),
		confirmText: t(`domains_${action}_confirm`),
		cancelText: t('cancel'),
		warning: action === 'delete',
		...(action === 'delete' && impact.site
			? { requireText: host, requireTextLabel: t('domains_delete_type', { host }) }
			: {})
	});
}

/** Confirms, then unbinds or deletes the domain. True when the domain list should be reloaded. */
export async function changeStudioDomain(
	plugin: FridayPlugin,
	action: 'unbind' | 'delete',
	domainId: string
): Promise<boolean> {
	const service = plugin.foundryCustomDomainService;
	const listed = await studioApi(plugin, 'GET', '/v1/domains').catch((): null => null);
	if (!service || !listed || listed.status !== 200) {
		new Notice(studioT(plugin, 'domains_impact_load_failed'));
		return false;
	}
	const impact = domainImpact(listed.json, domainId);
	// Already deleted or unbound elsewhere.
	if (!impact || (action === 'unbind' && !impact.site)) return true;
	if (!(await confirmDomainAction(plugin, action, impact))) return false;

	plugin.syncCloudflareSession();
	const result = action === 'delete' ? await service.remove(domainId) : await service.detach(domainId);
	if (!result.success) {
		new Notice(result.error || studioT(plugin, `domains_${action}_failed`));
		return true;
	}
	try {
		await dropFromSelections(plugin, domainId, action === 'unbind' ? (impact.site?.projectId ?? null) : null);
	} catch (error) {
		console.warn('[studio] Could not update the stored domain selection', error);
	}
	notifyDomainsChanged(plugin);
	return true;
}

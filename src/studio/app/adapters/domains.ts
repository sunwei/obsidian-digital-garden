import type { DomainRow } from '@mdfriday/ui/domain-table';
import type { ObsidianCustomDomain } from '@mdfriday/core';
import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';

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
		href: `#/domains/${domain.id}`
	};
}

export async function listStudioDomains(plugin: FridayPlugin): Promise<DomainRow[]> {
	try {
		const service = plugin.foundryCustomDomainService;
		if (!service) {
			console.log('[studio]', 'list-domains', 'customDomainService missing');
			return [];
		}
		const result = await service.list();
		if (!result.success) {
			console.log('[studio]', 'list-domains-failed', result.code ?? result.error ?? result.message);
			return [];
		}
		const domains = result.data ?? [];
		console.log('[studio]', 'list-domains', domains.length);
		return domains.map((domain) => mapDomainToRow(plugin, domain));
	} catch (error) {
		console.log('[studio]', 'list-domains-failed', error);
		return [];
	}
}

import type { DomainRow } from '@mdfriday/ui/domain-table';
import type { ObsidianCustomDomain } from '@mdfriday/core';
import type FridayPlugin from '../../../main';

function formatStatus(domain: ObsidianCustomDomain): string {
	if (domain.certStatus === 'failed') return 'Certificate failed';
	if (domain.status === 'active' && domain.certStatus === 'active') return 'Active';
	if (domain.status === 'pending') return 'Pending';
	if (domain.status === 'paused') return 'Paused';
	if (domain.status === 'unbound') return 'Unassigned';
	if (domain.certStatus === 'provisioning' || domain.certStatus === 'pending') {
		return 'Provisioning certificate';
	}
	return domain.status;
}

export function mapDomainToRow(domain: ObsidianCustomDomain): DomainRow {
	return {
		id: domain.id,
		name: domain.hostname,
		type: domain.boundProject?.title ?? 'Custom domain',
		status: formatStatus(domain),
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
		return domains.map(mapDomainToRow);
	} catch (error) {
		console.log('[studio]', 'list-domains-failed', error);
		return [];
	}
}

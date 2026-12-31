/** What a domain change means for the site using it (pure; no Obsidian runtime). */

export type DomainImpact = {
	hostname: string;
	/** Null when no site uses the domain. */
	site: { projectId: string; title: string } | null;
	/** The domain serves pages now. */
	live: boolean;
	/** Other working domains of that site. When empty, the site moves to `shareUrl`. */
	otherHosts: string[];
	shareUrl: string;
};

type T = (key: string, params?: Record<string, string>) => string;

function asRecord(value: unknown): Record<string, unknown> {
	return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asText(value: unknown): string {
	return typeof value === 'string' ? value : '';
}

function isLive(domain: Record<string, unknown>): boolean {
	return domain.status === 'active' && domain.certStatus === 'active';
}

/** Reads the `GET /v1/domains` response. Null when the domain is no longer on the account. */
export function domainImpact(json: unknown, domainId: string): DomainImpact | null {
	const listed = asRecord(json).domains;
	const domains = Array.isArray(listed) ? listed.map(asRecord) : [];
	const domain = domains.find((item) => item.id === domainId);
	if (!domain) return null;
	const project = asRecord(domain.boundProject);
	const projectId = asText(project.id);
	return {
		hostname: asText(domain.hostname),
		site: projectId ? { projectId, title: asText(project.title) } : null,
		live: isLive(domain),
		otherHosts: projectId
			? domains
					.filter(
						(item) =>
							item.id !== domainId && item.projectId === projectId && isLive(item)
					)
					.map((item) => asText(item.hostname))
			: [],
		shareUrl: asText(project.shareUrl)
	};
}

/** Confirmation paragraphs shown before the domain is unbound or deleted. */
export function domainImpactMessage(action: 'unbind' | 'delete', impact: DomainImpact, t: T): string[] {
	const host = impact.hostname;
	const out: string[] = [];
	if (impact.site && !impact.live) {
		out.push(t('domains_impact_not_live', { host }));
	} else if (impact.site) {
		out.push(
			impact.site.title
				? t('domains_impact_offline', { site: impact.site.title, host })
				: t('domains_impact_offline_untitled', { host })
		);
		if (impact.otherHosts.length > 0) {
			out.push(t('domains_impact_other_hosts', { hosts: impact.otherHosts.join(', ') }));
		} else {
			out.push(
				impact.shareUrl
					? t('domains_impact_share', { url: impact.shareUrl })
					: t('domains_impact_share_unknown')
			);
		}
	} else {
		out.push(t('domains_impact_unused', { host }));
	}
	out.push(t(action === 'delete' ? 'domains_delete_restore' : 'domains_unbind_kept'));
	return out;
}

export type StoredDomainSelection = {
	domainIds: string[];
	primaryDomainId: string | null;
	allowMoveFrom: string[];
};

function asIds(value: unknown): string[] {
	return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string' && id !== '') : [];
}

/** The stored selection without the domain. Null when the selection does not include it. */
export function selectionWithoutDomain(selection: unknown, domainId: string): StoredDomainSelection | null {
	const stored = asRecord(selection);
	const ids = asIds(stored.domainIds);
	if (!ids.includes(domainId)) return null;
	const domainIds = ids.filter((id) => id !== domainId);
	const primary = asText(stored.primaryDomainId);
	return {
		domainIds,
		primaryDomainId: primary && domainIds.includes(primary) ? primary : (domainIds[0] ?? null),
		allowMoveFrom: asIds(stored.allowMoveFrom).filter((id) => id !== domainId)
	};
}

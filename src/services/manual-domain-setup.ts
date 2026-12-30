/**
 * Manual domain setup checks (pure; no Obsidian runtime).
 * Each check runs once and reports the current records plus, when the user must stay
 * on the step, the error to show.
 */

export type ManualDnsRecord = {
	type: string;
	name: string;
	value: string;
	ttl?: string;
	purpose?: 'ownership' | 'ssl' | 'mail';
};

type RawRecord = { type: string; name: string; value: string; purpose?: string; ttl?: number };
type ServiceResult<T> = { success: boolean; data?: T; error?: string; code?: string };
type Translate = (key: string) => string;

export type ManualSetupState = {
	purpose: 'website' | 'email';
	hostname: string;
	domainId: string;
	ready: boolean;
};

export type ManualWebsiteSetup = {
	domainId: string;
	ready: boolean;
	records: RawRecord[];
	domain: { ownershipVerified: boolean; certStatus: string; status: string };
};

export type ManualEmailDomain = {
	id: string;
	verificationStatus: string;
	dnsRecords?: RawRecord[];
};

export type ManualSetupDeps = {
	t: Translate;
	website?: {
		addManual(hostname: string): Promise<ServiceResult<ManualWebsiteSetup>>;
		checkManual(domainId: string): Promise<ServiceResult<ManualWebsiteSetup>>;
	} | null;
	email?: {
		registerDomain(domain: string): Promise<ServiceResult<ManualEmailDomain>>;
		verifyDomain(domainId: string): Promise<ServiceResult<ManualEmailDomain>>;
	} | null;
};

export type ManualCheckResult = {
	ready: boolean;
	/** Latest records for the step being checked. Empty means keep what is shown. */
	records: ManualDnsRecord[];
	/** Records for the SSL step, filled after website ownership is verified. */
	ssl: ManualDnsRecord[];
	/** Set when the user must stay on the current step and retry. */
	error: string;
};

/** The backend only allows sending when the verification status is `verified`. */
export function isEmailDomainReady(data: { verificationStatus?: string }): boolean {
	return data.verificationStatus === 'verified';
}

function isCertRecord(record: RawRecord): boolean {
	return record.purpose === 'dcv' || record.purpose === 'cert' || record.purpose === 'ssl';
}

function recordPurpose(purpose?: string): ManualDnsRecord['purpose'] {
	if (purpose === 'dcv' || purpose === 'cert' || purpose === 'ssl') return 'ssl';
	if (purpose === 'dkim' || purpose === 'dmarc' || purpose === 'mail') return 'mail';
	return 'ownership';
}

/** A delegated DCV CNAME and a TXT record cannot share a name, so the CNAME wins. */
export function toManualRecords(records: RawRecord[] = []): ManualDnsRecord[] {
	const key = (name: string) => name.trim().toLowerCase().replace(/\.$/, '');
	const delegated = new Set(
		records.filter((r) => r.type === 'CNAME' && isCertRecord(r)).map((r) => key(r.name))
	);
	return records
		.filter((r) => !(r.type === 'TXT' && isCertRecord(r) && delegated.has(key(r.name))))
		.map((r) => ({
			type: r.type,
			name: r.name,
			value: r.value,
			...(r.ttl != null ? { ttl: String(r.ttl) } : {}),
			purpose: recordPurpose(r.purpose)
		}));
}

function unwrap<T>(res: ServiceResult<T>, fallback: string): T {
	if (!res.success || !res.data) throw new Error(res.error || fallback);
	return res.data;
}

export async function startManualSetup(
	deps: ManualSetupDeps,
	purpose: ManualSetupState['purpose'],
	hostname: string
): Promise<{
	state: ManualSetupState;
	ownership: ManualDnsRecord[];
	ssl: ManualDnsRecord[];
	/** Email always runs one fresh check, which also verifies its linked hosting domain. */
	skipToReady: boolean;
}> {
	const failed = deps.t('add_domain_register_failed');
	if (purpose === 'email') {
		if (!deps.email) throw new Error(failed);
		const data = unwrap(await deps.email.registerDomain(hostname), failed);
		return {
			state: { purpose, hostname, domainId: data.id, ready: isEmailDomainReady(data) },
			ownership: toManualRecords(data.dnsRecords),
			ssl: [],
			skipToReady: false
		};
	}
	if (!deps.website) throw new Error(failed);
	const data = unwrap(await deps.website.addManual(hostname), failed);
	const records = toManualRecords(data.records);
	return {
		state: { purpose, hostname, domainId: data.domainId, ready: data.ready },
		ownership: records.filter((r) => r.purpose !== 'ssl'),
		ssl: records.filter((r) => r.purpose === 'ssl'),
		skipToReady: data.ready
	};
}

export async function checkManualOwnership(
	deps: ManualSetupDeps,
	state: ManualSetupState
): Promise<ManualCheckResult> {
	const { t } = deps;
	const failed = t('add_domain_ownership_failed');
	if (state.purpose === 'email') {
		if (!deps.email) throw new Error(failed);
		const data = unwrap(await deps.email.verifyDomain(state.domainId), failed);
		state.ready = isEmailDomainReady(data);
		return {
			ready: state.ready,
			records: toManualRecords(data.dnsRecords),
			ssl: [],
			error: state.ready
				? ''
				: t(data.verificationStatus === 'failed' ? 'add_domain_email_failed' : 'add_domain_email_pending')
		};
	}
	if (!deps.website) throw new Error(failed);
	const res = await deps.website.checkManual(state.domainId);
	if (!res.success && res.code === 'verify_failed') {
		return { ready: false, records: [], ssl: [], error: t('add_domain_ownership_pending') };
	}
	const data = unwrap(res, failed);
	state.ready = data.ready;
	const records = toManualRecords(data.records);
	const verified = data.ready || data.domain.ownershipVerified;
	return {
		ready: data.ready,
		records: records.filter((r) => r.purpose !== 'ssl'),
		ssl: records.filter((r) => r.purpose === 'ssl'),
		error: verified ? '' : t('add_domain_ownership_pending')
	};
}

export async function checkManualCertificate(
	deps: ManualSetupDeps,
	state: ManualSetupState
): Promise<ManualCheckResult> {
	const { t } = deps;
	const failed = t('add_domain_cert_failed');
	if (state.purpose !== 'website' || !deps.website) throw new Error(failed);
	const data = unwrap(await deps.website.checkManual(state.domainId), failed);
	state.ready = data.ready;
	const ssl = toManualRecords(data.records).filter((r) => r.purpose === 'ssl');
	let error = '';
	if (!data.ready) {
		if (data.domain.status === 'paused') error = t('add_domain_paused');
		else if (data.domain.certStatus === 'failed') error = t('add_domain_cert_retry');
		else error = t('add_domain_cert_pending');
	}
	return { ready: data.ready, records: ssl, ssl, error };
}

/** Pure plan / trial helpers shared by the Studio banner and the billing page. */

export type PlanStatus = {
	userId: string | null;
	trialActive: boolean;
	trialEnded: boolean;
	trialStartedAt: number | null;
	trialEndsAt: number | null;
	subscriptionStatus: string | null;
};

export type PlanNoticeKind = 'guest' | 'welcome' | 'trial' | 'soon' | 'ended' | 'past_due';

export type PlanNotice = {
	kind: PlanNoticeKind;
	days: number;
	date: number | null;
	/** Identifies this notice for dismissal. Null means it cannot be dismissed. */
	dismissKey: string | null;
};

export type GatedArea = 'domains' | 'audience' | 'campaigns' | 'forms' | 'resources' | 'access' | 'store';

const DAY = 86_400_000;
export const TRIAL_SOON_DAYS = 7;

const AREA_FEATURE: Record<GatedArea, string> = {
	domains: 'custom_domain',
	audience: 'audience',
	campaigns: 'newsletter',
	forms: 'forms',
	resources: 'resources',
	access: 'access_keys',
	store: 'commerce',
};

function num(value: unknown): number | null {
	return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function parsePlanStatus(account: {
	userId?: unknown;
	trialActive?: unknown;
	trial?: { active?: unknown; ended?: unknown; startedAt?: unknown; endsAt?: unknown } | null;
	subscriptionStatus?: unknown;
}): PlanStatus {
	return {
		userId: typeof account.userId === 'string' && account.userId ? account.userId : null,
		trialActive: account.trial?.active === true || account.trialActive === true,
		trialEnded: account.trial?.ended === true,
		trialStartedAt: num(account.trial?.startedAt),
		trialEndsAt: num(account.trial?.endsAt),
		subscriptionStatus: typeof account.subscriptionStatus === 'string' ? account.subscriptionStatus : null,
	};
}

export function trialDaysLeft(endsAt: number | null, now = Date.now()): number {
	if (!endsAt) return 0;
	return Math.max(1, Math.ceil((endsAt - now) / DAY));
}

export function isNewTrial(status: PlanStatus | null | undefined, now = Date.now()): boolean {
	return !!status?.trialActive && !!status.trialStartedAt && now - status.trialStartedAt < DAY;
}

export function planNotice(
	input: {
		signedIn: boolean;
		guest: boolean;
		plan: string | null;
		status: PlanStatus | null | undefined;
		guestExpiresAt: number | null;
		hasPublished: boolean;
	},
	now = Date.now(),
): PlanNotice | null {
	if (!input.signedIn) {
		if (!input.guest || !input.hasPublished || !input.guestExpiresAt || input.guestExpiresAt <= now) return null;
		return { kind: 'guest', days: trialDaysLeft(input.guestExpiresAt, now), date: input.guestExpiresAt, dismissKey: null };
	}
	const s = input.status;
	if (!s) return null;
	if (s.subscriptionStatus === 'past_due') return { kind: 'past_due', days: 0, date: null, dismissKey: null };
	if (s.trialActive && s.trialEndsAt) {
		const days = trialDaysLeft(s.trialEndsAt, now);
		const base = { days, date: s.trialEndsAt };
		if (days <= TRIAL_SOON_DAYS) return { ...base, kind: 'soon', dismissKey: null };
		if (isNewTrial(s, now)) return { ...base, kind: 'welcome', dismissKey: `welcome:${s.trialEndsAt}` };
		// Dismissing the countdown hides it for the rest of the day.
		return { ...base, kind: 'trial', dismissKey: `trial:${s.trialEndsAt}:${days}` };
	}
	if (s.trialEnded && input.plan === 'free') {
		return { kind: 'ended', days: 0, date: s.trialEndsAt, dismissKey: `ended:${s.trialEndsAt}` };
	}
	return null;
}

/** Plan needed for an area, or null when the account already has it. */
export function requiredPlan(
	area: GatedArea,
	plan: string | null,
	features: string[] | null,
): 'personal' | 'pro' | null {
	const needed = area === 'store' ? 'pro' : 'personal';
	const current = (plan || '').toLowerCase();
	// Older servers do not list these features; let the server decide there.
	const legacy = !!features?.length && features.includes('custom_domain') && !features.includes('forms');
	if (legacy && area !== 'domains') return null;
	if (features && features.length > 0) return features.includes(AREA_FEATURE[area]) ? null : needed;
	if (current === 'pro' || (current === 'personal' && needed === 'personal')) return null;
	return needed;
}

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parsePlanStatus, planNotice, requiredPlan } from '../src/services/plan-status.ts';

const DAY = 86_400_000;
const now = 1_800_000_000_000;

function notice(trial: Record<string, unknown>, plan = 'pro', subscriptionStatus: string | null = null) {
	const status = parsePlanStatus({ userId: 'u1', trial, subscriptionStatus });
	return planNotice({ signedIn: true, guest: false, plan, status, guestExpiresAt: null, hasPublished: false }, now);
}

describe('plan status', () => {
	it('moves from welcome to countdown to warning', () => {
		assert.equal(notice({ active: true, startedAt: now - 1000, endsAt: now + 30 * DAY - 1000 })?.kind, 'welcome');
		const mid = notice({ active: true, startedAt: now - 10 * DAY, endsAt: now + 20 * DAY });
		assert.equal(mid?.kind, 'trial');
		assert.equal(mid?.days, 20);
		const soon = notice({ active: true, startedAt: now - 25 * DAY, endsAt: now + 5 * DAY });
		assert.equal(soon?.kind, 'soon');
		assert.equal(soon?.dismissKey, null);
	});

	it('reports an ended trial and failed payments', () => {
		assert.equal(notice({ ended: true, endsAt: now - DAY }, 'free')?.kind, 'ended');
		assert.equal(notice({ ended: false, endsAt: now - DAY }, 'personal', 'active'), null);
		assert.equal(notice({}, 'pro', 'past_due')?.kind, 'past_due');
	});

	it('warns guests only after publishing', () => {
		const base = { signedIn: false, guest: true, plan: 'guest', status: null, guestExpiresAt: now + 3 * DAY };
		assert.equal(planNotice({ ...base, hasPublished: false }, now), null);
		assert.equal(planNotice({ ...base, hasPublished: true }, now)?.kind, 'guest');
	});

	it('names the plan an area needs', () => {
		assert.equal(requiredPlan('forms', 'free', ['permanent_retention']), 'personal');
		assert.equal(requiredPlan('store', 'personal', ['forms']), 'pro');
		assert.equal(requiredPlan('store', 'pro', ['commerce']), null);
		assert.equal(requiredPlan('access', 'personal', null), null);
		assert.equal(requiredPlan('access', 'personal', ['custom_domain', 'commerce']), null);
	});
});

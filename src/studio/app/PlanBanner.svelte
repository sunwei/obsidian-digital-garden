<script lang="ts">
	import { Button } from '@mdfriday/ui/button';
	import type FridayPlugin from '../../main';
	import { studioT } from './i18n';
	import { planNotice, requiredPlan, type GatedArea } from '../../services/plan-status';

	interface Props {
		plugin: FridayPlugin;
		i18nTick?: number;
		/** Bumped whenever the cached account changes. */
		accountTick?: number;
		signedIn: boolean;
		hasPublished?: boolean;
		area?: GatedArea | null;
		/** Hide the general reminder, e.g. on the billing page. */
		quiet?: boolean;
		onLogin: () => void;
		onUpgrade: (plan?: 'personal' | 'pro') => void;
		onBilling: () => void;
	}

	let {
		plugin,
		i18nTick = 0,
		accountTick = 0,
		signedIn,
		hasPublished = false,
		area = null,
		quiet = false,
		onLogin,
		onUpgrade,
		onBilling
	}: Props = $props();

	let dismissed = $state(0);
	const t = $derived.by(() => {
		void i18nTick;
		return (key: string, params?: Record<string, string | number>) => studioT(plugin, key, params);
	});

	type View = { text: string; warn: boolean; action: string; run: () => void; dismissKey: string | null };

	const view = $derived.by((): View | null => {
		void accountTick;
		void dismissed;
		const s = plugin.settings;
		const needed = area ? (signedIn ? requiredPlan(area, s.mdfKeyPlan, s.mdfQuotaFeatures) : 'personal') : null;
		if (needed) {
			if (!signedIn) {
				return { text: t('plan_gate_guest'), warn: false, action: t('nav_login'), run: onLogin, dismissKey: null };
			}
			return {
				text: t(`plan_gate_${needed}`),
				warn: false,
				action: t(`billing_upgrade_${needed}`),
				run: () => onUpgrade(needed),
				dismissKey: null
			};
		}
		if (quiet) return null;
		const notice = planNotice({
			signedIn,
			guest: s.mdfKeyKind === 'guest',
			plan: s.mdfKeyPlan,
			status: s.mdfPlanStatus,
			guestExpiresAt: s.mdfContentExpiresAt,
			hasPublished
		});
		if (!notice || (notice.dismissKey && notice.dismissKey === s.mdfPlanNoticeDismissed)) return null;
		const text = t(`plan_notice_${notice.kind}`, {
			days: notice.days,
			date: notice.date ? new Date(notice.date).toLocaleDateString() : ''
		});
		const base = { text, dismissKey: notice.dismissKey };
		switch (notice.kind) {
			case 'guest':
				return { ...base, warn: notice.days <= 2, action: t('nav_login'), run: onLogin };
			case 'past_due':
				return { ...base, warn: true, action: t('plan_notice_fix'), run: onBilling };
			case 'welcome':
			case 'trial':
				return { ...base, warn: false, action: t('billing_pricing'), run: () => onUpgrade() };
			default:
				return { ...base, warn: true, action: t('nav_upgrade'), run: () => onUpgrade() };
		}
	});

	async function dismiss(key: string) {
		plugin.settings.mdfPlanNoticeDismissed = key;
		dismissed += 1;
		await plugin.saveSettings();
	}
</script>

{#if view}
	{@const current = view}
	<div class="plan-banner" class:plan-banner--warn={current.warn} role="status">
		<p class="plan-banner__text">{current.text}</p>
		<div class="plan-banner__actions">
			<Button size="sm" variant={current.warn ? undefined : 'secondary'} onclick={current.run}>
				{current.action}
			</Button>
			{#if current.dismissKey}
				{@const key = current.dismissKey}
				<button
					type="button"
					class="plan-banner__close"
					aria-label={t('plan_notice_dismiss')}
					title={t('plan_notice_dismiss')}
					onclick={() => void dismiss(key)}>×</button
				>
			{/if}
		</div>
	</div>
{/if}

<style>
	.plan-banner {
		display: flex;
		flex: none;
		flex-wrap: wrap;
		align-items: center;
		justify-content: center;
		gap: 0.5rem 1rem;
		padding: 0.5rem 1.25rem;
		border-bottom: 1px solid var(--mdf-border);
		background: var(--mdf-muted);
		font-size: 0.8125rem;
	}

	.plan-banner--warn {
		background: color-mix(in srgb, #d97706 14%, var(--mdf-background));
	}

	.plan-banner__text {
		margin: 0;
		max-width: 60rem;
	}

	.plan-banner__actions {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.plan-banner__close {
		border: 0;
		background: none;
		box-shadow: none;
		padding: 0 0.35rem;
		height: auto;
		font-size: 1.1rem;
		line-height: 1;
		color: var(--mdf-muted-foreground);
		cursor: pointer;
	}
</style>

<script lang="ts">
	import { Button } from '@mdfriday/ui/button';
	import type FridayPlugin from '../../../main';
	import { studioT } from '../i18n';
	import { confirmModal } from '../../../settings/domains/confirm-modal';
	import { trialDaysLeft } from '../../../services/plan-status';
	import {
		changeBillingPlan,
		loadBillingSubscription,
		openBillingPortal,
		startBillingCheckout,
		type BillingInterval,
		type BillingSubscription
	} from '../adapters/billing';

	interface Props {
		plugin: FridayPlugin;
		i18nTick?: number;
		signedIn?: boolean;
		refreshToken?: number;
		startWithAddon?: boolean;
		onUpgrade?: (plan?: 'personal' | 'pro') => void;
		onChanged?: () => void;
	}

	let {
		plugin,
		i18nTick = 0,
		signedIn = false,
		refreshToken = 0,
		startWithAddon = false,
		onUpgrade,
		onChanged
	}: Props = $props();
	const t = $derived.by(() => {
		void i18nTick;
		return (key: string, params?: Record<string, string | number>) => studioT(plugin, key, params);
	});

	let loading = $state(true);
	let error = $state('');
	let data = $state<BillingSubscription | null>(null);
	let busy = $state(false);
	let addonOpen = $state(false);
	let addonAutoOpened = false;

	async function reload() {
		loading = true;
		error = '';
		const result = await loadBillingSubscription(plugin);
		data = result.data;
		error = result.error === 'login' ? '' : result.error;
		loading = false;
		if (startWithAddon && !addonAutoOpened && result.data?.upgrades.domainAddon) {
			addonAutoOpened = true;
			addonOpen = true;
		}
	}

	$effect(() => {
		void signedIn;
		void refreshToken;
		void reload();
	});

	function planLabel(sub: BillingSubscription): string {
		if (sub.trial.active) return t('billing_trial');
		if (sub.plan === 'pro') return 'Pro';
		if (sub.plan === 'personal') return 'Personal';
		return 'Free';
	}

	function bytes(value: number): string {
		if (value >= 1024 * 1024 * 1024) return `${(value / (1024 * 1024 * 1024)).toFixed(1)} GB`;
		if (value >= 1024 * 1024) return `${Math.round(value / (1024 * 1024))} MB`;
		return `${value} B`;
	}

	function day(ms: number): string {
		return new Date(ms).toLocaleDateString();
	}

	function price(amount: number, interval: BillingInterval): string {
		return t(interval === 'month' ? 'billing_per_month' : 'billing_per_year', { amount });
	}

	function summary(sub: BillingSubscription): string {
		if (sub.trial.active && sub.trial.endsAt) {
			return t('billing_trial_left', { days: trialDaysLeft(sub.trial.endsAt), date: day(sub.trial.endsAt) });
		}
		const s = sub.subscription;
		if (!s?.interval) return '';
		const parts = [
			s.amount !== null
				? price(s.amount, s.interval)
				: t(s.interval === 'month' ? 'billing_interval_month' : 'billing_interval_year')
		];
		if (s.currentPeriodEnd && !s.cancelAtPeriodEnd) parts.push(t('billing_renews', { date: day(s.currentPeriodEnd) }));
		return parts.join(' · ');
	}

	function notes(sub: BillingSubscription): string[] {
		const out: string[] = [];
		const s = sub.subscription;
		const d = sub.usage.domains;
		if (sub.trial.active) out.push(t('billing_trial_note'));
		else if (sub.trial.ended && sub.trial.endsAt) out.push(t('billing_trial_ended', { date: day(sub.trial.endsAt) }));
		if (s?.status === 'past_due') out.push(t('billing_past_due_note'));
		if (s?.cancelAtPeriodEnd) {
			out.push(s.currentPeriodEnd ? t('billing_cancel_note', { date: day(s.currentPeriodEnd) }) : t('billing_cancel_note_nodate'));
		}
		if (d.addons > 0 && sub.plan === 'free') out.push(t('billing_addons_orphaned', { count: d.addons }));
		else if (d.addonsEnding > 0) out.push(t('billing_addons_ending', { count: d.addonsEnding }));
		return out;
	}

	async function buyAddon(interval: BillingInterval) {
		busy = true;
		error = '';
		const result = await startBillingCheckout(plugin, { kind: 'domain', interval }, data?.usage.domains.addons ?? 0);
		busy = false;
		if (result.error) {
			error = result.error;
			return;
		}
		addonOpen = false;
		if (result.checkoutUrl) window.open(result.checkoutUrl, '_blank', 'noreferrer');
		else {
			await reload();
			onChanged?.();
		}
	}

	async function upgradeToPro() {
		const change = data?.upgrades.changePlan;
		if (!change) {
			onUpgrade?.('pro');
			return;
		}
		const ok = await confirmModal(plugin.app, {
			title: t('billing_upgrade_pro'),
			message: t('billing_change_body', { price: price(change.amount, change.interval) }),
			confirmText: t('billing_change_confirm'),
			cancelText: t('cancel')
		});
		if (!ok) return;
		busy = true;
		error = '';
		const changed = await changeBillingPlan(plugin, change.plan);
		busy = false;
		if (!changed) {
			error = t('billing_change_failed');
			return;
		}
		await reload();
		onChanged?.();
	}
</script>

<section class="billing-page" aria-labelledby="billing-heading">
	<header class="billing-page__header">
		<h1 id="billing-heading" class="billing-page__title">{t('billing_title')}</h1>
		<p class="billing-page__desc">{t('billing_desc')}</p>
	</header>

	{#if !signedIn}
		<p class="billing-page__hint">{t('billing_login')}</p>
	{:else if loading}
		<p class="billing-page__hint">{t('billing_loading')}</p>
	{:else if error && !data}
		<p class="billing-page__hint">{error}</p>
	{:else if data}
		<div class="billing-page__grid">
			<section class="billing-card">
				<h2>{t('billing_plan')}</h2>
				<p class="billing-card__value">{planLabel(data)}</p>
				{#if summary(data)}
					<p class="billing-page__hint">{summary(data)}</p>
				{/if}
				{#each notes(data) as note (note)}
					<p class="billing-page__hint billing-card__note">{note}</p>
				{/each}
				<div class="billing-card__actions">
					{#if data.upgrades.personal}
						<Button size="sm" disabled={busy} onclick={() => onUpgrade?.('personal')}>
							{t('billing_upgrade_personal')}
						</Button>
					{/if}
					{#if data.upgrades.pro}
						<Button size="sm" disabled={busy} onclick={() => void upgradeToPro()}>
							{t('billing_upgrade_pro')}
						</Button>
					{/if}
					{#if data.upgrades.domainAddon}
						<Button size="sm" variant="secondary" disabled={busy} onclick={() => (addonOpen = !addonOpen)}>
							{t('billing_add_domain')}
						</Button>
					{/if}
					{#if data.portalAvailable}
						<Button
							size="sm"
							variant="secondary"
							disabled={busy}
							onclick={async () => {
								busy = true;
								const message = await openBillingPortal(plugin);
								busy = false;
								if (message) error = message;
							}}
						>
							{t('billing_portal')}
						</Button>
					{/if}
					<Button size="sm" variant="secondary" onclick={() => onUpgrade?.()}>
						{t('billing_pricing')}
					</Button>
				</div>
				{#if addonOpen}
					<div class="billing-addon">
						{#if data.domainAddonOptions.length}
							<p class="billing-page__hint">
								{t(data.trial.active ? 'billing_addon_body_trial' : 'billing_addon_body')}
							</p>
							<div class="billing-card__actions">
								{#each data.domainAddonOptions as option (option.interval)}
									<Button size="sm" disabled={busy} onclick={() => void buyAddon(option.interval)}>
										{price(option.amount, option.interval)}
									</Button>
								{/each}
								<Button size="sm" variant="secondary" onclick={() => (addonOpen = false)}>{t('cancel')}</Button>
							</div>
						{:else}
							<p class="billing-page__hint">{t('billing_addon_unavailable')}</p>
						{/if}
					</div>
				{/if}
			</section>

			<section class="billing-card">
				<h2>{t('billing_usage')}</h2>
				<ul class="billing-usage">
					<li>
						<span>{t('billing_storage')}</span>
						<strong>{bytes(data.usage.storage.used)} / {bytes(data.usage.storage.limit)}</strong>
					</li>
					<li>
						<span>{t('billing_domains')}</span>
						<strong>{data.usage.domains.used} / {data.usage.domains.limit}</strong>
					</li>
					<li>
						<span>{t('billing_campaign')}</span>
						<strong>{data.usage.campaignEmail.used} / {data.usage.campaignEmail.limit}</strong>
					</li>
					<li>
						<span>{t('billing_transactional')}</span>
						<strong>{data.usage.transactionalEmail.used} · {t('billing_no_cap')}</strong>
					</li>
				</ul>
			</section>
		</div>
		{#if error}
			<p class="billing-page__hint">{error}</p>
		{/if}
	{/if}
</section>

<style>
	.billing-page__title {
		margin: 0 0 0.4rem;
		font-size: 1.75rem;
		font-weight: 600;
		letter-spacing: -0.03em;
	}

	.billing-page__desc,
	.billing-page__hint {
		margin: 0;
		color: var(--mdf-muted-foreground);
	}

	.billing-page__header {
		margin-bottom: 1.5rem;
	}

	.billing-page__grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
		gap: 1rem;
	}

	.billing-card {
		padding: 1rem 1.1rem;
		border: 1px solid var(--mdf-border);
		border-radius: 0.9rem;
		background: var(--mdf-surface);
	}

	.billing-card h2 {
		margin: 0 0 0.6rem;
		font-size: 0.95rem;
	}

	.billing-card__value {
		margin: 0 0 0.35rem;
		font-size: 1.35rem;
		font-weight: 650;
	}

	.billing-card__note {
		margin-top: 0.6rem;
		font-size: 0.875rem;
	}

	.billing-addon {
		margin-top: 1rem;
		padding-top: 1rem;
		border-top: 1px solid var(--mdf-border);
		font-size: 0.875rem;
	}

	.billing-card__actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-top: 1rem;
	}

	.billing-usage {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 0.65rem;
	}

	.billing-usage li {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
	}
</style>

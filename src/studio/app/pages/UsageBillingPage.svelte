<script lang="ts">
	import { Button } from '@mdfriday/ui/button';
	import type FridayPlugin from '../../../main';
	import { studioT } from '../i18n';
	import {
		loadBillingSubscription,
		openBillingPortal,
		startBillingCheckout,
		type BillingSubscription
	} from '../adapters/billing';

	interface Props {
		plugin: FridayPlugin;
		i18nTick?: number;
		signedIn?: boolean;
		refreshToken?: number;
		onUpgrade?: (plan?: 'personal' | 'pro') => void;
	}

	let { plugin, i18nTick = 0, signedIn = false, refreshToken = 0, onUpgrade }: Props = $props();
	const t = $derived.by(() => {
		void i18nTick;
		return (key: string, params?: Record<string, string | number>) => studioT(plugin, key, params);
	});

	let loading = $state(true);
	let error = $state('');
	let data = $state<BillingSubscription | null>(null);
	let busy = $state(false);

	async function reload() {
		loading = true;
		error = '';
		const result = await loadBillingSubscription(plugin);
		data = result.data;
		error = result.error === 'login' ? '' : result.error;
		loading = false;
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

	async function checkout(kind: 'plan' | 'domain', plan?: 'personal' | 'pro') {
		busy = true;
		const result = await startBillingCheckout(plugin, { kind, plan, interval: 'year' });
		busy = false;
		if (result.error) {
			error = result.error;
			return;
		}
		if (result.checkoutUrl) window.open(result.checkoutUrl, '_blank', 'noreferrer');
		else await reload();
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
				{#if data.trial.active && data.trial.endsAt}
					<p class="billing-page__hint">
						{t('billing_trial_ends', { date: new Date(data.trial.endsAt).toLocaleDateString() })}
					</p>
				{:else if data.subscription?.interval}
					<p class="billing-page__hint">
						{data.subscription.interval === 'month' ? t('billing_interval_month') : t('billing_interval_year')}
					</p>
				{/if}
				<div class="billing-card__actions">
					{#if data.upgrades.personal}
						<Button size="sm" disabled={busy} onclick={() => onUpgrade?.('personal')}>
							{t('billing_upgrade_personal')}
						</Button>
					{/if}
					{#if data.upgrades.pro}
						<Button size="sm" disabled={busy} onclick={() => onUpgrade?.('pro')}>
							{t('billing_upgrade_pro')}
						</Button>
					{/if}
					{#if data.upgrades.domainAddon}
						<Button size="sm" variant="secondary" disabled={busy} onclick={() => void checkout('domain')}>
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

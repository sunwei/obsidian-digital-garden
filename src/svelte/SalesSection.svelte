<script lang="ts">
	/**
	 * Advanced ▸ Store — project setup (support email / products) + payment provider status (read-only).
	 * Payment connections are managed in Settings ▸ Payment Providers (same inventory as Dashboard /payments/).
	 */
	import type FridayPlugin from '../main';
	import { dashboardSalesUrl, getCommerceSetup, type CommerceSetup } from '../commerce/commerce-service';
	import { ContactEmailModal } from '../commerce/contact-email-modal';
	import { CreateOfferModal } from '../commerce/create-offer-modal';

	export let plugin: FridayPlugin;
	export let t: (key: string, params?: Record<string, unknown>) => string;
	export let projectName: string;
	export let isGuest: boolean;
	/** From account `quota.features` (commerce) — Personal/Pro. */
	export let planAllows = false;
	export let enabled = false;
	/** Last published/hydrated commerce.enable. */
	export let syncedEnabled = false;
	export let refreshKey = 0;
	export let onChange: (fields: { enabled: boolean }) => void = () => {};

	let setup: CommerceSetup | null = null;
	let loading = false;
	let seq = 0;

	$: locked = isGuest || !planAllows;
	$: pendingPublish = !locked && enabled !== syncedEnabled;
	$: offerCount = !locked && enabled ? (setup?.offerCount ?? 0) : 0;
	$: sellableCount =
		!locked && enabled && setup?.offers
			? setup.offers.filter((o) => o.sellable).length
			: 0;
	$: boundId = setup?.projectId ?? null;
	$: void load(projectName, locked, enabled, refreshKey);

	async function load(name: string, lock: boolean, on: boolean, _key: number) {
		const n = ++seq;
		if (lock || !name || !on) {
			setup = null;
			return;
		}
		loading = true;
		try {
			const s = await getCommerceSetup(plugin, name);
			if (n === seq) setup = s;
		} finally {
			if (n === seq) loading = false;
		}
	}

	function reload() {
		void load(projectName, locked, enabled, refreshKey + 1);
	}

	function toggle() {
		if (locked) return;
		onChange({ enabled: !enabled });
	}

	function openDashboard() {
		if (!boundId) return;
		window.open(dashboardSalesUrl(plugin, boundId), '_blank');
	}

	function openContact() {
		new ContactEmailModal(plugin.app, plugin, projectName, reload, {
			email: setup?.contactEmail,
		}).open();
	}

	function openPaymentsSettings() {
		plugin.openSettingsTab({ section: 'payments' });
	}

	function openCreateOffer() {
		new CreateOfferModal(plugin.app, plugin, projectName, reload).open();
	}
</script>

<section class="adv-block mdf-sales-settings">
	<header class="adv-block-head">
		<span class="adv-block-icon" aria-hidden="true">
			<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
				<circle cx="9" cy="20" r="1.5" />
				<circle cx="18" cy="20" r="1.5" />
				<path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h8.8a2 2 0 0 0 2-1.5L22 8H7" />
			</svg>
		</span>
		<div class="adv-block-text">
			<div class="adv-block-title">{t('ui.adv_sales_title')}</div>
			<div class="adv-block-desc">{t('ui.adv_sales_desc')}</div>
		</div>
		<div
			class="toggle"
			class:on={enabled && !locked}
			class:is-disabled={locked}
			role="switch"
			aria-checked={enabled && !locked}
			aria-disabled={locked}
			tabindex={locked ? -1 : 0}
			aria-label={t('ui.adv_sales_toggle')}
			on:click={toggle}
			on:keydown={(e) => {
				if (e.key === 'Enter' || e.key === ' ') {
					e.preventDefault();
					toggle();
				}
			}}
		></div>
	</header>
	<div class="adv-block-body">
		{#if isGuest}
			<p class="helper lock">{t('ui.adv_sales_guest_hint')}</p>
		{:else if !planAllows}
			<p class="helper lock">{t('ui.adv_sales_plan_hint')}</p>
		{:else}
			<p class="helper">{enabled ? t('ui.adv_sales_helper_on') : t('ui.adv_sales_helper')}</p>
			{#if enabled}
				<div class="mdf-sales-setup">
					<div class="mdf-sales-row">
						<span class="mdf-sales-row-label">{t('ui.sales_setup_contact')}</span>
						<span class="mdf-sales-row-value">{setup?.contactEmail || t('ui.sales_setup_missing')}</span>
						<button type="button" class="adv-secondary-btn" on:click={openContact}>
							{setup?.contactEmail ? t('ui.sales_setup_edit') : t('ui.sales_setup_add')}
						</button>
					</div>
					<div class="mdf-sales-row">
						<span class="mdf-sales-row-label">{t('ui.sales_setup_creem')}</span>
						<span class="mdf-sales-row-value">
							{#if setup?.hasConnection}
								{t('ui.sales_setup_connected')}{setup.mode ? ` · ${setup.mode}` : ''}
							{:else}
								{t('ui.sales_setup_missing')}
							{/if}
						</span>
						<button type="button" class="adv-secondary-btn" on:click={openPaymentsSettings}>
							{t('ui.payments_manage')}
						</button>
					</div>
					<div class="mdf-sales-row mdf-sales-row-offers">
						<span class="mdf-sales-row-label">{t('ui.sales_setup_offers')}</span>
						<button type="button" class="adv-secondary-btn" on:click={openCreateOffer}>
							{t('ui.sales_offer_create')}
						</button>
					</div>
					{#if setup?.offers?.length}
						<ul class="mdf-offer-list">
							{#each setup.offers as o}
								<li>
									<span class="mdf-offer-name">{o.name}</span>
									<span class="mdf-offer-meta">{o.sellable ? t('ui.sales_offer_sellable') : t('ui.sales_offer_not_ready')}</span>
								</li>
							{/each}
						</ul>
					{:else if !loading}
						<p class="helper">{t('ui.sales_offers_empty')}</p>
					{/if}
				</div>
			{/if}
			<div class="mdf-cap-stats">
				<div class="mdf-cap-stats-count">
					<div class="mdf-cap-stats-num">{loading && enabled ? '…' : offerCount}</div>
					<div class="mdf-cap-stats-label">
						{loading && enabled
							? t('ui.adv_sales_total')
							: t('ui.adv_sales_stats', { offers: offerCount, sellable: sellableCount })}
					</div>
				</div>
				<div class="mdf-cap-stats-actions">
					<button
						type="button"
						class="adv-secondary-btn"
						data-mdf-sales-dashboard
						on:click={openDashboard}
						disabled={!boundId}
						title={!boundId ? t('ui.adv_sales_count_unpublished') : undefined}
					>
						{t('ui.adv_sales_view_dashboard')}
					</button>
				</div>
			</div>
			{#if pendingPublish}
				<p class="helper mdf-cap-pending">{t('ui.adv_sales_pending_publish')}</p>
			{:else if enabled && !boundId && !loading}
				<p class="helper">{t('ui.adv_sales_count_unpublished')}</p>
			{:else if enabled && setup && !setup.canSell}
				<p class="helper">{t('ui.adv_sales_setup_hint')}</p>
			{:else if enabled && setup?.ordersLast30d != null && setup.ordersLast30d > 0}
				<p class="helper">{t('ui.adv_sales_orders', { n: setup.ordersLast30d })}</p>
			{/if}
		{/if}
	</div>
</section>

<style>
	.mdf-sales-setup {
		margin-top: 10px;
		padding: 10px 12px;
		border-radius: 10px;
		border: 1px solid #e3ebff;
		background: #fafcff;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.mdf-sales-row {
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}
	.mdf-sales-row-label {
		font-size: 12px;
		font-weight: 600;
		min-width: 72px;
	}
	.mdf-sales-row-value {
		flex: 1;
		font-size: 12px;
		color: var(--apple-secondary, #86868b);
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.mdf-sales-row-offers {
		justify-content: space-between;
	}
	.mdf-offer-list {
		list-style: none;
		margin: 0;
		padding: 0;
		border-top: 1px solid #eef2fb;
	}
	.mdf-offer-list li {
		display: flex;
		justify-content: space-between;
		gap: 8px;
		padding: 6px 0;
		border-bottom: 1px solid #eef2fb;
		font-size: 12px;
	}
	.mdf-offer-name {
		font-weight: 600;
	}
	.mdf-offer-meta {
		color: var(--apple-secondary, #86868b);
	}
	.mdf-cap-stats {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		margin-top: 10px;
		padding: 12px 14px;
		border-radius: 10px;
		background: #f5f8ff;
		border: 1px solid #e3ebff;
		flex-wrap: wrap;
	}
	.mdf-cap-stats-num {
		font-size: 22px;
		font-weight: 700;
		letter-spacing: -0.02em;
		line-height: 1.1;
		color: var(--apple-text, #1d1d1f);
	}
	.mdf-cap-stats-label {
		margin-top: 2px;
		font-size: 11px;
		font-weight: 500;
		color: var(--apple-secondary, #86868b);
	}
	.mdf-cap-stats-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
</style>

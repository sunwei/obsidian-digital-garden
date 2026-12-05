<script lang="ts">
	import { onMount } from 'svelte';
	import { Notice } from 'obsidian';
	import type FridayPlugin from '../../main';
	import { getAccessKeySecret } from '../../access/access-service';
	import { offerImageUrlForApi, userBrandPath } from '../../branding/brand-path';
	import { pickVaultImage } from '../../branding/pick-vault-image';
	import {
		archiveOffer,
		listOffers,
		listOrders,
		runOrderAfterSales,
		syncOffer,
		updateOfferCover,
		type OfferRow,
		type OrderRow,
	} from '../../commerce/commerce-service';
	import { CreateOfferModal } from '../../commerce/create-offer-modal';
	import { confirmModal } from '../../settings/domains/confirm-modal';
	import DataTable from '../ui/DataTable.svelte';
	import type { DataTableCell, DataTableColumn } from '../ui/data-table-types';

	export let plugin: FridayPlugin;
	export let projectId: string;
	export let projectName: string;
	export let initialTab: 'products' | 'sales' = 'products';
	export let onChanged: () => void = () => {};

	type Tab = 'products' | 'sales';
	type OfferFilter = 'active' | 'archived' | 'all';
	type OrderStatusFilter = '' | 'needs_review' | 'pending' | 'fulfilled' | 'ended' | 'refunded' | 'disputed';

	let tab: Tab = initialTab;
	let offerFilter: OfferFilter = 'active';
	let orderStatusFilter: OrderStatusFilter = '';

	let offers: OfferRow[] = [];
	let orders: OrderRow[] = [];
	let ordersCursor: string | null = null;

	let loading = false;
	let loadingMore = false;
	let busy = false;
	let error = '';
	let selectedIds: string[] = [];
	let offersLoaded = false;
	let ordersLoaded = false;
	let loadSeq = 0;

	$: t = (key: string, params?: Record<string, string | number>) =>
		plugin.i18n?.t?.(key, params) ?? key;

	$: offerColumns = [
		{ id: 'name', label: t('ui.store_col_name') },
		{ id: 'grants', label: t('ui.store_col_grants') },
		{ id: 'prices', label: t('ui.store_col_prices') },
		{ id: 'status', label: t('ui.store_col_status'), width: '120px' },
	] as DataTableColumn[];

	$: orderColumns = [
		{ id: 'buyer', label: t('ui.store_col_buyer') },
		{ id: 'offer', label: t('ui.store_col_offer') },
		{ id: 'amount', label: t('ui.store_col_amount'), width: '90px' },
		{ id: 'status', label: t('ui.store_col_order_status'), width: '100px' },
		{ id: 'key', label: t('ui.store_col_key_status'), width: '90px' },
		{ id: 'when', label: t('ui.store_col_when'), width: '110px' },
	] as DataTableColumn[];

	$: selectedOffers = offers.filter((o) => selectedIds.includes(o.id));
	$: selectedOrders = orders.filter((o) => selectedIds.includes(o.id));
	$: selectedCount = tab === 'products' ? selectedOffers.length : selectedOrders.length;
	$: singleOrder = selectedOrders.length === 1 ? selectedOrders[0] : null;

	$: canArchive =
		tab === 'products' &&
		selectedOffers.length > 0 &&
		selectedOffers.every((o) => o.status === 'active');
	$: canSetCover = tab === 'products' && selectedOffers.length === 1;
	$: canRetrySync =
		tab === 'products' &&
		selectedOffers.length > 0 &&
		selectedOffers.some((o) => o.syncFailed);

	$: canCopyKey =
		!!singleOrder && !!singleOrder.accessKeyId && singleOrder.keyStatus !== 'revoked';
	$: canRevoke =
		!!singleOrder && !!singleOrder.accessKeyId && singleOrder.keyStatus !== 'revoked';
	$: canRestore =
		!!singleOrder &&
		singleOrder.keyStatus === 'revoked' &&
		singleOrder.status !== 'refunded';
	$: canReissue =
		!!singleOrder && (singleOrder.status === 'fulfilled' || singleOrder.status === 'ended');

	onMount(() => {
		void switchTab(initialTab);
	});

	async function switchTab(next: Tab) {
		tab = next;
		selectedIds = [];
		error = '';
		if (next === 'products') {
			if (!offersLoaded) await reloadOffers();
		} else if (!ordersLoaded) {
			await reloadOrders();
		}
	}

	async function reloadOffers() {
		const seq = ++loadSeq;
		loading = true;
		error = '';
		selectedIds = [];
		try {
			offers = await listOffers(plugin, projectId, { status: offerFilter });
			offersLoaded = true;
		} catch (e) {
			if (seq !== loadSeq) return;
			error = e instanceof Error ? e.message : String(e);
			offers = [];
		} finally {
			if (seq === loadSeq) loading = false;
		}
	}

	async function reloadOrders() {
		const seq = ++loadSeq;
		loading = true;
		error = '';
		selectedIds = [];
		ordersCursor = null;
		try {
			const page = await listOrders(plugin, projectId, {
				limit: 20,
				...(orderStatusFilter ? { status: orderStatusFilter } : {}),
			});
			if (seq !== loadSeq) return;
			orders = page.orders;
			ordersCursor = page.nextCursor;
			ordersLoaded = true;
		} catch (e) {
			if (seq !== loadSeq) return;
			error = e instanceof Error ? e.message : String(e);
			orders = [];
			ordersCursor = null;
		} finally {
			if (seq === loadSeq) loading = false;
		}
	}

	async function loadMoreOrders() {
		if (!ordersCursor || loadingMore) return;
		loadingMore = true;
		const seq = loadSeq;
		try {
			const page = await listOrders(plugin, projectId, {
				cursor: ordersCursor,
				limit: 20,
				...(orderStatusFilter ? { status: orderStatusFilter } : {}),
			});
			if (seq !== loadSeq) return;
			const seen = new Set(orders.map((o) => o.id));
			orders = [...orders, ...page.orders.filter((o) => !seen.has(o.id))];
			ordersCursor = page.nextCursor;
		} catch (e) {
			new Notice(e instanceof Error ? e.message : String(e), 5000);
		} finally {
			loadingMore = false;
		}
	}

	function onOfferFilterChange() {
		offersLoaded = false;
		void reloadOffers();
	}

	function onOrderFilterChange() {
		ordersLoaded = false;
		void reloadOrders();
	}

	function getOfferCell(row: Record<string, unknown>, columnId: string): DataTableCell {
		const o = row as unknown as OfferRow;
		if (columnId === 'name') {
			return { text: o.name, title: o.summary || o.name };
		}
		if (columnId === 'grants') {
			const text = o.grantsSummary.join(', ') || '—';
			return { text, title: text };
		}
		if (columnId === 'prices') return { text: o.pricesLabel };
		if (columnId === 'status') {
			const sell = o.sellable ? t('ui.store_sellable') : t('ui.store_not_sellable');
			return { text: `${o.status} · ${sell}` };
		}
		return { text: '—' };
	}

	function getOrderCell(row: Record<string, unknown>, columnId: string): DataTableCell {
		const o = row as unknown as OrderRow;
		if (columnId === 'buyer') {
			return {
				text: o.buyerEmail,
				title: o.buyerName ? `${o.buyerEmail} · ${o.buyerName}` : o.buyerEmail,
			};
		}
		if (columnId === 'offer') return { text: o.offerName };
		if (columnId === 'amount') return { text: o.amountLabel };
		if (columnId === 'status') {
			const key = `ui.store_order_status_${o.status}`;
			const text = t(key);
			return { text: text === key ? o.status : text };
		}
		if (columnId === 'key') {
			if (!o.keyStatus) return { text: t('ui.store_no_key') };
			const key = `ui.access_status_${o.keyStatus}`;
			const text = t(key);
			return { text: text === key ? o.keyStatus : text };
		}
		if (columnId === 'when') {
			if (!o.createdAt) return { text: '—' };
			const d = new Date(o.createdAt);
			const text = Number.isNaN(d.getTime())
				? o.createdAt
				: d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
			return { text, title: o.createdAt };
		}
		return { text: '—' };
	}

	function openCreate() {
		new CreateOfferModal(plugin.app, plugin, projectName, () => {
			offersLoaded = false;
			void reloadOffers();
			onChanged();
		}).open();
	}

	async function setCoverSelected() {
		if (!canSetCover || busy) return;
		const offer = selectedOffers[0];
		if (!offer) return;
		const picked = await pickVaultImage(plugin.app, {
			title: t('ui.sales_offer_image'),
			empty: t('ui.brand_pick_empty'),
			placeholder: t('ui.brand_pick_placeholder'),
			noMatch: t('ui.brand_pick_no_match'),
		});
		if (!picked) return;
		if (!userBrandPath(picked)) {
			new Notice(t('ui.brand_reserved_name'));
			return;
		}
		const imageUrl = offerImageUrlForApi(picked);
		if (!imageUrl) {
			new Notice(t('ui.brand_reserved_name'));
			return;
		}
		busy = true;
		try {
			await updateOfferCover(plugin, projectId, offer.id, imageUrl, picked);
			new Notice(t('ui.sales_offer_cover_updated'), 3500);
			offersLoaded = false;
			await reloadOffers();
			onChanged();
		} catch (e) {
			new Notice(e instanceof Error ? e.message : String(e), 5000);
		} finally {
			busy = false;
		}
	}

	async function archiveSelected() {
		if (!canArchive || busy) return;
		const ok = await confirmModal(plugin.app, {
			title: t('ui.store_archive_title', { count: selectedOffers.length }),
			message: t('ui.store_archive_body'),
			confirmText: t('ui.store_archive'),
			cancelText: t('ui.cancel'),
			warning: true,
		});
		if (!ok) return;
		busy = true;
		try {
			for (const o of selectedOffers) {
				await archiveOffer(plugin, projectId, o.id);
			}
			new Notice(t('ui.store_archived'), 2500);
			offersLoaded = false;
			await reloadOffers();
			onChanged();
		} catch (e) {
			new Notice(e instanceof Error ? e.message : String(e), 5000);
		} finally {
			busy = false;
		}
	}

	async function retrySyncSelected() {
		if (!canRetrySync || busy) return;
		busy = true;
		try {
			for (const o of selectedOffers.filter((x) => x.syncFailed)) {
				await syncOffer(plugin, projectId, o.id);
			}
			new Notice(t('ui.store_synced'), 2500);
			offersLoaded = false;
			await reloadOffers();
			onChanged();
		} catch (e) {
			new Notice(e instanceof Error ? e.message : String(e), 5000);
		} finally {
			busy = false;
		}
	}

	async function copyOrderKey() {
		if (!singleOrder?.accessKeyId || busy) return;
		busy = true;
		try {
			const secret = await getAccessKeySecret(plugin, projectId, singleOrder.accessKeyId);
			await navigator.clipboard.writeText(secret);
			new Notice(t('ui.store_key_copied'), 2500);
		} catch (e) {
			new Notice(e instanceof Error ? e.message : String(e), 5000);
		} finally {
			busy = false;
		}
	}

	async function afterSales(action: 'revoke' | 'restore' | 'reissue') {
		if (!singleOrder || busy) return;
		const titles = {
			revoke: t('ui.store_revoke_title'),
			restore: t('ui.store_restore_title'),
			reissue: t('ui.store_reissue_title'),
		};
		const bodies = {
			revoke: t('ui.store_revoke_body'),
			restore: t('ui.store_restore_body'),
			reissue: t('ui.store_reissue_body'),
		};
		const confirms = {
			revoke: t('ui.store_revoke'),
			restore: t('ui.store_restore'),
			reissue: t('ui.store_reissue'),
		};
		const ok = await confirmModal(plugin.app, {
			title: titles[action],
			message: bodies[action],
			confirmText: confirms[action],
			cancelText: t('ui.cancel'),
			warning: action !== 'restore',
		});
		if (!ok) return;
		busy = true;
		try {
			await runOrderAfterSales(plugin, projectId, singleOrder.id, action);
			new Notice(t(`ui.store_${action}_done`), 2500);
			ordersLoaded = false;
			await reloadOrders();
			onChanged();
		} catch (e) {
			new Notice(e instanceof Error ? e.message : String(e), 5000);
		} finally {
			busy = false;
		}
	}
</script>

<div class="mdf-data-table-wrap mdf-store-modal-view">
	<div class="mdf-data-table-toolbar">
		<div class="mdf-data-table-toolbar-meta">
			<div class="mdf-data-table-toolbar-title">{t('ui.store_modal_title')}</div>
			<div class="mdf-data-table-toolbar-sub">
				{#if loading && ((tab === 'products' && !offers.length) || (tab === 'sales' && !orders.length))}
					{t('ui.loading')}
				{:else if tab === 'products'}
					{t('ui.store_products_count', { count: offers.length })}
					{#if selectedCount > 0}
						· {t('ui.store_selected', { count: selectedCount })}
					{/if}
				{:else}
					{t('ui.store_orders_count', { count: orders.length })}
					{#if selectedCount > 0}
						· {t('ui.store_selected', { count: selectedCount })}
					{/if}
				{/if}
			</div>
		</div>
	</div>

	<div class="mdf-store-segments" role="tablist">
		<button
			type="button"
			class="mdf-store-segment"
			class:is-active={tab === 'products'}
			role="tab"
			aria-selected={tab === 'products'}
			on:click={() => void switchTab('products')}
		>
			{t('ui.store_tab_products')}
		</button>
		<button
			type="button"
			class="mdf-store-segment"
			class:is-active={tab === 'sales'}
			role="tab"
			aria-selected={tab === 'sales'}
			on:click={() => void switchTab('sales')}
		>
			{t('ui.store_tab_sales')}
		</button>
	</div>

	<div class="mdf-data-table-controls">
		<div class="mdf-data-table-controls-left">
			{#if tab === 'products'}
				<select
					class="dropdown"
					value={offerFilter}
					aria-label={t('ui.store_filter_offers')}
					on:change={(e) => {
						offerFilter = (e.currentTarget as HTMLSelectElement).value as OfferFilter;
						onOfferFilterChange();
					}}
				>
					<option value="active">{t('ui.store_filter_active')}</option>
					<option value="archived">{t('ui.store_filter_archived')}</option>
					<option value="all">{t('ui.store_filter_all')}</option>
				</select>
			{:else}
				<select
					class="dropdown"
					value={orderStatusFilter}
					aria-label={t('ui.store_filter_orders')}
					on:change={(e) => {
						orderStatusFilter = (e.currentTarget as HTMLSelectElement)
							.value as OrderStatusFilter;
						onOrderFilterChange();
					}}
				>
					<option value="">{t('ui.store_filter_all')}</option>
					<option value="needs_review">{t('ui.store_order_status_needs_review')}</option>
					<option value="pending">{t('ui.store_order_status_pending')}</option>
					<option value="fulfilled">{t('ui.store_order_status_fulfilled')}</option>
					<option value="ended">{t('ui.store_order_status_ended')}</option>
					<option value="refunded">{t('ui.store_order_status_refunded')}</option>
					<option value="disputed">{t('ui.store_order_status_disputed')}</option>
				</select>
			{/if}
		</div>
		<div class="mdf-data-table-toolbar-actions">
			{#if tab === 'products'}
				<button type="button" class="mod-cta" disabled={busy || loading} on:click={openCreate}>
					{t('ui.store_create_product')}
				</button>
				<button type="button" disabled={!canSetCover || busy} on:click={() => void setCoverSelected()}>
					{t('ui.sales_offer_set_cover')}
				</button>
				<button type="button" disabled={!canArchive || busy} on:click={() => void archiveSelected()}>
					{t('ui.store_archive')}
				</button>
				<button type="button" disabled={!canRetrySync || busy} on:click={() => void retrySyncSelected()}>
					{t('ui.store_retry_sync')}
				</button>
			{:else}
				<button type="button" disabled={!canCopyKey || busy} on:click={() => void copyOrderKey()}>
					{t('ui.store_copy_key')}
				</button>
				<button type="button" disabled={!canRevoke || busy} on:click={() => void afterSales('revoke')}>
					{t('ui.store_revoke')}
				</button>
				<button type="button" disabled={!canRestore || busy} on:click={() => void afterSales('restore')}>
					{t('ui.store_restore')}
				</button>
				<button type="button" disabled={!canReissue || busy} on:click={() => void afterSales('reissue')}>
					{t('ui.store_reissue')}
				</button>
			{/if}
		</div>
	</div>

	{#if error}
		<p class="mdf-store-error">{error}</p>
	{/if}

	{#if tab === 'products'}
		<DataTable
			columns={offerColumns}
			rows={offers}
			getRowId={(row) => String((row as OfferRow).id)}
			getCell={getOfferCell}
			selectable={true}
			{selectedIds}
			onSelectionChange={(ids) => (selectedIds = ids)}
			{loading}
			emptyText={t('ui.store_products_empty')}
			loadingText={t('ui.loading')}
		/>
	{:else}
		<DataTable
			columns={orderColumns}
			rows={orders}
			getRowId={(row) => String((row as OrderRow).id)}
			getCell={getOrderCell}
			selectable={true}
			{selectedIds}
			onSelectionChange={(ids) => (selectedIds = ids)}
			{loading}
			emptyText={t('ui.store_orders_empty')}
			loadingText={t('ui.loading')}
		/>
		{#if ordersCursor}
			<div class="mdf-data-table-footer">
				<button type="button" disabled={loadingMore} on:click={() => void loadMoreOrders()}>
					{loadingMore ? t('ui.loading') : t('ui.store_load_more')}
				</button>
			</div>
		{/if}
	{/if}
</div>

<style>
	.mdf-store-error {
		margin: 0 0 10px;
		font-size: 12px;
		color: var(--text-error);
	}
	.mdf-store-segments {
		display: inline-flex;
		padding: 3px;
		margin-bottom: 12px;
		border-radius: 10px;
		background: var(--background-modifier-border, rgba(0, 0, 0, 0.06));
		gap: 2px;
	}
	.mdf-store-segment {
		appearance: none;
		border: none;
		background: transparent;
		color: var(--text-muted, #86868b);
		font-size: 12px;
		font-weight: 600;
		padding: 6px 14px;
		border-radius: 8px;
		cursor: pointer;
		box-shadow: none;
		min-height: 0;
	}
	.mdf-store-segment.is-active {
		background: var(--background-primary, #fff);
		color: var(--text-normal, #1d1d1f);
		box-shadow: 0 1px 2px rgba(0, 0, 0, 0.06);
	}
	.mdf-store-modal-view :global(.mdf-data-table-toolbar) {
		margin-bottom: 8px;
	}
	.mdf-store-modal-view :global(.mdf-data-table-toolbar-actions) {
		margin-left: auto;
	}
	.mdf-store-modal-view :global(.mdf-data-table-controls-left .dropdown) {
		min-width: 7rem;
	}
</style>

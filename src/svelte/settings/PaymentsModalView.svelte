<script lang="ts">
	import { onMount } from 'svelte';
	import { Notice } from 'obsidian';
	import type FridayPlugin from '../../main';
	import {
		disconnectPaymentConnection,
		listPaymentConnections,
		type PaymentConnectionSummary,
	} from '../../commerce/commerce-service';
	import { providerLabel } from '../../commerce/payment-providers';
	import { AddPaymentAccountModal } from '../../settings/payments/add-payment-modal';
	import { confirmModal } from '../../settings/domains/confirm-modal';
	import { uiT } from '../../settings/domains/domain-view';
	import DataTable from '../ui/DataTable.svelte';
	import type { DataTableCell, DataTableColumn } from '../ui/data-table-types';

	export let plugin: FridayPlugin;
	export let onChanged: () => void = () => {};

	let rows: PaymentConnectionSummary[] = [];
	let loading = false;
	let busy = false;
	let selectedIds: string[] = [];
	let error = '';
	let loadSeq = 0;

	$: t = uiT(plugin);
	$: i18n = (key: string, params?: Record<string, string | number>) =>
		plugin.i18n?.t?.(key, params) ?? key;

	$: columns = [
		{ id: 'provider', label: t('payments_col_provider') },
		{ id: 'mode', label: t('payments_col_mode'), width: '90px' },
		{ id: 'status', label: t('payments_col_status'), width: '110px' },
		{ id: 'webhook', label: t('payments_col_webhook'), width: '130px' },
	] as DataTableColumn[];

	$: selected = rows.filter((r) => selectedIds.includes(r.id));
	$: selectedCount = selected.length;
	$: canDisconnect = selectedCount > 0;

	onMount(() => {
		void reload();
	});

	async function reload() {
		const seq = ++loadSeq;
		loading = true;
		error = '';
		selectedIds = [];
		try {
			const connections = await listPaymentConnections(plugin);
			if (seq !== loadSeq) return;
			if (!connections) {
				error = t('payments_load_failed');
				rows = [];
				return;
			}
			rows = connections.filter((c) => c.status !== 'disconnected');
		} catch (e) {
			if (seq !== loadSeq) return;
			error = e instanceof Error ? e.message : String(e);
			rows = [];
		} finally {
			if (seq === loadSeq) loading = false;
		}
	}

	function getCell(row: Record<string, unknown>, columnId: string): DataTableCell {
		const conn = row as unknown as PaymentConnectionSummary;
		if (columnId === 'provider') {
			const name = providerLabel(
				(key, params) => plugin.i18n?.t?.(key, params) ?? key,
				conn.provider,
			);
			const hint = conn.credentialHint ? `…${conn.credentialHint}` : '';
			return { text: name, title: [name, hint].filter(Boolean).join(' · ') };
		}
		if (columnId === 'mode') {
			if (conn.mode === 'live') return { text: t('sales_mode_live') };
			if (conn.mode === 'test') return { text: t('sales_mode_test') };
			return { text: '—' };
		}
		if (columnId === 'status') {
			const text =
				conn.status === 'active' ? t('sales_setup_connected') : conn.status || t('sales_setup_missing');
			return { text };
		}
		if (columnId === 'webhook') {
			return {
				text: conn.webhookVerified ? t('payments_webhook_ok') : t('payments_webhook_pending'),
			};
		}
		return { text: '—' };
	}

	function openAdd() {
		new AddPaymentAccountModal(plugin.app, plugin, () => {
			void reload();
			onChanged();
		}).open();
	}

	async function disconnectSelected() {
		if (busy || !canDisconnect) return;
		const ok = await confirmModal(plugin.app, {
			title: t('payments_disconnect_title'),
			message: t('payments_disconnect_body'),
			confirmText: t('payments_disconnect'),
			cancelText: t('payments_cancel'),
			warning: true,
		});
		if (!ok) return;
		busy = true;
		try {
			for (const conn of selected) {
				const result = await disconnectPaymentConnection(plugin, conn.id);
				if (result.ok === false) {
					new Notice(t('payments_action_failed', { error: result.message }), 5000);
					return;
				}
			}
			new Notice(t('payments_disconnected'), 3000);
			await reload();
			onChanged();
		} finally {
			busy = false;
		}
	}
</script>

<div class="mdf-data-table-wrap mdf-payments-modal-view">
	<div class="mdf-data-table-toolbar">
		<div class="mdf-data-table-toolbar-meta">
			<div class="mdf-data-table-toolbar-title">{t('payments_heading')}</div>
			<div class="mdf-data-table-toolbar-sub">
				{#if loading && rows.length === 0}
					{i18n('ui.loading')}
				{:else}
					{t('payments_list_count', { count: rows.length })}
					{#if selectedCount > 0}
						· {t('payments_list_selected', { count: selectedCount })}
					{/if}
				{/if}
			</div>
		</div>
	</div>
	<div class="mdf-data-table-controls">
		<div class="mdf-data-table-controls-left"></div>
		<div class="mdf-data-table-toolbar-actions">
			<button type="button" class="mod-cta" disabled={busy || loading} on:click={openAdd}>
				{t('payments_add')}
			</button>
			<button
				type="button"
				class="mod-warning"
				disabled={!canDisconnect || busy}
				on:click={() => void disconnectSelected()}
			>
				{t('payments_disconnect')}
			</button>
		</div>
	</div>

	{#if error}
		<p class="mdf-settings-modal-error">{error}</p>
	{/if}

	<DataTable
		{columns}
		{rows}
		getRowId={(row) => String((row as PaymentConnectionSummary).id)}
		{getCell}
		selectable={true}
		{selectedIds}
		onSelectionChange={(ids) => (selectedIds = ids)}
		{loading}
		emptyText={t('payments_empty')}
		loadingText={i18n('ui.loading')}
	/>
</div>

<style>
	.mdf-settings-modal-error {
		margin: 0 0 10px;
		font-size: 12px;
		color: var(--text-error);
	}
	.mdf-payments-modal-view :global(.mdf-data-table-toolbar) {
		margin-bottom: 8px;
	}
	.mdf-payments-modal-view :global(.mdf-data-table-toolbar-actions) {
		max-width: 100%;
		margin-left: auto;
	}
</style>

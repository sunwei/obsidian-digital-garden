<script lang="ts">
	import { onMount } from 'svelte';
	import { Notice } from 'obsidian';
	import type { ObsidianDnsCredentialSummary } from '@mdfriday/core';
	import type FridayPlugin from '../../main';
	import { AddCredentialModal } from '../../settings/domains/add-credential-modal';
	import { confirmModal } from '../../settings/domains/confirm-modal';
	import { providerLabel } from '../../settings/domains/credential-form';
	import { uiT } from '../../settings/domains/domain-view';
	import DataTable from '../ui/DataTable.svelte';
	import type { DataTableCell, DataTableColumn } from '../ui/data-table-types';

	export let plugin: FridayPlugin;
	export let onChanged: () => void = () => {};

	let rows: ObsidianDnsCredentialSummary[] = [];
	let loading = false;
	let busy = false;
	let selectedIds: string[] = [];
	let error = '';
	let loadSeq = 0;

	$: t = uiT(plugin);
	$: i18n = (key: string, params?: Record<string, string | number>) =>
		plugin.i18n?.t?.(key, params) ?? key;

	$: columns = [
		{ id: 'label', label: t('domains_credentials_col_label') },
		{ id: 'provider', label: t('domains_credentials_col_provider'), width: '140px' },
		{ id: 'created', label: t('domains_credentials_col_created'), width: '120px' },
	] as DataTableColumn[];

	$: selected = rows.filter((r) => selectedIds.includes(r.id));
	$: selectedCount = selected.length;
	$: canDelete = selectedCount > 0;

	onMount(() => {
		void reload();
	});

	async function reload() {
		const seq = ++loadSeq;
		const service = plugin.foundryCustomDomainService;
		if (!service) {
			error = t('domains_action_failed', { error: 'unavailable' });
			rows = [];
			return;
		}
		loading = true;
		error = '';
		selectedIds = [];
		try {
			const res = await service.listCredentials();
			if (seq !== loadSeq) return;
			rows = res.success && res.data ? res.data : [];
			if (!res.success && res.error) {
				error = t('domains_action_failed', { error: res.error });
			}
		} catch (e) {
			if (seq !== loadSeq) return;
			error = e instanceof Error ? e.message : String(e);
			rows = [];
		} finally {
			if (seq === loadSeq) loading = false;
		}
	}

	function getCell(row: Record<string, unknown>, columnId: string): DataTableCell {
		const item = row as unknown as ObsidianDnsCredentialSummary;
		if (columnId === 'label') {
			const text = item.label || providerLabel(t, item.provider);
			return { text, title: item.id };
		}
		if (columnId === 'provider') {
			return { text: providerLabel(t, item.provider) };
		}
		if (columnId === 'created') {
			const d = new Date(item.createdAt);
			const text = Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString();
			return { text, title: String(item.createdAt) };
		}
		return { text: '—' };
	}

	function openAdd() {
		new AddCredentialModal(plugin.app, plugin, () => {
			void reload();
			onChanged();
		}).open();
	}

	async function deleteSelected() {
		if (busy || !canDelete) return;
		busy = true;
		try {
			const service = plugin.foundryCustomDomainService;
			if (!service) return;
			for (const item of selected) {
				const name = item.label || providerLabel(t, item.provider);
				const ok = await confirmModal(plugin.app, {
					title: t('domains_credentials_delete_title', { label: name }),
					message: t('domains_credentials_delete_desc'),
					confirmText: t('domains_credentials_delete'),
					cancelText: t('domains_cancel'),
					warning: true,
				});
				if (!ok) continue;
				const res = await service.removeCredential(item.id);
				if (!res.success) {
					new Notice(t('domains_action_failed', { error: res.error || 'unknown' }), 5000);
					return;
				}
				new Notice(t('domains_credentials_deleted'), 3000);
			}
			await reload();
			onChanged();
		} finally {
			busy = false;
		}
	}
</script>

<div class="mdf-data-table-wrap mdf-credentials-modal-view">
	<div class="mdf-data-table-toolbar">
		<div class="mdf-data-table-toolbar-meta">
			<div class="mdf-data-table-toolbar-title">{t('domains_credentials_heading')}</div>
			<div class="mdf-data-table-toolbar-sub">
				{#if loading && rows.length === 0}
					{i18n('ui.loading')}
				{:else}
					{t('domains_credentials_list_count', { count: rows.length })}
					{#if selectedCount > 0}
						· {t('domains_credentials_list_selected', { count: selectedCount })}
					{/if}
				{/if}
			</div>
		</div>
	</div>
	<div class="mdf-data-table-controls">
		<div class="mdf-data-table-controls-left"></div>
		<div class="mdf-data-table-toolbar-actions">
			<button type="button" class="mod-cta" disabled={busy || loading} on:click={openAdd}>
				{t('domains_credentials_add')}
			</button>
			<button
				type="button"
				class="mod-warning"
				disabled={!canDelete || busy}
				on:click={() => void deleteSelected()}
			>
				{t('domains_credentials_delete')}
			</button>
		</div>
	</div>

	{#if error}
		<p class="mdf-settings-modal-error">{error}</p>
	{/if}

	<DataTable
		{columns}
		{rows}
		getRowId={(row) => String((row as ObsidianDnsCredentialSummary).id)}
		{getCell}
		selectable={true}
		{selectedIds}
		onSelectionChange={(ids) => (selectedIds = ids)}
		{loading}
		emptyText={t('domains_credentials_empty')}
		loadingText={i18n('ui.loading')}
	/>
</div>

<style>
	.mdf-settings-modal-error {
		margin: 0 0 10px;
		font-size: 12px;
		color: var(--text-error);
	}
	.mdf-credentials-modal-view :global(.mdf-data-table-toolbar) {
		margin-bottom: 8px;
	}
	.mdf-credentials-modal-view :global(.mdf-data-table-toolbar-actions) {
		max-width: 100%;
		margin-left: auto;
	}
</style>

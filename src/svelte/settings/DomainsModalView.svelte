<script lang="ts">
	import { onMount } from 'svelte';
	import { Notice } from 'obsidian';
	import type { ObsidianCustomDomain } from '@mdfriday/core';
	import type FridayPlugin from '../../main';
	import { AddDomainModal } from '../../settings/domains/add-domain-modal';
	import { confirmModal } from '../../settings/domains/confirm-modal';
	import {
		domainStatusLine,
		notifyDomainsChanged,
		uiT,
		type UiT,
	} from '../../settings/domains/domain-view';
	import DataTable from '../ui/DataTable.svelte';
	import type { DataTableCell, DataTableColumn } from '../ui/data-table-types';

	export let plugin: FridayPlugin;
	export let onChanged: () => void = () => {};

	let rows: ObsidianCustomDomain[] = [];
	let loading = false;
	let busy = false;
	let selectedIds: string[] = [];
	let error = '';
	let quotaFull = false;
	let loadSeq = 0;

	$: t = uiT(plugin);
	$: i18n = (key: string, params?: Record<string, string | number>) =>
		plugin.i18n?.t?.(key, params) ?? key;

	$: columns = [
		{ id: 'hostname', label: t('domains_col_hostname') },
		{ id: 'status', label: t('domains_col_status') },
		{ id: 'site', label: t('domains_col_site'), width: '140px' },
	] as DataTableColumn[];

	$: selected = rows.filter((r) => selectedIds.includes(r.id));
	$: selectedCount = selected.length;
	$: single = selectedCount === 1 ? selected[0] : null;
	$: canContinue = !!single && !single.usable && single.status !== 'paused';
	$: canRefresh = selectedCount === 1;
	$: canDetach = selectedCount > 0 && selected.every((d) => !!d.boundProject);
	$: canDelete = selectedCount > 0;

	onMount(() => {
		void reload();
	});

	async function reload() {
		const seq = ++loadSeq;
		const service = plugin.foundryCustomDomainService;
		if (!service) {
			error = t('domains_load_failed', { error: 'unavailable' });
			rows = [];
			return;
		}
		loading = true;
		error = '';
		selectedIds = [];
		try {
			plugin.syncCloudflareSession();
			const res = await service.list();
			if (seq !== loadSeq) return;
			if (!res.success || !res.data) {
				if (res.code === 'unauthenticated') {
					rows = [];
					quotaFull = false;
					return;
				}
				error = t('domains_load_failed', { error: res.error || 'unknown' });
				rows = [];
				return;
			}
			rows = res.data.filter((d) => d.status !== 'removed');
			const max = plugin.settings.mdfQuotaMaxCustomDomains;
			quotaFull = typeof max === 'number' && rows.length >= max;
		} catch (e) {
			if (seq !== loadSeq) return;
			error = e instanceof Error ? e.message : String(e);
			rows = [];
		} finally {
			if (seq === loadSeq) loading = false;
		}
	}

	function getCell(row: Record<string, unknown>, columnId: string): DataTableCell {
		const d = row as unknown as ObsidianCustomDomain;
		if (columnId === 'hostname') return { text: d.hostname, title: d.id };
		if (columnId === 'status') {
			const text = domainStatusLine(t, d);
			return { text, title: text };
		}
		if (columnId === 'site') {
			const title = d.boundProject?.title || '';
			return { text: title || t('domains_unbound') };
		}
		return { text: '—' };
	}

	function openAdd(resume?: ObsidianCustomDomain) {
		new AddDomainModal(plugin.app, plugin, {
			resume,
			onChanged: () => {
				void reload();
				onChanged();
			},
		}).open();
	}

	function continueSetup() {
		if (!single || !canContinue) return;
		openAdd(single);
	}

	async function refreshSelected() {
		if (!single || busy) return;
		const service = plugin.foundryCustomDomainService;
		if (!service) return;
		busy = true;
		try {
			plugin.syncCloudflareSession();
			const res = await service.refresh(single.id);
			if (!res.success) {
				new Notice(t('domains_action_failed', { error: res.error || 'unknown' }), 5000);
				return;
			}
			new Notice(t('domains_refresh_done', { host: single.hostname }), 2500);
			await reload();
			onChanged();
			notifyDomainsChanged(plugin);
		} finally {
			busy = false;
		}
	}

	function consequence(tt: UiT, domain: ObsidianCustomDomain): string {
		const title = domain.boundProject?.title ?? '';
		const siblings = rows.filter((d) => d.projectId === domain.projectId && d.id !== domain.id);
		if (siblings.length === 0) return tt('domains_detach_last', { host: domain.hostname, title });
		if (domain.isPrimary) return tt('domains_detach_primary', { host: domain.hostname, title });
		return tt('domains_detach_other', { host: domain.hostname, title });
	}

	async function detachSelected() {
		if (busy || !canDetach) return;
		busy = true;
		try {
			const service = plugin.foundryCustomDomainService;
			if (!service) return;
			for (const domain of selected) {
				const ok = await confirmModal(plugin.app, {
					title: t('domains_detach_title', { host: domain.hostname }),
					message: consequence(t, domain),
					confirmText: t('domains_detach'),
					cancelText: t('domains_cancel'),
					warning: true,
				});
				if (!ok) continue;
				plugin.syncCloudflareSession();
				const res = await service.detach(domain.id);
				if (!res.success) {
					new Notice(t('domains_action_failed', { error: res.error || 'unknown' }), 5000);
					return;
				}
				new Notice(t('domains_detach_done', { host: domain.hostname }), 4000);
			}
			await reload();
			onChanged();
			notifyDomainsChanged(plugin);
		} finally {
			busy = false;
		}
	}

	async function deleteSelected() {
		if (busy || !canDelete) return;
		busy = true;
		try {
			const service = plugin.foundryCustomDomainService;
			if (!service) return;
			for (const domain of selected) {
				const ok = await confirmModal(plugin.app, {
					title: t('domains_delete_title', { host: domain.hostname }),
					message: domain.boundProject
						? consequence(t, domain)
						: t('domains_delete_unbound', { host: domain.hostname }),
					confirmText: t('domains_delete'),
					cancelText: t('domains_cancel'),
					warning: true,
				});
				if (!ok) continue;
				plugin.syncCloudflareSession();
				const res = await service.remove(domain.id);
				if (!res.success) {
					new Notice(t('domains_action_failed', { error: res.error || 'unknown' }), 5000);
					return;
				}
				new Notice(t('domains_delete_done', { host: domain.hostname }), 4000);
			}
			await reload();
			onChanged();
			notifyDomainsChanged(plugin);
		} finally {
			busy = false;
		}
	}
</script>

<div class="mdf-data-table-wrap mdf-domains-modal-view">
	<div class="mdf-data-table-toolbar">
		<div class="mdf-data-table-toolbar-meta">
			<div class="mdf-data-table-toolbar-title">{t('domains_heading')}</div>
			<div class="mdf-data-table-toolbar-sub">
				{#if loading && rows.length === 0}
					{i18n('ui.loading')}
				{:else}
					{t('domains_list_count', { count: rows.length })}
					{#if selectedCount > 0}
						· {t('domains_list_selected', { count: selectedCount })}
					{/if}
				{/if}
			</div>
		</div>
	</div>
	<div class="mdf-data-table-controls">
		<div class="mdf-data-table-controls-left"></div>
		<div class="mdf-data-table-toolbar-actions">
			<button
				type="button"
				class="mod-cta"
				disabled={busy || loading || quotaFull}
				on:click={() => openAdd()}
			>
				{t('domains_add')}
			</button>
			<button type="button" disabled={!canContinue || busy} on:click={continueSetup}>
				{t('domains_continue')}
			</button>
			<button type="button" disabled={!canRefresh || busy} on:click={() => void refreshSelected()}>
				{t('domains_refresh')}
			</button>
			<button type="button" disabled={!canDetach || busy} on:click={() => void detachSelected()}>
				{t('domains_detach')}
			</button>
			<button
				type="button"
				class="mod-warning"
				disabled={!canDelete || busy}
				on:click={() => void deleteSelected()}
			>
				{t('domains_delete')}
			</button>
		</div>
	</div>

	{#if error}
		<p class="mdf-settings-modal-error">{error}</p>
	{/if}

	<DataTable
		{columns}
		{rows}
		getRowId={(row) => String((row as ObsidianCustomDomain).id)}
		{getCell}
		selectable={true}
		{selectedIds}
		onSelectionChange={(ids) => (selectedIds = ids)}
		{loading}
		emptyText={t('domains_empty')}
		loadingText={i18n('ui.loading')}
	/>
</div>

<style>
	.mdf-settings-modal-error {
		margin: 0 0 10px;
		font-size: 12px;
		color: var(--text-error);
	}
	.mdf-domains-modal-view :global(.mdf-data-table-toolbar) {
		margin-bottom: 8px;
	}
	.mdf-domains-modal-view :global(.mdf-data-table-toolbar-actions) {
		max-width: 100%;
		margin-left: auto;
	}
</style>

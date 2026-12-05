<script lang="ts">
	import { onMount } from 'svelte';
	import { Notice } from 'obsidian';
	import type { ObsidianRemoteProjectInfo } from '@mdfriday/core';
	import type FridayPlugin from '../../main';
	import { confirmModal } from '../../settings/domains/confirm-modal';
	import {
		canUseCustomDomains,
		notifyDomainsChanged,
		uiT,
	} from '../../settings/domains/domain-view';
	import { isGardenSettingsProject } from '../../settings/projects/project-list-filter';
	import DataTable from '../ui/DataTable.svelte';
	import type { DataTableCell, DataTableColumn } from '../ui/data-table-types';

	export let plugin: FridayPlugin;
	export let onChanged: () => void = () => {};

	const OFFLINE_STATUSES = new Set(['unpublished', 'draft', 'deleted']);

	let rows: ObsidianRemoteProjectInfo[] = [];
	let domainCount = new Map<string, number>();
	let domainsKnown = false;
	let loading = false;
	let busy = false;
	let selectedIds: string[] = [];
	let error = '';
	let loadSeq = 0;

	$: t = uiT(plugin);
	$: i18n = (key: string, params?: Record<string, string | number>) =>
		plugin.i18n?.t?.(key, params) ?? key;

	$: columns = [
		{ id: 'title', label: t('projects_col_title') },
		{ id: 'mode', label: t('projects_col_mode'), width: '110px' },
		{ id: 'url', label: t('projects_col_url') },
		{ id: 'domains', label: t('projects_col_domains'), width: '100px' },
	] as DataTableColumn[];

	$: selected = rows.filter((r) => selectedIds.includes(r.id));
	$: selectedCount = selected.length;
	$: single = selectedCount === 1 ? selected[0] : null;
	$: canOpen = !!single?.publicUrl;
	$: canCopy = !!single?.publicUrl;
	$: canUnpublish =
		selectedCount > 0 &&
		selected.every((p) => !p.status || !OFFLINE_STATUSES.has(p.status));

	onMount(() => {
		void reload();
	});

	async function reload() {
		const seq = ++loadSeq;
		const projects = plugin.foundryRemoteProjectService;
		if (!projects) {
			error = t('projects_load_failed', { error: 'unavailable' });
			rows = [];
			return;
		}
		loading = true;
		error = '';
		selectedIds = [];
		try {
			plugin.syncCloudflareSession();
			const res = await projects.list();
			if (seq !== loadSeq) return;
			if (!res.success || !res.data) {
				error =
					res.code === 'unauthenticated'
						? t('projects_empty')
						: t('projects_load_failed', { error: res.error || 'unknown' });
				rows = [];
				return;
			}
			const vaultWorkspaceId = plugin.getWorkspaceId();
			rows = res.data.filter((p) => isGardenSettingsProject(p, vaultWorkspaceId));

			domainCount = new Map();
			domainsKnown = false;
			if (canUseCustomDomains(plugin) && plugin.foundryCustomDomainService) {
				const domains = await plugin.foundryCustomDomainService.list();
				if (seq !== loadSeq) return;
				if (domains.success && domains.data) {
					domainsKnown = true;
					for (const d of domains.data) {
						if (d.status === 'removed' || !d.projectId) continue;
						domainCount.set(d.projectId, (domainCount.get(d.projectId) ?? 0) + 1);
					}
				}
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
		const p = row as unknown as ObsidianRemoteProjectInfo;
		if (columnId === 'title') {
			const text = p.title || p.siteId || p.id;
			return { text, title: p.id };
		}
		if (columnId === 'mode') {
			const custom = p.hostingMode === 'custom';
			return { text: custom ? t('projects_mode_custom') : t('projects_mode_share') };
		}
		if (columnId === 'url') {
			const url = p.publicUrl || '';
			return url
				? { text: url, title: url, href: url }
				: { text: '—' };
		}
		if (columnId === 'domains') {
			if (!domainsKnown) return { text: '—' };
			const n = domainCount.get(p.id) ?? 0;
			if (n > 0) return { text: t('projects_domain_count', { count: n }) };
			if (p.hostingMode === 'custom') return { text: t('projects_needs_republish') };
			return { text: '—' };
		}
		return { text: '—' };
	}

	function openSite() {
		const url = single?.publicUrl;
		if (url) window.open(url, '_blank');
	}

	async function copyUrl() {
		const url = single?.publicUrl;
		if (!url) return;
		await navigator.clipboard.writeText(url);
		new Notice(t('projects_url_copied'), 2000);
	}

	async function unpublishSelected() {
		if (busy || !canUnpublish) return;
		const titles = selected.map((p) => p.title || p.siteId || p.id);
		const ok = await confirmModal(plugin.app, {
			title:
				selectedCount === 1
					? t('projects_unpublish_title', { title: titles[0] })
					: t('projects_unpublish_multi_title', { count: selectedCount }),
			message: t('projects_unpublish_confirm'),
			confirmText: t('projects_unpublish'),
			cancelText: t('domains_cancel'),
			warning: true,
		});
		if (!ok) return;
		const projects = plugin.foundryRemoteProjectService;
		if (!projects) return;
		busy = true;
		try {
			plugin.syncCloudflareSession();
			for (const project of selected) {
				const res = await projects.unpublish(project.id);
				if (!res.success) {
					new Notice(t('projects_action_failed', { error: res.error || 'unknown' }), 5000);
					return;
				}
			}
			new Notice(
				selectedCount === 1
					? t('projects_unpublish_done', { title: titles[0] })
					: t('projects_unpublish_multi_done', { count: selectedCount }),
				4000,
			);
			await reload();
			onChanged();
			notifyDomainsChanged(plugin);
		} finally {
			busy = false;
		}
	}
</script>

<div class="mdf-data-table-wrap mdf-projects-modal-view">
	<div class="mdf-data-table-toolbar">
		<div class="mdf-data-table-toolbar-meta">
			<div class="mdf-data-table-toolbar-title">{t('projects_heading')}</div>
			<div class="mdf-data-table-toolbar-sub">
				{#if loading && rows.length === 0}
					{i18n('ui.loading')}
				{:else}
					{t('projects_list_count', { count: rows.length })}
					{#if selectedCount > 0}
						· {t('projects_list_selected', { count: selectedCount })}
					{/if}
				{/if}
			</div>
		</div>
	</div>
	<div class="mdf-data-table-controls">
		<div class="mdf-data-table-controls-left"></div>
		<div class="mdf-data-table-toolbar-actions">
			<button type="button" disabled={busy || loading} on:click={() => void reload()}>
				{t('projects_refresh')}
			</button>
			<button type="button" disabled={!canOpen || busy} on:click={openSite}>
				{t('projects_open')}
			</button>
			<button type="button" disabled={!canCopy || busy} on:click={() => void copyUrl()}>
				{t('projects_copy_url')}
			</button>
			<button
				type="button"
				class="mod-warning"
				disabled={!canUnpublish || busy}
				on:click={() => void unpublishSelected()}
			>
				{t('projects_unpublish')}
			</button>
		</div>
	</div>

	{#if error}
		<p class="mdf-settings-modal-error">{error}</p>
	{/if}

	<DataTable
		{columns}
		{rows}
		getRowId={(row) => String((row as ObsidianRemoteProjectInfo).id)}
		{getCell}
		selectable={true}
		{selectedIds}
		onSelectionChange={(ids) => (selectedIds = ids)}
		{loading}
		emptyText={t('projects_empty')}
		loadingText={i18n('ui.loading')}
	/>
</div>

<style>
	.mdf-settings-modal-error {
		margin: 0 0 10px;
		font-size: 12px;
		color: var(--text-error);
	}
	.mdf-projects-modal-view :global(.mdf-data-table-toolbar) {
		margin-bottom: 8px;
	}
	.mdf-projects-modal-view :global(.mdf-data-table-toolbar-actions) {
		max-width: 100%;
		margin-left: auto;
	}
</style>

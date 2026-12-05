<script lang="ts">
	import { onMount } from 'svelte';
	import { Menu, Notice } from 'obsidian';
	import type FridayPlugin from '../../main';
	import { confirmModal } from '../../settings/domains/confirm-modal';
	import {
		deleteSubscriber,
		exportSubscribers,
		listSubscribers,
		type ExportFormat,
		type SubscriberRecord,
	} from '../../subscribe/subscribe-service';
	import DataTable from '../ui/DataTable.svelte';
	import type { DataTableCell, DataTableColumn } from '../ui/data-table-types';

	export let plugin: FridayPlugin;
	export let projectId: string;
	export let localSourcePath: string | null = null;
	export let onChanged: () => void = () => {};

	const PAGE_SIZE = 50;

	let rows: SubscriberRecord[] = [];
	let total: number | undefined;
	let nextCursor: string | null = null;
	let loading = false;
	let loadingMore = false;
	let exporting = false;
	let deleting = false;
	let selectedIds: string[] = [];
	let error = '';
	let loadSeq = 0;

	$: t = (key: string, params?: Record<string, string | number>) =>
		plugin.i18n?.t?.(key, params) ?? key;

	$: columns = [
		{ id: 'email', label: t('ui.subscribe_md_col_email') },
		{ id: 'date', label: t('ui.subscribe_md_col_date'), width: '110px' },
		{ id: 'article', label: t('ui.subscribe_md_col_article') },
	] as DataTableColumn[];

	$: displayTotal = total ?? rows.length;
	$: selectedCount = selectedIds.length;

	onMount(() => {
		void reload();
	});

	async function reload() {
		const seq = ++loadSeq;
		loading = true;
		error = '';
		selectedIds = [];
		try {
			const page = await listSubscribers(plugin, projectId, { limit: PAGE_SIZE });
			if (seq !== loadSeq) return;
			rows = page.subscribers;
			total = page.total;
			nextCursor = page.nextCursor;
		} catch (e) {
			if (seq !== loadSeq) return;
			error = e instanceof Error ? e.message : String(e);
			rows = [];
			total = undefined;
			nextCursor = null;
		} finally {
			if (seq === loadSeq) loading = false;
		}
	}

	async function loadMore() {
		if (!nextCursor || loadingMore) return;
		loadingMore = true;
		const seq = loadSeq;
		try {
			const page = await listSubscribers(plugin, projectId, {
				cursor: nextCursor,
				limit: PAGE_SIZE,
			});
			if (seq !== loadSeq) return;
			const seen = new Set(rows.map((r) => r.id));
			rows = [...rows, ...page.subscribers.filter((r) => !seen.has(r.id))];
			if (typeof page.total === 'number') total = page.total;
			nextCursor = page.nextCursor;
		} catch (e) {
			new Notice(
				t('ui.subscribe_list_failed', {
					error: e instanceof Error ? e.message : String(e),
				}),
			);
		} finally {
			loadingMore = false;
		}
	}

	function getCell(row: Record<string, unknown>, columnId: string): DataTableCell {
		const r = row as unknown as SubscriberRecord;
		if (columnId === 'email') {
			const tip = [
				r.referrerHost || t('ui.subscribe_referrer_direct'),
				r.country || '',
			]
				.filter(Boolean)
				.join(' · ');
			return { text: r.email, title: tip || r.email };
		}
		if (columnId === 'date') {
			const raw = r.createdAt || '';
			const d = raw ? new Date(raw) : null;
			const text =
				d && !Number.isNaN(d.getTime())
					? d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })
					: raw || '—';
			return { text, title: raw || text };
		}
		if (columnId === 'article') {
			const page = r.page;
			const label = page?.title || page?.path || page?.url || '—';
			const href = page?.url || undefined;
			return { text: label, title: page?.path || page?.url || label, href };
		}
		return { text: '—' };
	}

	async function runExport(format: ExportFormat) {
		if (exporting) return;
		exporting = true;
		try {
			await exportSubscribers(plugin, {
				projectId,
				format,
				localSourcePath,
			});
		} finally {
			exporting = false;
		}
	}

	function openExportMenu(e: MouseEvent) {
		const menu = new Menu();
		menu.addItem((i) =>
			i
				.setTitle(t('ui.subscribe_export_csv'))
				.setIcon('table')
				.onClick(() => void runExport('csv')),
		);
		menu.addItem((i) =>
			i
				.setTitle(t('ui.subscribe_export_md'))
				.setIcon('file-text')
				.onClick(() => void runExport('md')),
		);
		menu.showAtMouseEvent(e);
	}

	async function deleteSelected() {
		if (selectedIds.length === 0 || deleting) return;
		const count = selectedIds.length;
		const ok = await confirmModal(plugin.app, {
			title: t('ui.subscribe_delete_title', { count }),
			message: t('ui.subscribe_delete_body', { count }),
			confirmText: t('ui.subscribe_delete_confirm'),
			cancelText: t('ui.cancel'),
			warning: true,
		});
		if (!ok) return;

		deleting = true;
		let failed = 0;
		const remaining = new Set(selectedIds);
		try {
			for (const id of selectedIds) {
				const r = await deleteSubscriber(plugin, projectId, id);
				if (r.ok) remaining.delete(id);
				else failed += 1;
			}
			rows = rows.filter((r) => !selectedIds.includes(r.id) || remaining.has(r.id));
			selectedIds = [...remaining];
			if (typeof total === 'number') {
				total = Math.max(0, total - (count - remaining.size));
			}
			onChanged();
			if (failed > 0) {
				new Notice(t('ui.subscribe_delete_partial', { failed, ok: count - failed }), 5000);
			} else {
				new Notice(t('ui.subscribe_delete_done', { count: count - remaining.size }), 3000);
			}
		} finally {
			deleting = false;
		}
	}
</script>

<div class="mdf-data-table-wrap mdf-subscribers-modal-view">
	<div class="mdf-data-table-toolbar">
		<div class="mdf-data-table-toolbar-meta">
			<div class="mdf-data-table-toolbar-title">{t('ui.subscribe_list_title')}</div>
			<div class="mdf-data-table-toolbar-sub">
				{#if loading && rows.length === 0}
					{t('ui.loading')}
				{:else}
					{t('ui.subscribe_list_count', { count: displayTotal })}
					{#if selectedCount > 0}
						· {t('ui.subscribe_list_selected', { count: selectedCount })}
					{/if}
				{/if}
			</div>
		</div>
		<div class="mdf-data-table-toolbar-actions">
			<button
				type="button"
				class="mod-cta"
				disabled={exporting || loading}
				on:click={openExportMenu}
			>
				{t('ui.subscribe_export')}
			</button>
			<button
				type="button"
				class="mod-warning"
				disabled={selectedCount === 0 || deleting || loading}
				on:click={() => void deleteSelected()}
			>
				{t('ui.subscribe_delete')}
			</button>
		</div>
	</div>

	{#if error}
		<p class="mdf-subscribers-error">{error}</p>
	{/if}

	<DataTable
		{columns}
		rows={rows}
		getRowId={(row) => String((row as SubscriberRecord).id)}
		{getCell}
		selectable={true}
		{selectedIds}
		onSelectionChange={(ids) => (selectedIds = ids)}
		{loading}
		emptyText={t('ui.subscribe_md_empty')}
		loadingText={t('ui.loading')}
	/>

	{#if nextCursor}
		<div class="mdf-data-table-footer">
			<button type="button" disabled={loadingMore} on:click={() => void loadMore()}>
				{loadingMore ? t('ui.loading') : t('ui.subscribe_load_more')}
			</button>
		</div>
	{/if}
</div>

<style>
	.mdf-subscribers-error {
		margin: 0 0 10px;
		font-size: 12px;
		color: var(--text-error);
	}
</style>

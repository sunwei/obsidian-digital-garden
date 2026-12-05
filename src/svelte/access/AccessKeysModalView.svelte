<script lang="ts">
	import { onMount } from 'svelte';
	import { Notice } from 'obsidian';
	import type FridayPlugin from '../../main';
	import { AccessKeyFormModal } from '../../access/access-key-form-modal';
	import {
		getAccessKeySecret,
		listAccessKeys,
		listScopes,
		patchAccessKey,
		reissueAccessKey,
		revokeAccessKey,
		type AccessKeyRow,
		type ScopeListItem,
	} from '../../access/access-service';
	import { showAccessSecretOnce } from '../../access/show-access-secret';
	import { confirmModal } from '../../settings/domains/confirm-modal';
	import DataTable from '../ui/DataTable.svelte';
	import type { DataTableCell, DataTableColumn } from '../ui/data-table-types';

	export let plugin: FridayPlugin;
	export let projectId: string;
	export let projectName: string;
	export let onChanged: () => void = () => {};

	type StatusFilter = 'all' | 'active' | 'paused' | 'revoked';

	let rows: AccessKeyRow[] = [];
	let scopes: ScopeListItem[] = [];
	let loading = false;
	let busy = false;
	let selectedIds: string[] = [];
	let error = '';
	let statusFilter: StatusFilter = 'all';
	let loadSeq = 0;

	$: t = (key: string, params?: Record<string, string | number>) =>
		plugin.i18n?.t?.(key, params) ?? key;

	$: columns = [
		{ id: 'label', label: t('ui.access_col_label') },
		{ id: 'grants', label: t('ui.access_col_grants') },
		{ id: 'status', label: t('ui.access_col_status'), width: '90px' },
		{ id: 'expires', label: t('ui.access_col_expires'), width: '110px' },
	] as DataTableColumn[];

	$: filteredRows =
		statusFilter === 'all' ? rows : rows.filter((r) => r.status === statusFilter);

	$: selected = filteredRows.filter((r) => selectedIds.includes(r.id));
	$: selectedCount = selected.length;
	$: single = selectedCount === 1 ? selected[0] : null;

	$: canCopy = !!single && single.status !== 'revoked';
	$: canEditGrants =
		!!single && single.status !== 'revoked' && single.kind !== 'shared';
	$: canPause = selectedCount > 0 && selected.every((r) => r.status === 'active');
	$: canResume = selectedCount > 0 && selected.every((r) => r.status === 'paused');
	$: canExtend = selectedCount > 0 && selected.every((r) => r.status !== 'revoked');
	$: canReissue = !!single && single.status !== 'revoked';
	$: canRevoke = selectedCount > 0 && selected.every((r) => r.status !== 'revoked');

	onMount(() => {
		void reload();
	});

	async function reload() {
		const seq = ++loadSeq;
		loading = true;
		error = '';
		selectedIds = [];
		try {
			const [keys, catalog] = await Promise.all([
				listAccessKeys(plugin, projectId),
				listScopes(plugin, projectName),
			]);
			if (seq !== loadSeq) return;
			rows = keys;
			scopes = catalog?.scopes ?? [];
		} catch (e) {
			if (seq !== loadSeq) return;
			error = e instanceof Error ? e.message : String(e);
			rows = [];
		} finally {
			if (seq === loadSeq) loading = false;
		}
	}

	function getCell(row: Record<string, unknown>, columnId: string): DataTableCell {
		const k = row as unknown as AccessKeyRow;
		if (columnId === 'label') {
			const bits = [k.label];
			if (k.kind === 'shared') bits.push(`(${t('ui.access_kind_shared')})`);
			if (k.source && k.source !== 'manual') bits.push(`[${k.source}]`);
			const hint = k.secretHint ? `…${k.secretHint}` : '';
			return {
				text: bits.join(' '),
				title: [k.note, hint].filter(Boolean).join(' · ') || k.label,
			};
		}
		if (columnId === 'grants') {
			const text = (k.grantsSummary || []).join(', ') || '—';
			return { text, title: text };
		}
		if (columnId === 'status') {
			const key = `ui.access_status_${k.status}`;
			const text = t(key);
			return { text: text === key ? k.status : text };
		}
		if (columnId === 'expires') {
			if (!k.expiresAt) return { text: t('ui.access_never_expires') };
			const d = new Date(k.expiresAt);
			const text = Number.isNaN(d.getTime())
				? '—'
				: d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
			return { text, title: String(k.expiresAt) };
		}
		return { text: '—' };
	}

	function openCreate() {
		if (!scopes.length) {
			new Notice(t('ui.access_need_scope_first'), 5000);
			return;
		}
		new AccessKeyFormModal(plugin.app, plugin, {
			mode: 'create',
			projectId,
			scopes,
			onDone: () => {
				void reload();
				onChanged();
			},
		}).open();
	}

	function openEditGrants() {
		if (!single || !canEditGrants) return;
		new AccessKeyFormModal(plugin.app, plugin, {
			mode: 'edit-grants',
			projectId,
			scopes,
			key: single,
			initialScopes: single.grants.map((g) => g.scope),
			onDone: () => {
				void reload();
				onChanged();
			},
		}).open();
	}

	async function copySecret() {
		if (!single || busy) return;
		busy = true;
		try {
			const secret = await getAccessKeySecret(plugin, projectId, single.id);
			await navigator.clipboard.writeText(secret);
			new Notice(t('ui.access_secret_copied'), 2500);
		} catch (e) {
			new Notice(e instanceof Error ? e.message : String(e), 5000);
		} finally {
			busy = false;
		}
	}

	async function setStatus(status: 'active' | 'paused') {
		if (busy || selected.length === 0) return;
		busy = true;
		try {
			for (const row of selected) {
				await patchAccessKey(plugin, projectId, row.id, { status });
			}
			new Notice(t('ui.access_key_updated'), 2500);
			await reload();
			onChanged();
		} catch (e) {
			new Notice(e instanceof Error ? e.message : String(e), 5000);
		} finally {
			busy = false;
		}
	}

	async function extendSelected() {
		if (busy || !canExtend) return;
		const ok = await confirmModal(plugin.app, {
			title: t('ui.access_extend_title'),
			message: t('ui.access_extend_body'),
			confirmText: t('ui.access_extend_confirm'),
			cancelText: t('ui.cancel'),
		});
		if (!ok) return;
		busy = true;
		const expiresAt = Date.now() + 30 * 86_400_000;
		try {
			for (const row of selected) {
				await patchAccessKey(plugin, projectId, row.id, { expiresAt });
			}
			new Notice(t('ui.access_key_updated'), 2500);
			await reload();
			onChanged();
		} catch (e) {
			new Notice(e instanceof Error ? e.message : String(e), 5000);
		} finally {
			busy = false;
		}
	}

	async function reissueSelected() {
		if (!single || busy) return;
		const ok = await confirmModal(plugin.app, {
			title: t('ui.access_reissue_title'),
			message: t('ui.access_reissue_body'),
			confirmText: t('ui.access_reissue_confirm'),
			cancelText: t('ui.cancel'),
			warning: true,
		});
		if (!ok) return;
		busy = true;
		try {
			const created = await reissueAccessKey(plugin, projectId, single.id);
			new Notice(t('ui.access_reissued'), 2500);
			if (created.secret) {
				await showAccessSecretOnce(plugin, {
					title: t('ui.access_secret_once_title'),
					secret: created.secret,
					secretGrouped: created.secretGrouped,
					shareLink: created.shareLink,
					bodyExtra: t('ui.access_secret_once_body'),
				});
			}
			await reload();
			onChanged();
		} catch (e) {
			new Notice(e instanceof Error ? e.message : String(e), 5000);
		} finally {
			busy = false;
		}
	}

	async function revokeSelected() {
		if (busy || !canRevoke) return;
		const count = selected.length;
		const ok = await confirmModal(plugin.app, {
			title: t('ui.access_revoke_title', { count }),
			message: t('ui.access_revoke_body'),
			confirmText: t('ui.access_revoke_confirm'),
			cancelText: t('ui.cancel'),
			warning: true,
		});
		if (!ok) return;
		busy = true;
		let failed = 0;
		try {
			for (const row of selected) {
				try {
					await revokeAccessKey(plugin, projectId, row.id);
				} catch {
					failed += 1;
				}
			}
			if (failed > 0) {
				new Notice(t('ui.access_revoke_partial', { failed, ok: count - failed }), 5000);
			} else {
				new Notice(t('ui.access_revoked', { count }), 3000);
			}
			await reload();
			onChanged();
		} finally {
			busy = false;
		}
	}
</script>

<div class="mdf-data-table-wrap mdf-access-keys-modal-view">
	<div class="mdf-data-table-toolbar">
		<div class="mdf-data-table-toolbar-meta">
			<div class="mdf-data-table-toolbar-title">{t('ui.access_keys_list_title')}</div>
			<div class="mdf-data-table-toolbar-sub">
				{#if loading && rows.length === 0}
					{t('ui.loading')}
				{:else}
					{t('ui.access_keys_list_count', { count: filteredRows.length })}
					{#if selectedCount > 0}
						· {t('ui.access_keys_list_selected', { count: selectedCount })}
					{/if}
				{/if}
			</div>
		</div>
	</div>
	<div class="mdf-data-table-controls">
		<div class="mdf-data-table-controls-left">
			<select
				class="dropdown"
				bind:value={statusFilter}
				aria-label={t('ui.access_filter_status')}
			>
				<option value="all">{t('ui.access_filter_all')}</option>
				<option value="active">{t('ui.access_status_active')}</option>
				<option value="paused">{t('ui.access_status_paused')}</option>
				<option value="revoked">{t('ui.access_status_revoked')}</option>
			</select>
		</div>
		<div class="mdf-data-table-toolbar-actions">
			<button type="button" class="mod-cta" disabled={busy || loading} on:click={openCreate}>
				{t('ui.access_key_create')}
			</button>
			<button type="button" disabled={!canCopy || busy} on:click={() => void copySecret()}>
				{t('ui.access_copy_secret')}
			</button>
			<button type="button" disabled={!canEditGrants || busy} on:click={openEditGrants}>
				{t('ui.access_edit_grants')}
			</button>
			<button type="button" disabled={!canPause || busy} on:click={() => void setStatus('paused')}>
				{t('ui.access_pause')}
			</button>
			<button type="button" disabled={!canResume || busy} on:click={() => void setStatus('active')}>
				{t('ui.access_resume')}
			</button>
			<button type="button" disabled={!canExtend || busy} on:click={() => void extendSelected()}>
				{t('ui.access_extend')}
			</button>
			<button type="button" disabled={!canReissue || busy} on:click={() => void reissueSelected()}>
				{t('ui.access_reissue')}
			</button>
			<button
				type="button"
				class="mod-warning"
				disabled={!canRevoke || busy}
				on:click={() => void revokeSelected()}
			>
				{t('ui.access_revoke')}
			</button>
		</div>
	</div>

	{#if error}
		<p class="mdf-access-keys-error">{error}</p>
	{/if}

	<DataTable
		{columns}
		rows={filteredRows}
		getRowId={(row) => String((row as AccessKeyRow).id)}
		{getCell}
		selectable={true}
		{selectedIds}
		onSelectionChange={(ids) => (selectedIds = ids)}
		{loading}
		emptyText={t('ui.access_keys_empty')}
		loadingText={t('ui.loading')}
	/>
</div>

<style>
	.mdf-access-keys-error {
		margin: 0 0 10px;
		font-size: 12px;
		color: var(--text-error);
	}
	.mdf-access-keys-modal-view :global(.mdf-data-table-toolbar) {
		margin-bottom: 8px;
	}
	.mdf-access-keys-modal-view :global(.mdf-data-table-toolbar-actions) {
		max-width: 100%;
		margin-left: auto;
	}
	.mdf-access-keys-modal-view :global(.mdf-data-table-controls-left .dropdown) {
		min-width: 7rem;
	}
</style>

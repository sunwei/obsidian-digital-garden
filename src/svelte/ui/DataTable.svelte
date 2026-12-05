<script lang="ts">
	/**
	 * Shared selectable data table (no per-row action column).
	 * Actions live in a parent toolbar driven by selection.
	 */
	import type { DataTableCell, DataTableColumn } from './data-table-types';

	type Row = Record<string, unknown>;

	export let columns: DataTableColumn[] = [];
	export let rows: Row[] = [];
	export let getRowId: (row: Row) => string = (row) => String((row as { id?: string }).id ?? '');
	export let getCell: (row: Row, columnId: string) => DataTableCell = () => ({ text: '—' });
	export let selectable = false;
	export let selectedIds: string[] = [];
	export let onSelectionChange: (ids: string[]) => void = () => {};
	export let loading = false;
	export let emptyText = 'No rows';
	export let loadingText = 'Loading…';

	$: rowIds = rows.map((r) => getRowId(r));
	$: selectedSet = new Set(selectedIds);
	$: allSelected = rowIds.length > 0 && rowIds.every((id) => selectedSet.has(id));
	$: someSelected = rowIds.some((id) => selectedSet.has(id));

	function toggleAll(checked: boolean) {
		if (!checked) {
			onSelectionChange(selectedIds.filter((id) => !rowIds.includes(id)));
			return;
		}
		const next = new Set(selectedIds);
		for (const id of rowIds) next.add(id);
		onSelectionChange([...next]);
	}

	function toggleOne(id: string, checked: boolean) {
		if (checked) {
			if (selectedSet.has(id)) return;
			onSelectionChange([...selectedIds, id]);
			return;
		}
		onSelectionChange(selectedIds.filter((x) => x !== id));
	}

	function onRowClick(id: string, e: MouseEvent) {
		const target = e.target as HTMLElement | null;
		if (target?.closest?.('a, input, button, label')) return;
		toggleOne(id, !selectedSet.has(id));
	}

	function alignClass(align?: string): string {
		if (align === 'right') return 'mdf-dt-align-right';
		if (align === 'center') return 'mdf-dt-align-center';
		return '';
	}

	/** Native indeterminate isn't a reflected HTML attribute — set via DOM. */
	function bindHeaderCheck(node: HTMLInputElement, state: { some: boolean; all: boolean }) {
		const apply = (s: { some: boolean; all: boolean }) => {
			node.indeterminate = s.some && !s.all;
		};
		apply(state);
		return {
			update(s: { some: boolean; all: boolean }) {
				apply(s);
			},
		};
	}
</script>

<div class="mdf-data-table-wrap">
	{#if loading && rows.length === 0}
		<div class="mdf-data-table-loading">{loadingText}</div>
	{:else if !loading && rows.length === 0}
		<div class="mdf-data-table-empty">{emptyText}</div>
	{:else}
		<div class="mdf-data-table-scroll">
			<table class="mdf-data-table">
				<thead>
					<tr>
						{#if selectable}
							<th class="mdf-dt-check">
								<input
									type="checkbox"
									checked={allSelected}
									aria-label="Select all"
									use:bindHeaderCheck={{ some: someSelected, all: allSelected }}
									on:change={(e) => toggleAll((e.currentTarget as HTMLInputElement).checked)}
								/>
							</th>
						{/if}
						{#each columns as col (col.id)}
							<th class={alignClass(col.align)} style={col.width ? `width:${col.width}` : undefined}
								>{col.label}</th
							>
						{/each}
					</tr>
				</thead>
				<tbody>
					{#each rows as row (getRowId(row))}
						{@const id = getRowId(row)}
						{@const selected = selectedSet.has(id)}
						<tr
							class:mdf-dt-selected={selected}
							on:click={(e) => (selectable ? onRowClick(id, e) : undefined)}
						>
							{#if selectable}
								<td class="mdf-dt-check">
									<input
										type="checkbox"
										checked={selected}
										aria-label="Select row"
										on:change={(e) =>
											toggleOne(id, (e.currentTarget as HTMLInputElement).checked)}
									/>
								</td>
							{/if}
							{#each columns as col (col.id)}
								{@const cell = getCell(row, col.id)}
								<td class={alignClass(col.align)} title={cell.title || cell.text}>
									{#if cell.href}
										<a
											class="mdf-dt-cell-link"
											href={cell.href}
											target="_blank"
											rel="noopener noreferrer"
											on:click|stopPropagation
										>{cell.text}</a>
									{:else}
										{cell.text}
									{/if}
								</td>
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</div>

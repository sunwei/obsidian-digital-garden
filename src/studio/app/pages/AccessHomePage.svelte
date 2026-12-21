<script lang="ts">
	import { Button } from '@mdfriday/ui/button';
	import { Badge } from '@mdfriday/ui/badge';
	import { Input } from '@mdfriday/ui/input';
	import { Skeleton } from '@mdfriday/ui/skeleton';
	import {
		DropdownMenu,
		DropdownMenuContent,
		DropdownMenuItem,
		DropdownMenuSeparator,
		DropdownMenuTrigger
	} from '@mdfriday/ui/dropdown-menu';
	import { MetricTile } from '@mdfriday/ui/metric-tile';
	import { SegmentedControl } from '@mdfriday/ui/segmented-control';
	import { SettingsSection } from '@mdfriday/ui/settings-section';
	import { AccessKeyEditorSheet } from '@mdfriday/ui/access-key-editor-sheet';
	import {
		accessKeyAssignedLabel,
		accessKeyIsAssigned,
		accessPersonPrimary,
		type AccessGrantRow,
		type AccessKeyAction,
		type AccessKeyChoice,
		type AccessKeyEditorDraft,
		type AccessKeyEditorMode,
		type AccessKeyRow,
		type AccessMetric,
		type AccessPersonSuggestion,
		type AccessResourceChoice,
		type AccessViewTab
	} from '@mdfriday/ui/access-shared';
	import { loadAccessOverview, loadCachedAccessOverview } from '../adapters/access';
	import {
		loadGrantEditor,
		loadKeyEditor,
		saveAccessKeyEditor
	} from '../adapters/grant-access';

	import type FridayPlugin from '../../../main';
	import { studioT } from '../i18n';
	import {
		accessKeyEditorCopy,
		accessKeyEditorSheetCopy,
		productResourceChecklistCopy
	} from '../copy';

	interface Props {
		plugin: FridayPlugin;
		i18nTick?: number;
		onGrantAccess?: () => void;
		onKeyAction?: (action: AccessKeyAction, key: AccessKeyRow) => void;
	}

	let { plugin, i18nTick = 0, onGrantAccess, onKeyAction }: Props = $props();
	const t = $derived.by(() => {
		void i18nTick;
		return (key: string, params?: Record<string, string | number>) => studioT(plugin, key, params);
	});
	const editorCopy = $derived(accessKeyEditorCopy(t));
	const sheetCopy = $derived({ ...editorCopy, ...accessKeyEditorSheetCopy(t) });
	const checklistCopy = $derived(productResourceChecklistCopy(t));

	let metrics = $state<AccessMetric[]>([]);
	let grants = $state<AccessGrantRow[]>([]);
	let keys = $state<AccessKeyRow[]>([]);
	let loading = $state(true);
	let tab = $state<AccessViewTab>('grants');
	let grantQuery = $state('');
	let keyQuery = $state('');

	let editorOpen = $state(false);
	let editorMode = $state<Exclude<AccessKeyEditorMode, 'create'>>('edit-grant');
	let editorPeople = $state<AccessPersonSuggestion[]>([]);
	let editorResources = $state<AccessResourceChoice[]>([]);
	let editorKeys = $state<AccessKeyChoice[]>([]);
	let editorInitial = $state<Partial<AccessKeyEditorDraft> | null>(null);
	let editorBusy = $state(false);
	let editorError = $state('');

	const filteredGrants = $derived.by(() => {
		const q = grantQuery.trim().toLowerCase();
		if (!q) return grants;
		return grants.filter((g) => {
			if (g.personEmail.toLowerCase().includes(q)) return true;
			if ((g.personName ?? '').toLowerCase().includes(q)) return true;
			if (g.resourcesTitle.toLowerCase().includes(q)) return true;
			return g.resourcesDetail.toLowerCase().includes(q);
		});
	});

	const filteredKeys = $derived.by(() => {
		const q = keyQuery.trim().toLowerCase();
		if (!q) return keys;
		return keys.filter((k) => {
			if (k.id.toLowerCase().includes(q)) return true;
			if (k.label.toLowerCase().includes(q)) return true;
			if ((k.secretHint ?? '').toLowerCase().includes(q)) return true;
			if ((k.assignedEmail ?? '').toLowerCase().includes(q)) return true;
			if ((k.assignedName ?? '').toLowerCase().includes(q)) return true;
			return k.grantsSummary.some((s) => s.toLowerCase().includes(q));
		});
	});

	function grantStatusLabel(status: AccessGrantRow['status']): string {
		if (status === 'pending') return t('access_status_pending');
		if (status === 'expired') return t('access_status_expired');
		if (status === 'revoked') return t('access_status_revoked');
		if (status === 'expiring_soon') return t('access_status_expiring');
		return t('access_status_active');
	}

	function keyStatusLabel(status: AccessKeyRow['status']): string {
		if (status === 'paused') return t('access_status_paused');
		if (status === 'revoked') return t('access_status_revoked');
		return t('access_status_active');
	}

	function setTab(next: string) {
		tab = next === 'keys' ? 'keys' : 'grants';
	}

	function keyAction(action: AccessKeyAction, key: AccessKeyRow, e?: Event) {
		e?.preventDefault();
		e?.stopPropagation();
		onKeyAction?.(action, key);
	}

	async function reloadOverview() {
		const overview = await loadAccessOverview(plugin);
		metrics = overview.metrics;
		grants = overview.grants;
		keys = overview.keys;
	}

	$effect(() => {
		void i18nTick;
		let cancelled = false;
		let refreshed = false;
		loading = true;
		void loadCachedAccessOverview(plugin).then((overview) => {
			if (cancelled || refreshed || !overview) return;
			metrics = overview.metrics;
			grants = overview.grants;
			keys = overview.keys;
			loading = false;
		});
		void loadAccessOverview(plugin)
			.then((overview) => {
				if (cancelled) return;
				refreshed = true;
				metrics = overview.metrics;
				grants = overview.grants;
				keys = overview.keys;
			})
			.catch((error) => {
				console.log('[studio]', 'access-load-failed', error);
				if (cancelled || refreshed) return;
				metrics = [];
				grants = [];
				keys = [];
			})
			.finally(() => {
				if (!cancelled) loading = false;
			});
		return () => {
			cancelled = true;
		};
	});

	async function onSelectGrant(grant: AccessGrantRow) {
		editorError = '';
		editorBusy = false;
		editorMode = 'edit-grant';
		editorOpen = true;
		try {
			const bundle = await loadGrantEditor(plugin, grant.id);
			editorPeople = [];
			editorResources = bundle.resources;
			editorKeys = bundle.keys;
			editorInitial = {
				personEmail: bundle.person.email,
				personName: bundle.person.name ?? '',
				keyId: bundle.keys[0]?.id ?? '',
				resourceIds: bundle.keys[0] ? [...bundle.keys[0].resourceIds] : []
			};
		} catch (error) {
			console.log('[studio]', 'grant-editor-failed', error);
			editorError = error instanceof Error ? error.message : t('access_load_grant_failed');
		}
	}

	async function onSelectKey(key: AccessKeyRow) {
		editorError = '';
		editorBusy = false;
		editorMode = 'edit-key';
		editorOpen = true;
		try {
			const bundle = await loadKeyEditor(plugin, key.id);
			editorPeople = bundle.people;
			editorResources = bundle.resources;
			editorKeys = [bundle.key];
			editorInitial = {
				keyId: bundle.key.id,
				personEmail: bundle.personEmail,
				personName: bundle.personName,
				resourceIds: [...bundle.key.resourceIds]
			};
		} catch (error) {
			console.log('[studio]', 'key-editor-failed', error);
			editorError = error instanceof Error ? error.message : t('access_load_key_failed');
		}
	}

	async function onEditorSubmit(draft: AccessKeyEditorDraft) {
		editorBusy = true;
		editorError = '';
		try {
			const saved = await saveAccessKeyEditor(plugin, editorMode, draft);
			if (saved.ok === false) {
				editorError = saved.message;
				return;
			}
			console.log('[studio]', 'access-key-updated', saved.result.keyId);
			editorOpen = false;
			void reloadOverview();
		} catch (error) {
			editorError = error instanceof Error ? error.message : t('access_save_failed');
		} finally {
			editorBusy = false;
		}
	}
</script>

<section class="access-page" aria-labelledby="access-heading">
	<header class="access-page__header">
		<div class="access-page__intro">
			<h1 id="access-heading" class="access-page__title">{t('access_title')}</h1>
			<p class="access-page__desc">{t('access_desc')}</p>
		</div>
		<Button size="lg" class="rounded-full px-4 font-semibold" onclick={onGrantAccess}>
			{t('access_grant')}
		</Button>
	</header>

	<div class="access-page__kpis">
		{#each metrics as metric (metric.id)}
			<MetricTile
				label={metric.label}
				value={metric.value}
				hint={metric.hint}
				tone={metric.tone ?? 'neutral'}
			/>
		{/each}
	</div>

	<div class="access-page__toolbar">
		<SegmentedControl
			bind:value={tab}
			ariaLabel={t('access_views')}
			options={[
				{ value: 'grants', label: t('access_tab_grants') },
				{ value: 'keys', label: t('access_tab_keys') }
			]}
			onValueChange={setTab}
		/>
	</div>

	{#if tab === 'grants'}
		<SettingsSection
			title={t('access_grants')}
			description={t('access_grants_desc')}
			gap="0.85rem"
		>
			<div class="access-page__search">
				<Input
					class="h-9 max-w-md w-full"
					type="search"
					placeholder={t('access_grants_search_ph')}
					value={grantQuery}
					aria-label={t('access_grants_search')}
					disabled={loading}
					oninput={(e) => {
						grantQuery = e.currentTarget.value;
					}}
				/>
			</div>

			<div class="access-page__table-wrap">
				{#if loading}
					<div class="access-page__skel" aria-busy="true" aria-label={t('access_grants_loading')}>
						{#each { length: 4 } as _, i (i)}
							<Skeleton class="h-14 w-full" />
						{/each}
					</div>
				{:else}
					<table class="access-page__table">
						<thead>
							<tr>
								<th scope="col">{t('access_col_person')}</th>
								<th scope="col">{t('access_col_resources')}</th>
								<th scope="col">{t('access_col_keys')}</th>
								<th scope="col">{t('access_col_source')}</th>
								<th scope="col">{t('access_col_granted')}</th>
								<th scope="col"><span class="sr-only">{t('access_open')}</span></th>
							</tr>
						</thead>
						<tbody>
							{#each filteredGrants as grant (grant.id)}
								<tr class="access-page__row">
									<th scope="row">
										<button
											type="button"
											class="access-page__person"
											onclick={() => onSelectGrant(grant)}
										>
											<span class="access-page__person-name">
												{accessPersonPrimary(grant)}
											</span>
											{#if grant.personName}
												<span class="access-page__person-email">{grant.personEmail}</span>
											{/if}
										</button>
										<Badge
											variant="secondary"
											class={`rounded-full px-2 font-medium mt-1 ${
												grant.status === 'active'
													? 'access-page__badge--ok'
													: grant.status === 'expiring_soon'
														? 'access-page__badge--warn'
														: grant.status === 'expired' || grant.status === 'revoked'
															? 'access-page__badge--bad'
															: ''
											}`}
										>
											{grantStatusLabel(grant.status)}
										</Badge>
									</th>
									<td>
										<p class="access-page__res-title">{grant.resourcesTitle}</p>
										<p class="access-page__muted">{grant.resourcesDetail}</p>
									</td>
									<td>
										{grant.keyCount === 1
											? t('access_keys_one')
											: t('access_keys_many', { count: grant.keyCount })}
									</td>
									<td class="access-page__muted">{grant.sourceLabel}</td>
									<td class="access-page__muted">{grant.grantedAtLabel}</td>
									<td class="access-page__chevron-cell">
										<button
											type="button"
											class="access-page__chevron"
											aria-label={t('access_open_grant', { name: accessPersonPrimary(grant) })}
											onclick={() => onSelectGrant(grant)}
										>
											<span aria-hidden="true">›</span>
										</button>
									</td>
								</tr>
							{:else}
								<tr>
									<td colspan="6" class="access-page__empty">
										{grants.length === 0 ? t('access_grants_empty') : t('access_grants_no_match')}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				{/if}
			</div>
		</SettingsSection>
	{:else}
		<SettingsSection
			title={t('access_keys')}
			description={t('access_keys_desc')}
			gap="0.85rem"
		>
			<div class="access-page__search">
				<Input
					class="h-9 max-w-md w-full"
					type="search"
					placeholder={t('access_keys_search_ph')}
					value={keyQuery}
					aria-label={t('access_keys_search')}
					disabled={loading}
					oninput={(e) => {
						keyQuery = e.currentTarget.value;
					}}
				/>
			</div>

			<div class="access-page__table-wrap">
				{#if loading}
					<div class="access-page__skel" aria-busy="true" aria-label={t('access_keys_loading')}>
						{#each { length: 4 } as _, i (i)}
							<Skeleton class="h-12 w-full" />
						{/each}
					</div>
				{:else}
					<table class="access-page__table">
						<thead>
							<tr>
								<th scope="col">{t('access_col_key')}</th>
								<th scope="col">{t('access_col_assigned')}</th>
								<th scope="col">{t('access_col_status')}</th>
								<th scope="col">{t('access_col_scopes')}</th>
								<th scope="col">{t('access_col_expires')}</th>
								<th scope="col">{t('access_col_actions')}</th>
							</tr>
						</thead>
						<tbody>
							{#each filteredKeys as key (key.id)}
								{@const assigned = accessKeyIsAssigned(key)}
								<tr class="access-page__row">
									<th scope="row">
										<button
											type="button"
											class="access-page__person"
											onclick={() => onSelectKey(key)}
										>
											<span class="access-page__person-name">{key.label}</span>
											<span class="access-page__person-email">
												{key.secretHint ? `•••• ${key.secretHint}` : key.id}
											</span>
										</button>
									</th>
									<td>
										{#if assigned}
											<span class="access-page__assignee">{accessKeyAssignedLabel(key)}</span>
											{#if key.assignedName && key.assignedEmail}
												<span class="access-page__muted access-page__block">
													{key.assignedEmail}
												</span>
											{/if}
										{:else}
											<Badge variant="secondary" class="rounded-full px-2 font-medium">
												{t('access_unassigned')}
											</Badge>
										{/if}
									</td>
									<td>
										<Badge
											variant="secondary"
											class={`rounded-full px-2 font-medium ${
												key.status === 'active'
													? 'access-page__badge--ok'
													: key.status === 'paused'
														? 'access-page__badge--warn'
														: key.status === 'revoked'
															? 'access-page__badge--bad'
															: ''
											}`}
										>
											{keyStatusLabel(key.status)}
										</Badge>
									</td>
									<td class="access-page__muted">
										{key.grantsSummary.length ? key.grantsSummary.join(' · ') : '—'}
									</td>
									<td class="access-page__muted">{key.expiresAtLabel || t('access_never')}</td>
									<td>
										<div class="access-page__key-actions">
											<Button
												type="button"
												variant="outline"
												size="sm"
												class="rounded-full h-8 px-3 font-semibold"
												disabled={key.status === 'revoked'}
												onclick={(e) => keyAction('copy', key, e)}
											>
												{t('access_copy')}
											</Button>
											<Button
												type="button"
												variant="outline"
												size="sm"
												class="rounded-full h-8 px-3 font-semibold"
												disabled={key.status === 'revoked'}
												onclick={(e) => keyAction('edit-grants', key, e)}
											>
												{t('access_edit_grants')}
											</Button>
											<DropdownMenu>
												<DropdownMenuTrigger>
													{#snippet child({ props })}
														<Button
															{...props}
															type="button"
															variant="outline"
															size="icon-sm"
															class="rounded-full size-8"
															aria-label={t('access_more', { name: key.label })}
															onclick={(e) => e.stopPropagation()}
														>
															<span aria-hidden="true">⋯</span>
														</Button>
													{/snippet}
												</DropdownMenuTrigger>
												<DropdownMenuContent align="end" class="w-44 p-1.5">
													{#if key.status === 'active'}
														<DropdownMenuItem onclick={() => keyAction('pause', key)}>
															{t('access_pause')}
														</DropdownMenuItem>
													{:else if key.status === 'paused'}
														<DropdownMenuItem onclick={() => keyAction('resume', key)}>
															{t('access_resume')}
														</DropdownMenuItem>
													{/if}
													<DropdownMenuItem
														disabled={key.status === 'revoked'}
														onclick={() => keyAction('extend', key)}
													>
														{t('access_extend')}
													</DropdownMenuItem>
													<DropdownMenuItem
														disabled={key.status === 'revoked'}
														onclick={() => keyAction('reissue', key)}
													>
														{t('access_reissue')}
													</DropdownMenuItem>
													{#if !assigned}
														<DropdownMenuItem
															disabled={key.status === 'revoked'}
															onclick={() => keyAction('assign', key)}
														>
															{t('access_assign')}
														</DropdownMenuItem>
													{/if}
													<DropdownMenuSeparator />
													<DropdownMenuItem
														variant="destructive"
														disabled={key.status === 'revoked'}
														onclick={() => keyAction('revoke', key)}
													>
														{t('access_revoke')}
													</DropdownMenuItem>
												</DropdownMenuContent>
											</DropdownMenu>
										</div>
									</td>
								</tr>
							{:else}
								<tr>
									<td colspan="6" class="access-page__empty">
										{keys.length === 0 ? t('access_keys_empty') : t('access_keys_no_match')}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				{/if}
			</div>
		</SettingsSection>
	{/if}
</section>

<AccessKeyEditorSheet
	copy={sheetCopy}
	{checklistCopy}
	bind:open={editorOpen}
	mode={editorMode}
	people={editorPeople}
	resources={editorResources}
	keys={editorKeys}
	initial={editorInitial}
	busy={editorBusy}
	error={editorError}
	onSubmit={onEditorSubmit}
/>

<style>
	.access-page {
		display: flex;
		flex-direction: column;
		gap: 1.5rem;
		width: 100%;
		max-width: 72rem;
	}

	.access-page__header {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem 1.5rem;
	}

	.access-page__title {
		margin: 0 0 0.4rem;
		font-size: 1.75rem;
		font-weight: 600;
		letter-spacing: -0.03em;
		color: var(--mdf-foreground);
	}

	.access-page__desc {
		margin: 0;
		max-width: 40rem;
		font-size: 0.9375rem;
		color: var(--mdf-muted-foreground);
	}

	.access-page__kpis {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
		gap: 0.65rem;
	}

	.access-page__toolbar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem;
	}

	.access-page__search {
		width: 100%;
	}

	.access-page__table-wrap {
		overflow: auto;
		border: 1px solid var(--mdf-border);
		border-radius: 0.875rem;
		background: var(--mdf-surface);
	}

	.access-page__skel {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		padding: 1rem;
	}

	.access-page__table {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.875rem;
	}

	.access-page__table th,
	.access-page__table td {
		padding: 0.85rem 1rem;
		text-align: left;
		border-bottom: 1px solid var(--mdf-border);
		vertical-align: middle;
	}

	.access-page__table thead th {
		font-weight: 500;
		color: var(--mdf-muted-foreground);
		white-space: nowrap;
	}

	.access-page__table tbody th {
		font-weight: 600;
	}

	.access-page__table tr:last-child td,
	.access-page__table tr:last-child th {
		border-bottom: 0;
	}

	.access-page__row:hover {
		background: color-mix(in oklch, var(--mdf-muted) 55%, transparent);
	}

	.access-page__person {
		display: flex;
		flex-direction: column;
		gap: 0.1rem;
		align-items: flex-start;
		margin: 0;
		padding: 0;
		border: 0;
		background: transparent;
		font: inherit;
		text-align: left;
		cursor: pointer;
		color: inherit;
	}

	.access-page__person-name {
		font-weight: 650;
		color: var(--mdf-foreground);
	}

	.access-page__person-email,
	.access-page__muted {
		font-size: 0.8125rem;
		font-weight: 500;
		color: var(--mdf-muted-foreground);
	}

	.access-page__block {
		display: block;
		margin-top: 0.15rem;
	}

	.access-page__res-title {
		margin: 0;
		font-weight: 600;
		color: var(--mdf-foreground);
	}

	.access-page__res-title + .access-page__muted {
		margin: 0.15rem 0 0;
	}

	.access-page__assignee {
		font-weight: 600;
		color: var(--mdf-foreground);
	}

	.access-page__chevron-cell {
		width: 2.5rem;
	}

	.access-page__chevron {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 2rem;
		height: 2rem;
		border: 0;
		border-radius: 9999px;
		background: transparent;
		color: var(--mdf-muted-foreground);
		opacity: 0.55;
		cursor: pointer;
	}

	.access-page__row:hover .access-page__chevron {
		opacity: 1;
	}

	.access-page__key-actions {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem;
	}

	.access-page__empty {
		text-align: center;
		color: var(--mdf-muted-foreground);
		height: 5rem;
	}

	:global(.access-page__badge--ok) {
		color: color-mix(in oklch, var(--mdf-primary) 75%, var(--mdf-foreground));
		background: color-mix(in oklch, var(--mdf-primary) 12%, var(--secondary));
	}

	:global(.access-page__badge--warn) {
		color: color-mix(in oklch, var(--mdf-foreground) 70%, var(--mdf-danger));
		background: color-mix(in oklch, var(--mdf-danger) 10%, var(--secondary));
	}

	:global(.access-page__badge--bad) {
		color: var(--mdf-danger);
		background: color-mix(in oklch, var(--mdf-danger) 12%, var(--secondary));
	}
</style>

<script lang="ts">
	import { Button } from '@mdfriday/ui/button';
	import { Badge } from '@mdfriday/ui/badge';
	import { MetricTile } from '@mdfriday/ui/metric-tile';
	import { SettingsSection } from '@mdfriday/ui/settings-section';
	import { Skeleton } from '@mdfriday/ui/skeleton';
	import { CampaignProgressSheet } from '@mdfriday/ui/campaign-progress-sheet';
	import type {
		CampaignJobDetail,
		CampaignMetric,
		CampaignOverview,
		CampaignRow
	} from '@mdfriday/ui/campaigns-shared';
	import {
		getCampaignJob,
		loadCampaignJob,
		loadCachedCampaignOverview,
		loadCampaignOverview,
		subscribeCampaignJob
	} from '../adapters/campaigns';

	import type FridayPlugin from '../../../main';
	import { studioT } from '../i18n';
	import { campaignProgressSheetCopy, campaignSendProgressCopy } from '../copy';

	interface Props {
		plugin: FridayPlugin;
		i18nTick?: number;
		onNew: () => void;
		onSelect?: (campaign: CampaignRow) => void;
		onResumeSending?: (jobId: string) => void;
	}

	let { plugin, i18nTick = 0, onNew, onSelect, onResumeSending }: Props = $props();
	const t = $derived.by(() => {
		void i18nTick;
		return (key: string, params?: Record<string, string | number>) => studioT(plugin, key, params);
	});
	const progressCopy = $derived(campaignProgressSheetCopy(t));
	const sendProgressCopy = $derived(campaignSendProgressCopy(t));

	let metrics = $state<CampaignMetric[]>([]);
	let campaigns = $state<CampaignRow[]>([]);
	let loading = $state(true);
	let sheetOpen = $state(false);
	let sheetJob = $state<CampaignJobDetail | null>(null);
	let unsubSheet: (() => void) | null = null;

	function statusLabel(campaign: CampaignRow): string {
		if (campaign.statusLabel) return campaign.statusLabel;
		if (campaign.status === 'sending') return t('campaigns_status_sending');
		if (campaign.status === 'delivered') return t('campaigns_status_delivered');
		if (campaign.status === 'failed') return t('campaigns_status_failed');
		if (campaign.status === 'paused') return t('campaigns_status_paused');
		return t('campaigns_status_draft');
	}

	function apply(overview: CampaignOverview) {
		metrics = overview.metrics;
		campaigns = overview.campaigns;
	}

	$effect(() => {
		void i18nTick;
		let cancelled = false;
		let refreshed = false;
		loading = true;
		void loadCachedCampaignOverview(plugin).then((overview) => {
			if (cancelled || refreshed || !overview) return;
			apply(overview);
			loading = false;
		});
		void loadCampaignOverview(plugin)
			.then((overview) => {
				if (cancelled) return;
				refreshed = true;
				apply(overview);
			})
			.catch((error) => {
				console.log('[studio]', 'campaigns-load-failed', error);
				if (cancelled || refreshed) return;
				metrics = [];
				campaigns = [];
			})
			.finally(() => {
				if (!cancelled) loading = false;
			});

		// Refresh delivery progress only while a campaign is sending.
		let refreshing = false;
		const timer = setInterval(() => {
			if (refreshing || !campaigns.some((campaign) => campaign.status === 'sending')) return;
			refreshing = true;
			void loadCampaignOverview(plugin, { force: true })
				.then((overview) => {
					if (!cancelled) apply(overview);
				})
				.catch((error) => {
					console.log('[studio]', 'campaigns-refresh-failed', error);
				})
				.finally(() => {
					refreshing = false;
				});
		}, 3000);
		return () => {
			cancelled = true;
			clearInterval(timer);
		};
	});

	let sheetLoading = $state(false);
	let sheetRequest = 0;
	let sheetTimer: ReturnType<typeof setTimeout> | null = null;

	async function loadSheetJob(jobId: string, request: number, force = false) {
		try {
			const job = await loadCampaignJob(plugin, jobId, { force });
			if (request !== sheetRequest) return;
			if (job || !sheetJob) sheetJob = job;
			if (job?.status === 'sending' && sheetOpen && !getCampaignJob(plugin, jobId)) {
				sheetTimer = setTimeout(() => void loadSheetJob(jobId, request, true), 3000);
			}
		} catch (error) {
			console.log('[studio]', 'campaign-detail-load-failed', error);
		} finally {
			if (request === sheetRequest) sheetLoading = false;
		}
	}

	function openSheet(jobId: string) {
		unsubSheet?.();
		if (sheetTimer) clearTimeout(sheetTimer);
		sheetTimer = null;
		const request = ++sheetRequest;
		sheetJob = getCampaignJob(plugin, jobId);
		sheetLoading = !sheetJob;
		sheetOpen = true;
		if (sheetJob) {
			unsubSheet = subscribeCampaignJob(jobId, (job) => {
				sheetJob = job;
				void loadCampaignOverview(plugin).then((overview) => {
					metrics = overview.metrics;
					campaigns = overview.campaigns;
				});
			});
			return;
		}
		void loadCampaignJob(plugin, jobId, { cachedOnly: true }).then((cached) => {
			if (request !== sheetRequest || !cached || sheetJob) return;
			sheetJob = cached;
			sheetLoading = false;
		});
		void loadSheetJob(jobId, request);
	}

	$effect(() => {
		if (!sheetOpen) {
			unsubSheet?.();
			unsubSheet = null;
			sheetRequest += 1;
			if (sheetTimer) clearTimeout(sheetTimer);
			sheetTimer = null;
		}
	});

	function handleSelect(campaign: CampaignRow) {
		openSheet(campaign.id);
		if (campaign.status === 'sending') {
			onResumeSending?.(campaign.id);
		}
		onSelect?.(campaign);
	}
</script>

<section class="campaigns-page" aria-labelledby="campaigns-heading">
	<header class="campaigns-page__header">
		<div class="campaigns-page__intro">
			<h1 id="campaigns-heading" class="campaigns-page__title">{t('campaigns_title')}</h1>
			<p class="campaigns-page__desc">{t('campaigns_desc')}</p>
		</div>
		<Button size="lg" class="rounded-full px-4 font-semibold" onclick={onNew}>
			{t('campaigns_new')}
		</Button>
	</header>

	<div class="campaigns-page__kpis">
		{#each metrics as metric (metric.id)}
			<MetricTile
				label={metric.label}
				value={metric.value}
				hint={metric.hint}
				tone={metric.tone ?? 'neutral'}
			/>
		{/each}
	</div>

	<SettingsSection title={t('campaigns_all')} description={t('campaigns_all_desc')}>
		<div class="campaigns-page__table-wrap">
			{#if loading}
				<div class="campaigns-page__skel" aria-busy="true" aria-label={t('campaigns_loading')}>
					{#each { length: 4 } as _, i (i)}
						<Skeleton class="h-10 w-full" />
					{/each}
				</div>
			{:else}
				<table class="campaigns-page__table">
					<thead>
						<tr>
							<th scope="col">{t('campaigns_col_name')}</th>
							<th scope="col">{t('campaigns_col_status')}</th>
							<th scope="col">{t('campaigns_col_source')}</th>
							<th scope="col">{t('campaigns_col_sent')}</th>
							<th scope="col">{t('campaigns_col_recipients')}</th>
						</tr>
					</thead>
					<tbody>
						{#each campaigns as campaign (campaign.id)}
							<tr
								class="campaigns-page__row"
								class:is-sending={campaign.status === 'sending'}
							>
								<th scope="row">
									<a
										class="campaigns-page__link"
										href={`#/campaigns/${campaign.id}`}
										onclick={(e) => {
											e.preventDefault();
											handleSelect(campaign);
										}}
									>
										{campaign.name}
									</a>
								</th>
								<td>
									<Badge
										variant={campaign.status === 'sending' ? 'default' : 'secondary'}
									>
										{statusLabel(campaign)}
									</Badge>
									{#if campaign.status === 'sending' && campaign.delivery}
										<span class="campaigns-page__live">
											{campaign.delivery.sent}/{campaign.delivery.total}
											· {t('campaigns_failed', { count: campaign.delivery.failed })}
										</span>
									{/if}
								</td>
								<td>{campaign.sourceLabel}</td>
								<td>{campaign.sentAtLabel}</td>
								<td>{campaign.recipientsCount.toLocaleString()}</td>
							</tr>
						{:else}
							<tr>
								<td colspan="5" class="campaigns-page__empty">{t('campaigns_empty')}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			{/if}
		</div>
	</SettingsSection>
</section>

<CampaignProgressSheet
	bind:open={sheetOpen}
	job={sheetJob}
	loading={sheetLoading}
	copy={progressCopy}
	progressCopy={sendProgressCopy}
/>

<style>
	.campaigns-page {
		display: flex;
		flex-direction: column;
		gap: 1.5rem;
		max-width: 72rem;
	}

	.campaigns-page__header {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem 1.5rem;
	}

	.campaigns-page__title {
		margin: 0 0 0.4rem;
		font-size: 1.75rem;
		font-weight: 600;
		letter-spacing: -0.03em;
		color: var(--mdf-foreground);
	}

	.campaigns-page__desc {
		margin: 0;
		max-width: 40rem;
		font-size: 0.9375rem;
		color: var(--mdf-muted-foreground);
	}

	.campaigns-page__kpis {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
		gap: 0.65rem;
	}

	.campaigns-page__table-wrap {
		overflow: hidden;
		border: 1px solid var(--mdf-border);
		border-radius: 0.875rem;
		background: var(--mdf-surface);
	}

	.campaigns-page__skel {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		padding: 1rem;
	}

	.campaigns-page__table {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.875rem;
	}

	.campaigns-page__table th,
	.campaigns-page__table td {
		padding: 0.75rem 1rem;
		text-align: left;
		border-bottom: 1px solid var(--mdf-border);
		vertical-align: middle;
	}

	.campaigns-page__table thead th {
		font-weight: 500;
		color: var(--mdf-foreground);
	}

	.campaigns-page__table tbody th {
		font-weight: 600;
	}

	.campaigns-page__table tr:last-child td,
	.campaigns-page__table tr:last-child th {
		border-bottom: 0;
	}

	.campaigns-page__row {
		position: relative;
	}

	.campaigns-page__row:hover {
		background: var(--mdf-muted);
	}

	.campaigns-page__link {
		color: inherit;
		text-decoration: none;
	}

	.campaigns-page__link::after {
		content: '';
		position: absolute;
		inset: 0;
	}

	.campaigns-page__link:hover {
		text-decoration: underline;
	}

	.campaigns-page__empty {
		text-align: center;
		color: var(--mdf-muted-foreground);
		height: 5rem;
	}

	.campaigns-page__row.is-sending {
		background: color-mix(in oklch, var(--mdf-primary) 4%, transparent);
	}

	.campaigns-page__live {
		display: block;
		margin-top: 0.25rem;
		font-size: 0.75rem;
		font-weight: 500;
		color: var(--mdf-muted-foreground);
	}
</style>

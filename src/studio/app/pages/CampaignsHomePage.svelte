<script lang="ts">
	import { CampaignsHome } from '@mdfriday/ui/campaigns-home';
	import { CampaignProgressSheet } from '@mdfriday/ui/campaign-progress-sheet';
	import type {
		CampaignJobDetail,
		CampaignMetric,
		CampaignRow
	} from '@mdfriday/ui/campaigns-shared';
	import {
		getCampaignJob,
		loadCampaignOverview,
		subscribeCampaignJob
	} from '../adapters/campaigns';

	interface Props {
		onNew: () => void;
		onSelect?: (campaign: CampaignRow) => void;
		onResumeSending?: (jobId: string) => void;
	}

	let { onNew, onSelect, onResumeSending }: Props = $props();

	let metrics = $state<CampaignMetric[]>([]);
	let campaigns = $state<CampaignRow[]>([]);
	let loading = $state(true);
	let sheetOpen = $state(false);
	let sheetJob = $state<CampaignJobDetail | null>(null);
	let unsubSheet: (() => void) | null = null;

	async function reload() {
		loading = true;
		try {
			const overview = await loadCampaignOverview();
			metrics = overview.metrics;
			campaigns = overview.campaigns;
		} catch (error) {
			console.log('[studio]', 'campaigns-load-failed', error);
			metrics = [];
			campaigns = [];
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		void reload();
		const timer = setInterval(() => {
			void loadCampaignOverview().then((overview) => {
				metrics = overview.metrics;
				campaigns = overview.campaigns;
			});
		}, 1200);
		return () => clearInterval(timer);
	});

	function openSheet(jobId: string) {
		unsubSheet?.();
		sheetJob = getCampaignJob(jobId);
		sheetOpen = true;
		unsubSheet = subscribeCampaignJob(jobId, (job) => {
			sheetJob = job;
			void loadCampaignOverview().then((overview) => {
				metrics = overview.metrics;
				campaigns = overview.campaigns;
			});
		});
	}

	$effect(() => {
		if (!sheetOpen) {
			unsubSheet?.();
			unsubSheet = null;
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

<CampaignsHome {metrics} {campaigns} {loading} {onNew} onSelect={handleSelect} />

<CampaignProgressSheet bind:open={sheetOpen} job={sheetJob} />

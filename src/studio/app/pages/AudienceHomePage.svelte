<script lang="ts">
	import { AudienceHome } from '@mdfriday/ui/audience-home';
	import type { AudienceMetric, AudiencePersonRow } from '@mdfriday/ui/audience-shared';
	import { loadAudienceOverview } from '../adapters/audience';

	interface Props {
		onSelectPerson: (person: AudiencePersonRow) => void;
	}

	let { onSelectPerson }: Props = $props();

	let metrics = $state<AudienceMetric[]>([]);
	let people = $state<AudiencePersonRow[]>([]);
	let loading = $state(true);

	$effect(() => {
		let cancelled = false;
		loading = true;
		void loadAudienceOverview()
			.then((overview) => {
				if (cancelled) return;
				metrics = overview.metrics;
				people = overview.people;
			})
			.catch((error) => {
				console.log('[studio]', 'audience-load-failed', error);
				if (cancelled) return;
				metrics = [];
				people = [];
			})
			.finally(() => {
				if (!cancelled) loading = false;
			});
		return () => {
			cancelled = true;
		};
	});
</script>

<AudienceHome {metrics} {people} {loading} {onSelectPerson} />

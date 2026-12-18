<script lang="ts">
	import { AudiencePerson } from '@mdfriday/ui/audience-person';
	import type { AudiencePersonDetail } from '@mdfriday/ui/audience-shared';
	import { loadAudiencePerson } from '../adapters/audience';

	interface Props {
		personId: string;
		onBack: () => void;
	}

	let { personId, onBack }: Props = $props();

	let person = $state<AudiencePersonDetail | null>(null);
	let loading = $state(true);
	let missing = $state(false);

	$effect(() => {
		const id = personId;
		let cancelled = false;
		loading = true;
		missing = false;
		person = null;
		void loadAudiencePerson(id)
			.then((next) => {
				if (cancelled || id !== personId) return;
				if (!next) {
					missing = true;
					return;
				}
				person = next;
			})
			.catch((error) => {
				console.log('[studio]', 'audience-person-failed', error);
				if (!cancelled && id === personId) missing = true;
			})
			.finally(() => {
				if (!cancelled && id === personId) loading = false;
			});
		return () => {
			cancelled = true;
		};
	});
</script>

{#if loading}
	<p class="audience-person-state">Loading contact…</p>
{:else if missing || !person}
	<section class="audience-person-state">
		<button type="button" class="audience-person-back" onclick={onBack}>← Audience</button>
		<p>Contact not found.</p>
	</section>
{:else}
	<AudiencePerson {person} {onBack} />
{/if}

<style>
	.audience-person-state {
		margin: 0;
		font-size: 0.9375rem;
		color: var(--muted-foreground, #64748b);
	}

	.audience-person-back {
		display: block;
		border: 0;
		background: transparent;
		padding: 0;
		margin: 0 0 0.75rem;
		font: inherit;
		font-size: 0.875rem;
		color: var(--muted-foreground, #64748b);
		cursor: pointer;
	}

	.audience-person-back:hover {
		color: var(--foreground, #0f172a);
		text-decoration: underline;
	}
</style>

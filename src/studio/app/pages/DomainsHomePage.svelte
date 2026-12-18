<script lang="ts">
	import { Button } from '@mdfriday/ui/button';
	import { DomainTable, type DomainRow } from '@mdfriday/ui/domain-table';

	interface Props {
		domains: DomainRow[];
		loading?: boolean;
		onAdd?: () => void;
		onSelect?: (domain: DomainRow) => void;
	}

	let { domains, loading = false, onAdd, onSelect }: Props = $props();
</script>

<section class="domains-page" aria-labelledby="domains-heading">
	<header class="domains-page__header">
		<div class="domains-page__intro">
			<h1 id="domains-heading" class="domains-page__title">Domains</h1>
			<p class="domains-page__desc">
				Domains your team bought through MDFriday or hosts on <strong>MDFriday DNS</strong>.
			</p>
		</div>
		<div class="domains-page__actions">
			<Button size="lg" class="rounded-full px-4 font-semibold" onclick={onAdd}>
				+ Add a domain
			</Button>
		</div>
	</header>

	<DomainTable {domains} {loading} onSelect={onSelect} />
</section>

<style>
	.domains-page__header {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
		gap: 1rem 1.5rem;
		margin-bottom: 1.75rem;
	}

	.domains-page__title {
		margin: 0 0 0.4rem;
		font-size: 1.75rem;
		font-weight: 600;
		letter-spacing: -0.03em;
		color: var(--foreground, #0f172a);
	}

	.domains-page__desc {
		margin: 0;
		max-width: 36rem;
		font-size: 0.9375rem;
		color: var(--muted-foreground, #64748b);
	}

	.domains-page__actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
</style>

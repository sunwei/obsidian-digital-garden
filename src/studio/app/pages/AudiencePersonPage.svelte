<script lang="ts">
	import { AudiencePerson } from '@mdfriday/ui/audience-person';
	import type { AudiencePersonDetail } from '@mdfriday/ui/audience-shared';
	import { loadAudiencePerson, loadCachedAudiencePerson } from '../adapters/audience';
	import type FridayPlugin from '../../../main';
	import { studioT } from '../i18n';

	interface Props {
		plugin: FridayPlugin;
		i18nTick?: number;
		personId: string;
		onBack: () => void;
	}

	let { plugin, i18nTick = 0, personId, onBack }: Props = $props();
	const t = $derived.by(() => {
		void i18nTick;
		return (key: string) => studioT(plugin, key);
	});

	let person = $state<AudiencePersonDetail | null>(null);
	let loading = $state(true);
	let missing = $state(false);

	$effect(() => {
		const id = personId;
		let cancelled = false;
		let refreshed = false;
		loading = true;
		missing = false;
		person = null;
		void loadCachedAudiencePerson(plugin, id).then((cached) => {
			if (cancelled || id !== personId || refreshed || !cached) return;
			person = cached;
			loading = false;
		});
		void loadAudiencePerson(plugin, id)
			.then((next) => {
				if (cancelled || id !== personId) return;
				refreshed = true;
				if (!next) {
					missing = true;
					return;
				}
				person = next;
			})
			.catch((error) => {
				console.log('[studio]', 'audience-person-failed', error);
				if (!cancelled && id === personId && !person) missing = true;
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
	<p class="audience-person-state">{t('audience_loading_contact')}</p>
{:else if missing || !person}
	<section class="audience-person-state">
		<button type="button" class="audience-person-back" onclick={onBack}>{t('audience_back')}</button>
		<p>{t('audience_not_found')}</p>
	</section>
{:else}
	<AudiencePerson
		{person}
		{onBack}
		copy={{
			back: t('audience_back'),
			personTypes: t('audience_person_types'),
			noTags: t('audience_no_tags'),
			orders: t('audience_orders'),
			ordersDescription: t('audience_orders_desc'),
			noOrders: t('audience_no_orders'),
			order: t('audience_col_order'),
			amount: t('audience_col_amount'),
			status: t('audience_col_status'),
			placed: t('audience_col_placed'),
			access: t('audience_access'),
			accessDescription: t('audience_access_desc'),
			noAccess: t('audience_no_access'),
			resource: t('audience_col_resource'),
			type: t('audience_col_type'),
			key: t('audience_col_key'),
			granted: t('audience_col_granted'),
			tagSubscriber: t('audience_tag_subscriber'),
			tagCustomer: t('audience_tag_customer'),
			tagMember: t('audience_tag_member'),
			kindPdf: t('audience_kind_pdf'),
			kindFolder: t('audience_kind_folder'),
			kindPage: t('audience_kind_page'),
			kindOther: t('audience_kind_other')
		}}
	/>
{/if}

<style>
	.audience-person-state {
		margin: 0;
		font-size: 0.9375rem;
		color: var(--mdf-muted-foreground);
	}

	.audience-person-back {
		display: block;
		border: 0;
		background: transparent;
		padding: 0;
		margin: 0 0 0.75rem;
		font: inherit;
		font-size: 0.875rem;
		color: var(--mdf-muted-foreground);
		cursor: pointer;
	}

	.audience-person-back:hover {
		color: var(--mdf-foreground);
		text-decoration: underline;
	}
</style>

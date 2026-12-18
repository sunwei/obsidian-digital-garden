<script lang="ts">
	import { GrantAccessFlow } from '@mdfriday/ui/grant-access-flow';
	import type {
		AccessPersonSuggestion,
		AccessResourceChoice,
		GrantAccessDraft,
		GrantAccessResult
	} from '@mdfriday/ui/access-shared';
	import {
		createGrantedAccessKey,
		loadGrantAccessOptions
	} from '../adapters/grant-access';

	interface Props {
		onBack: () => void;
		onCreated?: (result: GrantAccessResult) => void;
	}

	let { onBack, onCreated }: Props = $props();

	let people = $state<AccessPersonSuggestion[]>([]);
	let resources = $state<AccessResourceChoice[]>([]);
	let busy = $state(false);
	let error = $state('');
	let result = $state<GrantAccessResult | null>(null);

	$effect(() => {
		let cancelled = false;
		void loadGrantAccessOptions()
			.then((options) => {
				if (cancelled) return;
				people = options.people;
				resources = options.resources;
			})
			.catch((err) => {
				console.log('[studio]', 'grant-options-failed', err);
				if (!cancelled) error = 'Failed to load grant options.';
			});
		return () => {
			cancelled = true;
		};
	});

	async function onGrant(draft: GrantAccessDraft) {
		busy = true;
		error = '';
		try {
			const created = await createGrantedAccessKey(draft);
			if (created.ok === false) {
				error = created.message;
				return;
			}
			result = created.result;
			onCreated?.(created.result);
			console.log('[studio]', 'access-key-created', created.result.keyId);
		} catch (err) {
			error = err instanceof Error ? err.message : 'Could not create access key.';
		} finally {
			busy = false;
		}
	}

	async function onCopySecret(secret: string) {
		try {
			await navigator.clipboard.writeText(secret);
			console.log('[studio]', 'access-secret-copied');
		} catch (err) {
			console.log('[studio]', 'access-secret-copy-failed', err);
			error = 'Could not copy secret to clipboard.';
		}
	}
</script>

<GrantAccessFlow
	{people}
	{resources}
	{busy}
	{error}
	{result}
	{onBack}
	{onGrant}
	{onCopySecret}
	onDone={onBack}
/>

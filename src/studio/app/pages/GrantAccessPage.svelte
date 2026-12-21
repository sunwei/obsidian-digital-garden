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

	import type FridayPlugin from '../../../main';
	import { studioT } from '../i18n';
	import { accessKeyEditorCopy, productResourceChecklistCopy } from '../copy';

	interface Props {
		plugin: FridayPlugin;
		i18nTick?: number;
		onBack: () => void;
		onCreated?: (result: GrantAccessResult) => void;
	}

	let { plugin, i18nTick = 0, onBack, onCreated }: Props = $props();
	const t = $derived.by(() => {
		void i18nTick;
		return (key: string, params?: Record<string, string | number>) => studioT(plugin, key, params);
	});
	const editorCopy = $derived(accessKeyEditorCopy(t));
	const checklistCopy = $derived(productResourceChecklistCopy(t));

	let people = $state<AccessPersonSuggestion[]>([]);
	let resources = $state<AccessResourceChoice[]>([]);
	let busy = $state(false);
	let error = $state('');
	let result = $state<GrantAccessResult | null>(null);

	$effect(() => {
		let cancelled = false;
		let refreshed = false;
		void loadGrantAccessOptions(plugin, { cachedOnly: true }).then((options) => {
			if (cancelled || refreshed || !options) return;
			people = options.people;
			resources = options.resources;
		});
		void loadGrantAccessOptions(plugin)
			.then((options) => {
				if (cancelled || !options) return;
				refreshed = true;
				people = options.people;
				resources = options.resources;
			})
			.catch((err) => {
				console.log('[studio]', 'grant-options-failed', err);
				if (!cancelled) error = t('access_grant_failed_options');
			});
		return () => {
			cancelled = true;
		};
	});

	async function onGrant(draft: GrantAccessDraft) {
		busy = true;
		error = '';
		try {
			const created = await createGrantedAccessKey(plugin, draft);
			if (created.ok === false) {
				error = created.message;
				return;
			}
			result = created.result;
			onCreated?.(created.result);
			console.log('[studio]', 'access-key-created', created.result.keyId);
		} catch (err) {
			error = err instanceof Error ? err.message : t('access_create_failed');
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
			error = t('access_copy_secret_failed');
		}
	}
</script>

<GrantAccessFlow
	copy={editorCopy}
	{checklistCopy}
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

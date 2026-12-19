<script lang="ts">
	import {
		ManageAccess,
		type ManageAccessKeyItem
	} from '@mdfriday/ui/manage-access';
	import type {
		AccessKeyEditorDraft,
		AccessPersonSuggestion,
		AccessResourceChoice,
		GrantAccessResult
	} from '@mdfriday/ui/access-shared';
	import type { AudiencePersonDraft, AudiencePersonRow } from '@mdfriday/ui/audience-shared';
	import { Notice } from 'obsidian';
	import type FridayPlugin from '../../../main';
	import type { StudioAppItem } from '../adapters/projects';
	import { createAudiencePerson, loadAudiencePeople } from '../adapters/audience';
	import {
		createStudioAccessKey,
		loadStudioAccessEditorOptions,
		loadStudioAccessKeys,
		saveStudioAccessKey
	} from '../adapters/manage-access';

	interface Props {
		plugin: FridayPlugin;
		app: StudioAppItem;
		onClose: () => void;
		onBackToHub: () => void;
	}

	let { plugin, app, onClose, onBackToHub }: Props = $props();

	let keys = $state<ManageAccessKeyItem[]>([]);
	let resources = $state<AccessResourceChoice[]>([]);
	let people = $state<AccessPersonSuggestion[]>([]);
	let loading = $state(true);
	let saving = $state(false);
	let creatingPerson = $state(false);
	let error = $state('');
	let personError = $state('');
	let result = $state<GrantAccessResult | null>(null);

	const appId = $derived(app.id);
	const appName = $derived(app.name);

	async function reloadKeys() {
		keys = await loadStudioAccessKeys(plugin, app.name);
	}

	async function reloadPeople() {
		const rows = await loadAudiencePeople();
		people = rows.map((p) => ({ id: p.id, email: p.email, name: p.name }));
	}

	$effect(() => {
		const id = appId;
		const projectName = appName;
		let cancelled = false;
		loading = true;
		error = '';
		result = null;
		void Promise.all([
			loadStudioAccessKeys(plugin, projectName),
			loadStudioAccessEditorOptions(plugin, projectName)
		])
			.then(([nextKeys, options]) => {
				if (cancelled || id !== appId) return;
				keys = nextKeys;
				resources = options.resources;
				people = options.people;
			})
			.catch((err) => {
				console.log('[studio]', 'manage-access-load-failed', err);
				if (cancelled || id !== appId) return;
				keys = [];
				resources = [];
				people = [];
				error = 'Failed to load access keys.';
			})
			.finally(() => {
				if (!cancelled && id === appId) loading = false;
			});
		return () => {
			cancelled = true;
		};
	});

	async function onCreate(draft: AccessKeyEditorDraft) {
		saving = true;
		error = '';
		try {
			const created = await createStudioAccessKey(plugin, app.name, draft);
			if (created.ok === false) {
				error = created.message;
				return false;
			}
			result = created.result;
			await reloadKeys();
			console.log('[studio]', 'manage-access-key-created', app.name, created.result.keyId);
			return true;
		} finally {
			saving = false;
		}
	}

	async function onSave(draft: AccessKeyEditorDraft) {
		saving = true;
		error = '';
		try {
			const saved = await saveStudioAccessKey(plugin, app.name, draft);
			if (saved.ok === false) {
				error = saved.message;
				return false;
			}
			await reloadKeys();
			console.log('[studio]', 'manage-access-key-saved', app.name, saved.key.id);
			return true;
		} finally {
			saving = false;
		}
	}

	async function onCreatePerson(draft: AudiencePersonDraft): Promise<AudiencePersonRow | null> {
		creatingPerson = true;
		personError = '';
		try {
			const created = await createAudiencePerson(draft);
			if (created.ok === false) {
				personError = created.message;
				return null;
			}
			await reloadPeople();
			console.log('[studio]', 'audience-person-created', created.person.id);
			return created.person;
		} finally {
			creatingPerson = false;
		}
	}

	async function onCopySecret(secret: string) {
		try {
			await navigator.clipboard.writeText(secret);
			new Notice('Access key copied');
		} catch {
			new Notice('Could not copy access key');
		}
	}
</script>

<ManageAccess
	{keys}
	{resources}
	{people}
	{loading}
	{saving}
	{creatingPerson}
	{error}
	{personError}
	{result}
	{onClose}
	{onBackToHub}
	{onCreate}
	{onSave}
	{onCreatePerson}
	{onCopySecret}
	onResetResult={() => {
		result = null;
		error = '';
	}}
/>

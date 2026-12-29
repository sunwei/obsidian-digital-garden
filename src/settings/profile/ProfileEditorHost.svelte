<script lang="ts">
	import { Notice } from 'obsidian';
	import { MdfUI } from '@mdfriday/ui/root';
	import {
		ProfileEditor,
		type ProfileEditorValue,
		type ProfileSocialPlatform
	} from '@mdfriday/ui/profile-editor';
	import type FridayPlugin from '../../main';
	import { normalizeStoreProfile, type StoreProfile } from '../../commerce/commerce-core';
	import { userBrandPath } from '../../branding/brand-path';
	import { listVaultImageChoices, vaultImageSrc } from '../../branding/pick-vault-image';
	import { uiT } from '../domains/domain-view';
	import { studioT } from '../../studio/app/i18n';
	import { untrack } from 'svelte';
	import {
		PROFILE_SOCIAL_PLATFORMS,
		socialLinkFromSuffix,
		socialSuffixFromLink
	} from './social-platforms';

	interface Props {
		plugin: FridayPlugin;
		onChanged?: () => void;
		onClose?: () => void;
	}

	let { plugin, onChanged, onClose }: Props = $props();

	const t = untrack(() => uiT(plugin));

	function buildSocials(profile: StoreProfile): Record<string, string> {
		const out: Record<string, string> = {};
		for (const platform of PROFILE_SOCIAL_PLATFORMS) {
			const link = profile.socials.find((item) => item.id === platform.id)?.link ?? '';
			out[platform.id] = socialSuffixFromLink(platform, link);
		}
		return out;
	}

	const initial = untrack(() => normalizeStoreProfile(plugin.settings.storeProfile));
	let value = $state<ProfileEditorValue>({
		displayName: initial.displayName,
		bio: initial.bio,
		avatar: initial.avatar,
		postalAddress: untrack(() => plugin.settings.newsletterPostalAddress ?? ''),
		socials: buildSocials(initial)
	});
	let saving = $state(false);
	let error = $state('');

	const platforms: ProfileSocialPlatform[] = PROFILE_SOCIAL_PLATFORMS.map((platform) => ({
		id: platform.id,
		label: platform.prefixLabel || platform.placeholder,
		prefixLabel: platform.prefixLabel,
		placeholder: platform.placeholder
	}));

	const images = untrack(() => listVaultImageChoices(plugin.app));

	function avatarSrc(path: string): string {
		const raw = path.trim();
		if (!raw) return '';
		if (/^https?:\/\//i.test(raw) || raw.startsWith('data:')) return raw;
		return vaultImageSrc(plugin.app, raw.replace(/^\/+/, '')) || '';
	}

	const preview = $derived(avatarSrc(value.avatar));

	const copy = {
		title: t('profile_heading'),
		description: t('profile_manage_desc'),
		profileSection: t('profile_section_profile'),
		displayName: t('profile_display_name'),
		displayNamePlaceholder: t('profile_display_name_ph'),
		bio: t('profile_bio'),
		bioPlaceholder: t('profile_bio_ph'),
		postalAddress: untrack(() => studioT(plugin, 'campaigns_address')),
		postalAddressPlaceholder: untrack(() => studioT(plugin, 'profile_address_ph')),
		postalAddressHint: untrack(() => studioT(plugin, 'profile_address_hint')),
		avatar: t('profile_avatar'),
		addPhoto: t('profile_add_photo'),
		replacePhoto: t('profile_replace_photo'),
		clear: t('brand_clear'),
		notSet: untrack(() => studioT(plugin, 'manage_not_set')),
		socials: t('profile_socials'),
		dialogDescription: untrack(() => studioT(plugin, 'search_images')),
		dialogPlaceholder: t('brand_pick_placeholder'),
		dialogEmpty: t('brand_pick_empty'),
		dialogNoMatch: t('brand_pick_no_match'),
		cancel: t('domains_cancel'),
		save: t('profile_save'),
		saving: untrack(() => studioT(plugin, 'manage_saving'))
	};

	function change(next: ProfileEditorValue) {
		if (next.avatar && next.avatar !== value.avatar && !userBrandPath(next.avatar)) {
			error = t('brand_reserved_name');
			return;
		}
		error = '';
		value = next;
	}

	async function save() {
		if (saving) return;
		saving = true;
		try {
			const socials: StoreProfile['socials'] = [];
			for (const platform of PROFILE_SOCIAL_PLATFORMS) {
				const link = socialLinkFromSuffix(platform, value.socials[platform.id] || '');
				if (link) socials.push({ id: platform.id, link });
			}
			const next = normalizeStoreProfile({
				...initial,
				handle: '',
				displayName: value.displayName.trim(),
				bio: value.bio.trim(),
				avatar: value.avatar.trim(),
				socials
			});
			plugin.settings.storeProfile = next;
			plugin.settings.newsletterPostalAddress = (value.postalAddress ?? '').trim();
			await plugin.saveSettings();
			onChanged?.();
			new Notice(t('profile_saved'), 2000);
			onClose?.();
		} finally {
			saving = false;
		}
	}
</script>

<MdfUI theme="obsidian" class="mdf-profile-editor-host">
	<ProfileEditor
		{value}
		{platforms}
		avatarSrc={preview}
		{images}
		{saving}
		{error}
		{copy}
		onChange={change}
		onSave={save}
		onCancel={() => onClose?.()}
	/>
</MdfUI>

<style>
	:global(.mdf-profile-editor-host) {
		display: flex;
		flex-direction: column;
		min-height: 0;
	}

	:global(.mdf-profile-editor-host > .mdf-ui-layer) {
		position: fixed;
		z-index: 1000;
	}
</style>

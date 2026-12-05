<script lang="ts">
	import { Notice } from 'obsidian';
	import type FridayPlugin from '../../main';
	import { normalizeStoreProfile, type StoreProfile } from '../../commerce/commerce-core';
	import { userBrandPath } from '../../branding/brand-path';
	import { pickVaultImage, vaultImageSrc } from '../../branding/pick-vault-image';
	import { uiT } from '../../settings/domains/domain-view';
	import {
		PROFILE_SOCIAL_PLATFORMS,
		socialLinkFromSuffix,
		socialSuffixFromLink,
		type SocialPlatform,
	} from '../../settings/profile/social-platforms';

	export let plugin: FridayPlugin;
	export let onChanged: () => void = () => {};
	export let onClose: () => void = () => {};

	$: t = uiT(plugin);

	let draft: StoreProfile = normalizeStoreProfile(plugin.settings.storeProfile);
	let saving = false;
	/** Editable social suffixes keyed by platform id. */
	let socialDraft: Record<string, string> = buildSocialDraft(draft);

	$: avatarPreview = avatarSrc(draft.avatar);

	function buildSocialDraft(profile: StoreProfile): Record<string, string> {
		const out: Record<string, string> = {};
		for (const p of PROFILE_SOCIAL_PLATFORMS) {
			const link = profile.socials.find((s) => s.id === p.id)?.link ?? '';
			out[p.id] = socialSuffixFromLink(p, link);
		}
		return out;
	}

	function avatarSrc(path: string): string {
		const raw = (path || '').trim();
		if (!raw) return '';
		if (/^https?:\/\//i.test(raw) || raw.startsWith('data:')) return raw;
		return vaultImageSrc(plugin.app, raw.replace(/^\/+/, '')) || '';
	}

	async function pickAvatar() {
		const picked = await pickVaultImage(plugin.app, {
			title: t('profile_avatar'),
			empty: t('brand_pick_empty'),
			placeholder: t('brand_pick_placeholder'),
			noMatch: t('brand_pick_no_match'),
		});
		if (!picked) return;
		if (!userBrandPath(picked)) {
			new Notice(t('brand_reserved_name'));
			return;
		}
		draft = { ...draft, avatar: picked };
	}

	function clearAvatar() {
		draft = { ...draft, avatar: '' };
	}

	function setSocialSuffix(platform: SocialPlatform, value: string) {
		socialDraft = { ...socialDraft, [platform.id]: value };
	}

	function collectSocials(): StoreProfile['socials'] {
		const socials: StoreProfile['socials'] = [];
		for (const p of PROFILE_SOCIAL_PLATFORMS) {
			const link = socialLinkFromSuffix(p, socialDraft[p.id] || '');
			if (link) socials.push({ id: p.id, link });
		}
		return socials;
	}

	async function save() {
		if (saving) return;
		saving = true;
		try {
			const next = normalizeStoreProfile({
				...draft,
				handle: '',
				displayName: draft.displayName.trim(),
				bio: draft.bio.trim(),
				avatar: draft.avatar.trim(),
				socials: collectSocials(),
			});
			plugin.settings.storeProfile = next;
			await plugin.saveSettings();
			draft = next;
			socialDraft = buildSocialDraft(next);
			onChanged();
			new Notice(t('profile_saved'), 2000);
			onClose();
		} finally {
			saving = false;
		}
	}
</script>

<div class="mdf-profile-modal">
	<header class="mdf-profile-modal__head">
		<div>
			<h2 class="mdf-profile-modal__title">{t('profile_heading')}</h2>
			<p class="mdf-profile-modal__desc">{t('profile_manage_desc')}</p>
		</div>
		<button type="button" class="mod-cta" disabled={saving} on:click={() => void save()}>
			{t('profile_save')}
		</button>
	</header>

	<section class="mdf-profile-section">
		<div class="mdf-profile-section__label">{t('profile_section_profile')}</div>

		<div class="mdf-profile-identity">
			<div class="mdf-profile-avatar-wrap">
				<button
					type="button"
					class="mdf-profile-avatar"
					class:is-empty={!avatarPreview}
					aria-label={t('profile_avatar')}
					on:click={() => void pickAvatar()}
				>
					{#if avatarPreview}
						<img src={avatarPreview} alt="" />
					{:else}
						<span class="mdf-profile-avatar__ph" aria-hidden="true"></span>
					{/if}
				</button>
				{#if draft.avatar}
					<button
						type="button"
						class="mdf-profile-avatar__clear"
						aria-label={t('brand_clear')}
						on:click={clearAvatar}>×</button
					>
				{/if}
			</div>

			<div class="mdf-profile-identity__main">
				<input
					class="mdf-profile-input"
					type="text"
					placeholder={t('profile_display_name_ph')}
					bind:value={draft.displayName}
				/>
				<button type="button" class="mdf-profile-replace" on:click={() => void pickAvatar()}>
					{draft.avatar ? t('profile_replace_photo') : t('profile_add_photo')}
				</button>
			</div>
		</div>

		<textarea
			class="mdf-profile-input mdf-profile-bio"
			rows="3"
			placeholder={t('profile_bio_ph')}
			bind:value={draft.bio}
		></textarea>
	</section>

	<section class="mdf-profile-section">
		<div class="mdf-profile-section__label">{t('profile_socials')}</div>
		<div class="mdf-profile-social-list">
			{#each PROFILE_SOCIAL_PLATFORMS as platform (platform.id)}
				<div class="mdf-profile-social-row">
					<span
						class="mdf-profile-social-icon"
						style="--mdf-social-color: {platform.color}"
						aria-hidden="true"
					>
						{platform.id.slice(0, 1).toUpperCase()}
					</span>
					<div class="mdf-profile-social-field">
						{#if platform.prefixLabel}
							<span class="mdf-profile-social-prefix">{platform.prefixLabel}</span>
						{/if}
						<input
							class="mdf-profile-social-input"
							type="text"
							placeholder={platform.placeholder}
							value={socialDraft[platform.id] || ''}
							on:input={(e) => setSocialSuffix(platform, e.currentTarget.value)}
						/>
					</div>
				</div>
			{/each}
		</div>
	</section>
</div>

<style>
	.mdf-profile-modal {
		display: flex;
		flex-direction: column;
		gap: 18px;
		/* Let Obsidian .modal-content be the only scroller — no nested overflow. */
		overflow: visible;
	}
	.mdf-profile-modal__head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
	}
	.mdf-profile-modal__title {
		margin: 0;
		font-size: 18px;
		font-weight: 650;
		letter-spacing: -0.02em;
	}
	.mdf-profile-modal__desc {
		margin: 4px 0 0;
		font-size: 12px;
		color: var(--text-muted);
		line-height: 1.4;
	}
	.mdf-profile-section {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.mdf-profile-section__label {
		font-size: 11px;
		font-weight: 650;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--text-muted);
	}
	.mdf-profile-identity {
		display: flex;
		align-items: flex-start;
		gap: 12px;
	}
	.mdf-profile-avatar-wrap {
		position: relative;
		flex: 0 0 auto;
	}
	.mdf-profile-avatar {
		width: 72px;
		height: 72px;
		padding: 0;
		border: 1px solid var(--background-modifier-border);
		border-radius: 50%;
		background: var(--background-secondary);
		overflow: hidden;
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.mdf-profile-avatar img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}
	.mdf-profile-avatar__ph {
		width: 28px;
		height: 28px;
		opacity: 0.45;
		background: center / contain no-repeat
			url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2386868b' stroke-width='1.6'%3E%3Ccircle cx='12' cy='8' r='3.5'/%3E%3Cpath d='M5 19c1.5-3.5 4-5 7-5s5.5 1.5 7 5'/%3E%3C/svg%3E");
	}
	.mdf-profile-avatar__clear {
		position: absolute;
		top: -4px;
		right: -4px;
		width: 20px;
		height: 20px;
		padding: 0;
		border: 1px solid var(--background-modifier-border);
		border-radius: 50%;
		background: var(--background-primary);
		color: var(--text-muted);
		font-size: 14px;
		line-height: 1;
		cursor: pointer;
	}
	.mdf-profile-identity__main {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 8px;
	}
	.mdf-profile-input {
		box-sizing: border-box;
		width: 100%;
		margin: 0;
		/* Room for Obsidian/focus ring so hover/focus is not clipped. */
		outline-offset: 2px;
	}
	.mdf-profile-bio {
		min-height: 88px;
		resize: vertical;
	}
	.mdf-profile-replace {
		margin: 0;
		padding: 4px 10px;
		min-height: 0;
		height: auto;
		border: 1px solid var(--background-modifier-border);
		border-radius: 8px;
		background: var(--background-primary);
		color: var(--text-normal);
		font-size: 12px;
		cursor: pointer;
	}
	.mdf-profile-replace:hover {
		background: var(--background-modifier-hover);
	}
	.mdf-profile-social-list {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.mdf-profile-social-row {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.mdf-profile-social-icon {
		flex: 0 0 28px;
		width: 28px;
		height: 28px;
		border-radius: 8px;
		background: var(--mdf-social-color, #64748b);
		color: #fff;
		font-size: 12px;
		font-weight: 700;
		display: inline-flex;
		align-items: center;
		justify-content: center;
	}
	.mdf-profile-social-field {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 0;
		box-sizing: border-box;
		min-height: var(--input-height);
		padding: 0 10px;
		border: 1px solid var(--background-modifier-border);
		border-radius: 10px;
		background: var(--background-modifier-form-field, var(--background-primary));
		/* Keep hover/focus ring visible */
		outline-offset: 2px;
	}
	.mdf-profile-social-field:focus-within {
		box-shadow: 0 0 0 2px var(--background-modifier-border-focus, var(--interactive-accent));
		border-color: var(--interactive-accent);
	}
	.mdf-profile-social-prefix {
		flex: 0 0 auto;
		font-size: 12px;
		color: var(--text-muted);
		white-space: nowrap;
		user-select: none;
	}
	.mdf-profile-social-input {
		flex: 1;
		min-width: 0;
		margin: 0;
		padding: 0 0 0 2px;
		border: none !important;
		box-shadow: none !important;
		background: transparent !important;
		height: auto;
		min-height: 0;
		outline: none !important;
	}
</style>

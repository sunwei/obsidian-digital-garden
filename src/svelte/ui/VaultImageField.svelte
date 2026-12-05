<script lang="ts">
	import type { App } from 'obsidian';
	import { pickVaultImage, vaultImageSrc } from '../../branding/pick-vault-image';

	/** Shared vault image field: preview + search picker + clear (logo / favicon / avatar). */
	export let app: App;
	export let label: string;
	export let value = '';
	export let sizeHint = '';
	export let pickTitle = '';
	export let pickEmpty = '';
	export let pickPlaceholder = '';
	export let pickNoMatch = '';
	export let chooseLabel = 'Choose';
	export let clearLabel = 'Clear';
	export let ariaLabel = '';
	/** `sm` for favicon-sized frame. */
	export let size: 'md' | 'sm' = 'md';
	export let disabled = false;
	export let onChange: (next: string) => void = () => {};
	/** Optional gate after pick (e.g. reject theme-default favicon.svg). Return false to abort. */
	export let validatePick: ((vaultPath: string) => boolean) | null = null;

	$: preview = previewSrc(value);
	$: frameClass = size === 'sm' ? 'vault-image-frame vault-image-frame--sm' : 'vault-image-frame';

	function previewSrc(path: string): string {
		const raw = (path || '').trim();
		if (!raw) return '';
		if (/^https?:\/\//i.test(raw) || raw.startsWith('data:')) return raw;
		return vaultImageSrc(app, raw.replace(/^\/+/, '')) || '';
	}

	async function onPick() {
		if (disabled) return;
		const picked = await pickVaultImage(app, {
			title: pickTitle || label,
			empty: pickEmpty,
			placeholder: pickPlaceholder,
			noMatch: pickNoMatch,
		});
		if (!picked) return;
		if (validatePick && !validatePick(picked)) return;
		onChange(picked);
	}

	function onClear() {
		if (disabled) return;
		onChange('');
	}
</script>

<div class="vault-image-field" class:is-disabled={disabled}>
	{#if label}
		<div class="vault-image-field__label">{label}</div>
	{/if}
	<div class="vault-image-field__row">
		<button
			type="button"
			class={frameClass}
			class:is-empty={!preview}
			aria-label={ariaLabel || label}
			disabled={disabled}
			on:click={onPick}
		>
			{#if preview}
				<img src={preview} alt="" />
			{:else}
				<span class="vault-image-placeholder" aria-hidden="true"></span>
			{/if}
		</button>
		<div class="vault-image-field__actions">
			<button type="button" class="vault-image-choose" disabled={disabled} on:click={onPick}>
				<svg
					viewBox="0 0 16 16"
					width="14"
					height="14"
					fill="none"
					stroke="currentColor"
					stroke-width="1.6"
					aria-hidden="true"
					><path d="M8 11V3M5 5.5 8 2.5 11 5.5" /><path
						d="M2.5 11v2a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-2"
					/></svg
				>
				{chooseLabel}
			</button>
			{#if sizeHint}
				<p class="vault-image-hint">{sizeHint}</p>
			{/if}
			{#if value}
				<div class="vault-image-path">{value}</div>
				<button type="button" class="vault-image-clear" disabled={disabled} on:click={onClear}
					>{clearLabel}</button
				>
			{/if}
		</div>
	</div>
</div>

<style>
	.vault-image-field {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
	}
	.vault-image-field.is-disabled {
		opacity: 0.55;
	}
	.vault-image-field__label {
		font-size: 12px;
		font-weight: 600;
		color: var(--text-normal);
	}
	.vault-image-field__row {
		display: flex;
		align-items: flex-start;
		gap: 10px;
	}
	.vault-image-field__actions {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 4px;
		min-width: 0;
		flex: 1;
	}
	:global(.vault-image-frame) {
		width: 72px;
		height: 72px;
		padding: 6px;
		border: 1px dashed var(--background-modifier-border);
		border-radius: 14px;
		background: var(--background-secondary);
		display: flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		overflow: hidden;
		flex: 0 0 auto;
	}
	:global(.vault-image-frame--sm) {
		width: 56px;
		height: 56px;
		border-radius: 12px;
	}
	:global(.vault-image-frame:hover:not(:disabled)) {
		border-color: var(--interactive-accent);
	}
	:global(.vault-image-frame:not(.is-empty)) {
		border-style: solid;
		background: var(--background-primary);
	}
	:global(.vault-image-frame img) {
		width: 100%;
		height: 100%;
		object-fit: contain;
		display: block;
	}
	:global(.vault-image-placeholder) {
		width: 32px;
		height: 32px;
		background: center / 28px 28px no-repeat
			url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2386868b' stroke-width='1.6' stroke-linejoin='round'%3E%3Crect x='3' y='4' width='18' height='16' rx='2'/%3E%3Ccircle cx='8.5' cy='9' r='1.3' fill='%2386868b' stroke='none'/%3E%3Cpath d='M4 17l5-4 3 2.5L14.5 13 20 17.5'/%3E%3C/svg%3E");
	}
	.vault-image-choose {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		margin: 0;
		padding: 5px 10px;
		min-height: 0;
		height: auto;
		border: 1px solid var(--background-modifier-border);
		border-radius: 8px;
		background: var(--background-primary);
		color: var(--text-normal);
		font-size: 12px;
		cursor: pointer;
	}
	.vault-image-choose:hover:not(:disabled) {
		background: var(--background-modifier-hover);
	}
	.vault-image-hint {
		margin: 0;
		font-size: 10px;
		line-height: 1.35;
		color: var(--text-muted);
	}
	.vault-image-path {
		max-width: 100%;
		font-size: 12px;
		line-height: 1.4;
		color: var(--text-muted);
		word-break: break-all;
	}
	.vault-image-clear {
		border: none;
		background: none;
		padding: 0;
		font-size: 12px;
		color: var(--text-accent);
		cursor: pointer;
	}
</style>

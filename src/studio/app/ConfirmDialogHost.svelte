<script lang="ts">
	import { MdfUI } from '@mdfriday/ui/root';
	import { ConfirmDialog } from '@mdfriday/ui/confirm-dialog';

	interface Props {
		title: string;
		message?: string | string[];
		items?: string[];
		confirmText: string;
		cancelText: string;
		warning?: boolean;
		requireText?: string;
		requireTextLabel?: string;
		onResult: (confirmed: boolean) => void;
	}

	let {
		title,
		message = [],
		items = [],
		confirmText,
		cancelText,
		warning = false,
		requireText = '',
		requireTextLabel,
		onResult
	}: Props = $props();

	let open = $state(true);
</script>

<MdfUI theme="obsidian" class="mdf-confirm-dialog-host">
	<ConfirmDialog
		bind:open
		{title}
		{message}
		{items}
		{confirmText}
		{cancelText}
		{warning}
		{requireText}
		{requireTextLabel}
		onConfirm={() => onResult(true)}
		onCancel={() => onResult(false)}
	/>
</MdfUI>

<style>
	:global(.mdf-confirm-dialog-host) {
		position: fixed;
		inset: 0;
		z-index: 1000;
		pointer-events: none;
	}

	:global(.mdf-confirm-dialog-host > .mdf-ui-layer) {
		position: fixed;
		z-index: 1000;
		pointer-events: auto;
	}
</style>

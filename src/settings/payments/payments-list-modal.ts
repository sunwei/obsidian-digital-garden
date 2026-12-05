import { Modal } from 'obsidian';
import { mount, unmount } from 'svelte';
import type FridayPlugin from '../../main';
import PaymentsModalView from '../../svelte/settings/PaymentsModalView.svelte';

export class PaymentsListModal extends Modal {
	private appMount: ReturnType<typeof mount> | null = null;

	constructor(
		private plugin: FridayPlugin,
		private opts: { onChanged?: () => void } = {},
	) {
		super(plugin.app);
	}

	onOpen(): void {
		this.modalEl.addClass('mdf-data-table-modal');
		this.modalEl.addClass('mdf-payments-modal');
		this.setTitle('');
		this.titleEl.empty();
		this.contentEl.empty();
		this.appMount = mount(PaymentsModalView, {
			target: this.contentEl,
			props: {
				plugin: this.plugin,
				onChanged: () => this.opts.onChanged?.(),
			},
		});
	}

	onClose(): void {
		if (this.appMount) {
			void unmount(this.appMount);
			this.appMount = null;
		}
		this.contentEl.empty();
	}
}

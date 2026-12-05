import { Modal } from 'obsidian';
import { mount, unmount } from 'svelte';
import type FridayPlugin from '../main';
import SubscribersModalView from '../svelte/subscribe/SubscribersModalView.svelte';

export class SubscribersListModal extends Modal {
	private appMount: ReturnType<typeof mount> | null = null;

	constructor(
		private plugin: FridayPlugin,
		private opts: {
			projectId: string;
			localSourcePath?: string | null;
			onChanged?: () => void;
		},
	) {
		super(plugin.app);
	}

	onOpen(): void {
		this.modalEl.addClass('mdf-data-table-modal');
		this.setTitle('');
		this.titleEl.empty();
		this.contentEl.empty();
		this.appMount = mount(SubscribersModalView, {
			target: this.contentEl,
			props: {
				plugin: this.plugin,
				projectId: this.opts.projectId,
				localSourcePath: this.opts.localSourcePath ?? null,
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

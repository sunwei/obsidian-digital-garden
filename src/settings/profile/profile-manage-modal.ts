import { Modal } from 'obsidian';
import { mount, unmount } from 'svelte';
import type FridayPlugin from '../../main';
import ProfileModalView from '../../svelte/settings/ProfileModalView.svelte';

export class ProfileManageModal extends Modal {
	private appMount: ReturnType<typeof mount> | null = null;

	constructor(
		private plugin: FridayPlugin,
		private opts: { onChanged?: () => void } = {},
	) {
		super(plugin.app);
	}

	onOpen(): void {
		this.modalEl.addClass('mdf-data-table-modal');
		this.modalEl.addClass('mdf-profile-modal');
		this.setTitle('');
		this.titleEl.empty();
		this.contentEl.empty();
		this.appMount = mount(ProfileModalView, {
			target: this.contentEl,
			props: {
				plugin: this.plugin,
				onChanged: () => this.opts.onChanged?.(),
				onClose: () => this.close(),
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

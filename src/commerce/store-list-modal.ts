import { Modal } from 'obsidian';
import { mount, unmount } from 'svelte';
import type FridayPlugin from '../main';
import StoreModalView from '../svelte/commerce/StoreModalView.svelte';

export type StoreModalTab = 'products' | 'sales';

export class StoreListModal extends Modal {
	private appMount: ReturnType<typeof mount> | null = null;

	constructor(
		private plugin: FridayPlugin,
		private opts: {
			projectId: string;
			projectName: string;
			initialTab?: StoreModalTab;
			onChanged?: () => void;
		},
	) {
		super(plugin.app);
	}

	onOpen(): void {
		this.modalEl.addClass('mdf-data-table-modal');
		this.modalEl.addClass('mdf-store-modal');
		this.setTitle('');
		this.titleEl.empty();
		this.contentEl.empty();
		this.appMount = mount(StoreModalView, {
			target: this.contentEl,
			props: {
				plugin: this.plugin,
				projectId: this.opts.projectId,
				projectName: this.opts.projectName,
				initialTab: this.opts.initialTab ?? 'products',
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

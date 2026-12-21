import { ItemView, type WorkspaceLeaf } from 'obsidian';
import { mount, unmount, type Component } from 'svelte';
import type FridayPlugin from '../main';
import { STUDIO_DISPLAY_NAME, STUDIO_ICON, STUDIO_VIEW_TYPE } from './constants';
import StudioApp from './app/StudioApp.svelte';

export class StudioView extends ItemView {
	plugin: FridayPlugin;
	private appMount: ReturnType<typeof mount> | null = null;

	constructor(leaf: WorkspaceLeaf, plugin: FridayPlugin) {
		super(leaf);
		this.plugin = plugin;
	}

	getViewType(): string {
		return STUDIO_VIEW_TYPE;
	}

	getDisplayText(): string {
		return STUDIO_DISPLAY_NAME;
	}

	getIcon(): string {
		return STUDIO_ICON;
	}

	async onOpen() {
		this.contentEl.empty();
		this.contentEl.addClass('mdfriday-studio-view');

		this.appMount = mount(StudioApp as unknown as Component, {
			target: this.contentEl,
			props: {
				plugin: this.plugin
			}
		});
	}

	async onClose() {
		if (this.appMount) {
			void unmount(this.appMount);
			this.appMount = null;
		}
		await this.plugin.projectServiceManager?.stopPreview('');
	}
}

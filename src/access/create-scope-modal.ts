import { App, Modal, Notice, Setting } from 'obsidian';
import type FridayPlugin from '../main';
import { createScope } from './access-service';

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;

export class CreateScopeModal extends Modal {
	private slug = '';
	private name = '';
	private busy = false;

	constructor(
		app: App,
		private plugin: FridayPlugin,
		private projectName: string,
		private onCreated: () => void,
	) {
		super(app);
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl('h2', { text: this.t('ui.access_scope_create_title') });
		contentEl.createEl('p', {
			text: this.t('ui.access_scope_create_body'),
			cls: 'setting-item-description',
		});

		new Setting(contentEl).setName(this.t('ui.access_scope_slug')).addText((text) => {
			text.setPlaceholder('python').onChange((v) => {
				this.slug = v.trim().toLowerCase();
			});
		});
		new Setting(contentEl).setName(this.t('ui.access_scope_name')).addText((text) => {
			text.setPlaceholder('Python').onChange((v) => {
				this.name = v.trim();
			});
		});
		new Setting(contentEl).addButton((btn) => {
			btn
				.setButtonText(this.t('ui.access_scope_create_submit'))
				.setCta()
				.onClick(() => void this.submit());
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private t(key: string): string {
		return this.plugin.i18n?.t?.(key) ?? key;
	}

	private async submit(): Promise<void> {
		if (this.busy) return;
		if (!SLUG_RE.test(this.slug)) {
			new Notice(this.t('ui.access_scope_invalid_slug'));
			return;
		}
		this.busy = true;
		try {
			const created = await createScope(this.plugin, this.projectName, {
				slug: this.slug,
				...(this.name ? { name: this.name } : {}),
			});
			if (!created) {
				new Notice(this.t('ui.access_scope_create_failed'));
				return;
			}
			new Notice(this.t('ui.access_scope_create_ok'));
			this.onCreated();
			this.close();
		} finally {
			this.busy = false;
		}
	}
}

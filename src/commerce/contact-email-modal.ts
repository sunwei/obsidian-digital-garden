import { App, Modal, Notice, Setting } from 'obsidian';
import type FridayPlugin from '../main';
import { putCommerceSettings } from './commerce-service';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class ContactEmailModal extends Modal {
	private email = '';
	private sender = '';
	private busy = false;

	constructor(
		app: App,
		private plugin: FridayPlugin,
		private projectName: string,
		private onDone: () => void,
		preset?: { email?: string | null; senderName?: string | null },
	) {
		super(app);
		if (preset?.email) this.email = preset.email;
		if (preset?.senderName) this.sender = preset.senderName;
	}

	onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl('h2', { text: this.t('ui.sales_contact_title') });
		contentEl.createEl('p', {
			text: this.t('ui.sales_contact_body'),
			cls: 'setting-item-description',
		});
		new Setting(contentEl).setName(this.t('ui.sales_contact_email')).addText((text) => {
			text.setValue(this.email).onChange((v) => {
				this.email = v.trim();
			});
		});
		new Setting(contentEl).setName(this.t('ui.sales_sender_name')).addText((text) => {
			text.setValue(this.sender).onChange((v) => {
				this.sender = v.trim();
			});
		});
		new Setting(contentEl).addButton((btn) => {
			btn.setButtonText(this.t('ui.sales_contact_save')).setCta().onClick(() => void this.submit());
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
		if (!EMAIL_RE.test(this.email)) {
			new Notice(this.t('ui.sales_invalid_email'));
			return;
		}
		this.busy = true;
		try {
			const result = await putCommerceSettings(this.plugin, this.projectName, {
				contactEmail: this.email,
				...(this.sender ? { senderName: this.sender } : {}),
			});
			if (result.ok === false) {
				new Notice(result.message);
				return;
			}
			new Notice(this.t('ui.sales_contact_saved'));
			this.onDone();
			this.close();
		} finally {
			this.busy = false;
		}
	}
}

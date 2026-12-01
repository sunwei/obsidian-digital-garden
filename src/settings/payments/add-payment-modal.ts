import { App, Modal, Notice, Setting } from 'obsidian';
import type FridayPlugin from '../../main';
import { connectCreem } from '../../commerce/commerce-service';
import {
	availablePaymentProviders,
	paymentProviderById,
	type PaymentProviderDef,
} from '../../commerce/payment-providers';
import { uiT, type UiT } from '../domains/domain-view';

/**
 * Settings ▸ Payments ▸ Add — same shape as DNS AddCredentialModal:
 * provider dropdown + catalog fields + Connect (no short-circuit when only Creem).
 */
export class AddPaymentAccountModal extends Modal {
	private t: UiT;
	private provider: PaymentProviderDef;
	private mode: 'test' | 'live' = 'test';
	private apiKey = '';
	private webhookSecret = '';
	private webhookHint: string | null = null;
	private fieldsEl: HTMLElement | null = null;
	private hintEl: HTMLElement | null = null;
	private statusEl: HTMLElement | null = null;
	private busy = false;

	constructor(
		app: App,
		private plugin: FridayPlugin,
		private onDone: () => void,
	) {
		super(app);
		this.t = uiT(plugin);
		const first = availablePaymentProviders()[0];
		if (!first) {
			throw new Error('no available payment providers');
		}
		this.provider = first;
	}

	onOpen(): void {
		const available = availablePaymentProviders();
		if (available.length === 0) {
			new Notice(this.t('payments_provider_unavailable'));
			this.close();
			return;
		}
		this.provider = available.find((p) => p.id === this.provider.id) ?? available[0];
		this.renderShell();
	}

	onClose(): void {
		this.contentEl.empty();
		this.apiKey = '';
		this.webhookSecret = '';
		this.webhookHint = null;
	}

	private renderShell(): void {
		const { contentEl, t } = this;
		contentEl.empty();
		this.setTitle(t('payments_add'));

		contentEl.createEl('p', {
			text: t('payments_pick_provider'),
			cls: 'setting-item-description',
		});

		const available = availablePaymentProviders();
		new Setting(contentEl).setName(t('payments_provider')).addDropdown((dropdown) => {
			for (const p of available) {
				dropdown.addOption(p.id, t(p.labelKey));
			}
			dropdown.setValue(this.provider.id);
			dropdown.onChange((value) => {
				const def = paymentProviderById(value);
				if (!def || def.status !== 'available') return;
				this.provider = def;
				this.mode = 'test';
				this.apiKey = '';
				this.webhookSecret = '';
				this.webhookHint = null;
				this.renderFields();
			});
		});

		this.fieldsEl = contentEl.createDiv();
		this.renderFields();

		this.hintEl = contentEl.createDiv({ cls: 'setting-item-description' });
		this.hintEl.hide();
		this.statusEl = contentEl.createDiv({ cls: 'setting-item-description mod-warning' });
		this.statusEl.hide();

		new Setting(contentEl)
			.addButton((btn) => btn.setButtonText(t('payments_cancel')).onClick(() => this.close()))
			.addButton((btn) => {
				btn.setButtonText(t('sales_connect_submit')).setCta();
				btn.onClick(() => void this.submit());
			});
	}

	private renderFields(): void {
		if (!this.fieldsEl) return;
		this.fieldsEl.empty();
		const { t, provider } = this;

		this.fieldsEl.createEl('p', {
			text: t(provider.connectBodyKey),
			cls: 'setting-item-description',
		});

		if (provider.fields.includes('mode')) {
			new Setting(this.fieldsEl).setName(t('sales_field_mode')).addDropdown((d) => {
				d.addOption('test', t('sales_mode_test'));
				d.addOption('live', t('sales_mode_live'));
				d.setValue(this.mode);
				d.onChange((v) => {
					this.mode = v === 'live' ? 'live' : 'test';
				});
			});
		}
		if (provider.fields.includes('apiKey')) {
			new Setting(this.fieldsEl).setName(t('sales_field_api_key')).addText((text) => {
				text.inputEl.type = 'password';
				text.inputEl.autocomplete = 'off';
				text.inputEl.spellcheck = false;
				text.setValue(this.apiKey).onChange((v) => {
					this.apiKey = v.trim();
				});
			});
		}
		if (provider.fields.includes('webhookSecret')) {
			new Setting(this.fieldsEl).setName(t('sales_field_webhook_secret')).addText((text) => {
				text.inputEl.type = 'password';
				text.inputEl.autocomplete = 'off';
				text.inputEl.spellcheck = false;
				text.setValue(this.webhookSecret).onChange((v) => {
					this.webhookSecret = v.trim();
				});
			});
		}

		if (this.hintEl) {
			if (this.webhookHint) {
				this.hintEl.setText(`${t('sales_webhook_required')}\n${this.webhookHint}`);
				this.hintEl.show();
			} else {
				this.hintEl.hide();
			}
		}
	}

	private async submit(): Promise<void> {
		if (this.busy) return;
		const { t, provider } = this;
		if (provider.fields.includes('apiKey') && !this.apiKey) {
			this.showError(t('sales_need_api_key'));
			return;
		}
		this.busy = true;
		this.hideError();
		try {
			if (provider.id !== 'creem') {
				this.showError(t('payments_provider_unavailable'));
				return;
			}
			const result = await connectCreem(this.plugin, {
				mode: this.mode,
				apiKey: this.apiKey,
				webhookSecret: this.webhookSecret || null,
			});
			if (result.ok === true) {
				new Notice(t('sales_connected'), 3000);
				this.onDone();
				this.close();
				return;
			}
			if (result.reason === 'webhook_secret_required' && result.webhookUrl) {
				this.webhookHint = result.webhookUrl;
				this.renderFields();
				this.showError(t('sales_webhook_required'));
				return;
			}
			this.showError(result.message || t('sales_connect_failed'));
		} finally {
			this.busy = false;
		}
	}

	private showError(message: string): void {
		if (!this.statusEl) {
			new Notice(message);
			return;
		}
		this.statusEl.setText(message);
		this.statusEl.show();
	}

	private hideError(): void {
		this.statusEl?.hide();
	}
}

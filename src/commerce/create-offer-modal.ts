import { App, Modal, Notice, Setting } from 'obsidian';
import type FridayPlugin from '../main';
import { offerImageUrlForApi, userBrandPath } from '../branding/brand-path';
import { pickVaultImage, vaultImageSrc } from '../branding/pick-vault-image';
import { createOffer, listOfferScopeChoices } from './commerce-service';

export class CreateOfferModal extends Modal {
	private name = '';
	private summary = '';
	/** Vault-relative path from pick (same as logo / favicon / avatar). */
	private imagePath = '';
	private amount = '9.99';
	private currency = 'USD';
	private billing: 'one_time' | 'recurring' = 'one_time';
	private interval: 'month' | 'year' = 'month';
	private grantAll = false;
	private picked = new Set<string>();
	private scopes: Array<{ slug: string; name: string }> = [];
	private busy = false;
	private scopeEl: HTMLElement | null = null;
	private imageEl: HTMLElement | null = null;

	constructor(
		app: App,
		private plugin: FridayPlugin,
		private projectName: string,
		private onDone: () => void,
	) {
		super(app);
	}

	async onOpen(): Promise<void> {
		this.scopes = await listOfferScopeChoices(this.plugin, this.projectName);
		this.render();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private t(key: string, params?: Record<string, string | number>): string {
		return this.plugin.i18n?.t?.(key, params) ?? key;
	}

	private render(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl('h2', { text: this.t('ui.sales_offer_create_title') });
		contentEl.createEl('p', {
			text: this.t('ui.sales_offer_create_body'),
			cls: 'setting-item-description',
		});

		new Setting(contentEl).setName(this.t('ui.sales_offer_name')).addText((text) => {
			text.setValue(this.name).onChange((v) => {
				this.name = v.trim();
			});
		});
		new Setting(contentEl).setName(this.t('ui.sales_offer_summary')).addText((text) => {
			text.setValue(this.summary).onChange((v) => {
				this.summary = v.trim();
			});
		});

		this.imageEl = contentEl.createDiv({ cls: 'mdf-offer-image-field' });
		this.paintImageField();

		this.scopeEl = contentEl.createDiv({ cls: 'mdf-offer-scopes' });
		this.paintScopes();

		new Setting(contentEl).setName(this.t('ui.sales_offer_billing')).addDropdown((d) => {
			d.addOption('one_time', this.t('ui.sales_billing_one_time'));
			d.addOption('recurring', this.t('ui.sales_billing_recurring'));
			d.setValue(this.billing);
			d.onChange((v) => {
				this.billing = v === 'recurring' ? 'recurring' : 'one_time';
				this.render();
			});
		});
		if (this.billing === 'recurring') {
			new Setting(contentEl).setName(this.t('ui.sales_offer_interval')).addDropdown((d) => {
				d.addOption('month', this.t('ui.sales_interval_month'));
				d.addOption('year', this.t('ui.sales_interval_year'));
				d.setValue(this.interval);
				d.onChange((v) => {
					this.interval = v === 'year' ? 'year' : 'month';
				});
			});
		}
		new Setting(contentEl).setName(this.t('ui.sales_offer_amount')).addText((text) => {
			text.setValue(this.amount).onChange((v) => {
				this.amount = v.trim();
			});
		});
		new Setting(contentEl).setName(this.t('ui.sales_offer_currency')).addDropdown((d) => {
			d.addOption('USD', 'USD');
			d.addOption('EUR', 'EUR');
			d.setValue(this.currency);
			d.onChange((v) => {
				this.currency = v === 'EUR' ? 'EUR' : 'USD';
			});
		});

		new Setting(contentEl).addButton((btn) => {
			btn.setButtonText(this.t('ui.sales_offer_create_submit')).setCta().onClick(() => void this.submit());
		});
	}

	private imagePreviewSrc(): string {
		const raw = (this.imagePath || '').trim();
		if (!raw) return '';
		if (/^https?:\/\//i.test(raw) || raw.startsWith('data:')) return raw;
		return vaultImageSrc(this.app, raw.replace(/^\/+/, '')) || '';
	}

	private paintImageField(): void {
		if (!this.imageEl) return;
		this.imageEl.empty();

		const setting = new Setting(this.imageEl)
			.setName(this.t('ui.sales_offer_image'))
			.setDesc(this.t('ui.sales_offer_image_desc'));

		const preview = setting.controlEl.createEl('button', {
			cls: 'mdf-offer-image-preview' + (this.imagePreviewSrc() ? '' : ' is-empty'),
			attr: { type: 'button', 'aria-label': this.t('ui.sales_offer_image') },
		});
		const src = this.imagePreviewSrc();
		if (src) {
			preview.createEl('img', { attr: { src, alt: '' } });
		}
		preview.addEventListener('click', () => void this.pickImage());

		setting.addButton((btn) => {
			btn.setButtonText(this.t('ui.brand_choose')).onClick(() => void this.pickImage());
		});
		if (this.imagePath) {
			setting.descEl.createDiv({
				text: this.imagePath,
				cls: 'mdf-offer-image-path',
			});
			setting.addButton((btn) => {
				btn.setButtonText(this.t('ui.brand_clear')).onClick(() => {
					this.imagePath = '';
					this.paintImageField();
				});
			});
		}
	}

	private async pickImage(): Promise<void> {
		const picked = await pickVaultImage(this.app, {
			title: this.t('ui.sales_offer_image'),
			empty: this.t('ui.brand_pick_empty'),
			placeholder: this.t('ui.brand_pick_placeholder'),
			noMatch: this.t('ui.brand_pick_no_match'),
		});
		if (!picked) return;
		if (!userBrandPath(picked)) {
			new Notice(this.t('ui.brand_reserved_name'));
			return;
		}
		this.imagePath = picked;
		this.paintImageField();
	}

	private paintScopes(): void {
		if (!this.scopeEl) return;
		this.scopeEl.empty();
		this.scopeEl.createDiv({
			text: this.t('ui.sales_offer_scopes'),
			cls: 'setting-item-name',
		});
		if (!this.scopes.length) {
			this.scopeEl.createEl('p', {
				text: this.t('ui.sales_offer_no_scopes'),
				cls: 'setting-item-description',
			});
		}
		new Setting(this.scopeEl).setName(this.t('ui.sales_grant_all')).addToggle((tog) => {
			tog.setValue(this.grantAll).onChange((v) => {
				this.grantAll = v;
				if (v) this.picked.clear();
				this.paintScopes();
			});
		});
		for (const s of this.scopes) {
			new Setting(this.scopeEl).setName(s.name || s.slug).setDesc(s.slug).addToggle((tog) => {
				tog.setValue(this.picked.has(s.slug)).setDisabled(this.grantAll).onChange((v) => {
					if (v) this.picked.add(s.slug);
					else this.picked.delete(s.slug);
				});
			});
		}
	}

	private async submit(): Promise<void> {
		if (this.busy) return;
		if (!this.name) {
			new Notice(this.t('ui.sales_need_offer_name'));
			return;
		}
		const grants = this.grantAll
			? [{ scope: '*' }]
			: [...this.picked].map((scope) => ({ scope }));
		if (!grants.length) {
			new Notice(this.t('ui.sales_need_scope'));
			return;
		}
		const major = Number(this.amount);
		if (!Number.isFinite(major) || major < 0) {
			new Notice(this.t('ui.sales_need_price'));
			return;
		}
		const amountMinor = Math.round(major * 100);
		if (amountMinor < 100) {
			new Notice(this.t('ui.sales_need_price'));
			return;
		}
		this.busy = true;
		try {
			const result = await createOffer(this.plugin, this.projectName, {
				name: this.name,
				summary: this.summary,
				imageUrl: offerImageUrlForApi(this.imagePath),
				grants,
				prices: [
					{
						billing: this.billing,
						interval: this.billing === 'recurring' ? this.interval : null,
						amount: { amountMinor, currency: this.currency },
					},
				],
			});
			if (result.ok === false) {
				new Notice(result.message);
				return;
			}
			new Notice(this.t('ui.sales_offer_created'));
			this.onDone();
			this.close();
		} finally {
			this.busy = false;
		}
	}
}

import { App, Modal, Notice, Setting } from 'obsidian';
import type FridayPlugin from '../main';
import {
	buildAccessGrants,
	createAccessKey,
	patchAccessKey,
	type AccessKeyGrant,
	type AccessKeyRow,
	type ScopeListItem,
} from './access-service';
import { showAccessSecretOnce } from './show-access-secret';

type Mode = 'create' | 'edit-grants';

export class AccessKeyFormModal extends Modal {
	private label = '';
	private note = '';
	private selected = new Set<string>();
	private busy = false;

	constructor(
		app: App,
		private plugin: FridayPlugin,
		private opts: {
			mode: Mode;
			projectId: string;
			scopes: ScopeListItem[];
			/** Preselect scopes (edit) or default-all (create). */
			initialScopes?: string[];
			key?: AccessKeyRow;
			onDone: () => void;
		},
	) {
		super(app);
		const initial =
			opts.initialScopes && opts.initialScopes.length
				? opts.initialScopes
				: opts.mode === 'create'
					? opts.scopes.map((s) => s.slug)
					: [];
		this.selected = new Set(initial);
		if (opts.key) this.label = opts.key.label;
	}

	onOpen(): void {
		const { contentEl, opts } = this;
		contentEl.empty();
		const create = opts.mode === 'create';
		contentEl.createEl('h2', {
			text: this.t(create ? 'ui.access_key_create_title' : 'ui.access_key_edit_grants_title'),
		});
		contentEl.createEl('p', {
			text: this.t(create ? 'ui.access_key_create_body' : 'ui.access_key_edit_grants_body'),
			cls: 'setting-item-description',
		});

		if (create) {
			new Setting(contentEl).setName(this.t('ui.access_key_field_label')).addText((text) => {
				text.setPlaceholder('Alice');
				text.setValue(this.label);
				text.onChange((v) => {
					this.label = v.trim();
				});
			});
			new Setting(contentEl).setName(this.t('ui.access_key_field_note')).addText((text) => {
				text.setPlaceholder(this.t('ui.access_key_field_note_hint'));
				text.setValue(this.note);
				text.onChange((v) => {
					this.note = v.trim();
				});
			});
		}

		const scopeWrap = contentEl.createDiv({ cls: 'mdf-access-scope-checks' });
		scopeWrap.createEl('div', {
			text: this.t('ui.access_key_field_scopes'),
			cls: 'setting-item-name',
		});
		scopeWrap.createEl('p', {
			text: this.t('ui.access_key_field_scopes_hint'),
			cls: 'setting-item-description',
		});
		for (const s of opts.scopes) {
			new Setting(scopeWrap).setName(s.name || s.slug).setDesc(s.slug).addToggle((tog) => {
				tog.setValue(this.selected.has(s.slug));
				tog.onChange((on) => {
					if (on) this.selected.add(s.slug);
					else this.selected.delete(s.slug);
				});
			});
		}

		new Setting(contentEl).addButton((btn) => {
			btn
				.setButtonText(
					this.t(create ? 'ui.access_key_create_submit' : 'ui.access_key_edit_grants_submit'),
				)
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
		const grants = buildAccessGrants([...this.selected]);
		if (!grants) {
			new Notice(this.t('ui.access_key_need_scope'));
			return;
		}
		this.busy = true;
		try {
			if (this.opts.mode === 'create') {
				await this.create(grants);
			} else {
				await this.editGrants(grants);
			}
		} catch (e) {
			new Notice(e instanceof Error ? e.message : String(e), 5000);
		} finally {
			this.busy = false;
		}
	}

	private async create(grants: AccessKeyGrant[]): Promise<void> {
		const created = await createAccessKey(this.plugin, this.opts.projectId, {
			label: this.label || 'Reader',
			note: this.note || null,
			grants,
		});
		new Notice(this.t('ui.access_key_created'), 2500);
		if (created.secret) {
			await showAccessSecretOnce(this.plugin, {
				title: this.t('ui.access_secret_once_title'),
				secret: created.secret,
				secretGrouped: created.secretGrouped,
				shareLink: created.shareLink,
				bodyExtra: `${this.t('ui.access_secret_once_body')}\n\n${this.t('ui.access_duty_notice')}`,
			});
		}
		this.opts.onDone();
		this.close();
	}

	private async editGrants(grants: AccessKeyGrant[]): Promise<void> {
		const key = this.opts.key;
		if (!key) return;
		await patchAccessKey(this.plugin, this.opts.projectId, key.id, { grants });
		new Notice(this.t('ui.access_key_updated'), 2500);
		this.opts.onDone();
		this.close();
	}
}

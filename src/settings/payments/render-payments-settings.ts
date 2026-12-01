import { Notice, Setting, type ButtonComponent, type SettingDefinitionItem } from 'obsidian';
import type FridayPlugin from '../../main';
import {
	disconnectPaymentConnection,
	listPaymentConnections,
	type PaymentConnectionSummary,
} from '../../commerce/commerce-service';
import { providerLabel } from '../../commerce/payment-providers';
import { AddPaymentAccountModal } from './add-payment-modal';
import { canUseCommerce, uiT } from '../domains/domain-view';
import { confirmModal } from '../domains/confirm-modal';

/**
 * Settings ▸ Payments — account-level payment provider inventory.
 * Same inventory shell as Domains / DNS credentials; Creem is one catalog entry.
 */
export function getPaymentsSettingDefinitions(plugin: FridayPlugin): SettingDefinitionItem[] {
	const t = uiT(plugin);
	return [
		{
			type: 'group',
			heading: t('payments_heading'),
			cls: 'mdfriday-payments-group',
			items: [
				{
					name: t('payments_heading'),
					desc: t('payments_desc'),
					aliases: ['payment', 'creem', 'commerce', 'checkout', 'stripe', 'provider'],
					render: (setting) => renderPaymentsRows(plugin, setting),
				},
			],
		},
	];
}

function attachListHost(setting: Setting, cls: string): HTMLElement {
	setting.settingEl.addClass('mdfriday-setting-with-list');
	return setting.settingEl.createDiv({ cls });
}

function renderPaymentsRows(plugin: FridayPlugin, setting: Setting): () => void {
	const t = uiT(plugin);
	let disposed = false;

	if (!canUseCommerce(plugin)) {
		setting.setName(t('payments_upgrade_desc'));
		setting.setDesc('');
		setting.addButton((btn) => {
			btn.setButtonText(t('payments_upgrade_btn')).setCta();
			btn.onClick(() => void plugin.openAccountInBrowser({ intent: 'upgrade' }));
		});
		return () => {
			disposed = true;
		};
	}

	const listEl = attachListHost(setting, 'mdfriday-payments-list');
	let addBtn: ButtonComponent | null = null;
	setting.setName(t('payments_loading'));
	setting.setDesc('');
	setting.addButton((btn) => {
		addBtn = btn;
		btn.setButtonText(t('payments_add')).setCta().setDisabled(true);
		btn.onClick(() => {
			new AddPaymentAccountModal(plugin.app, plugin, () => void load()).open();
		});
	});

	async function load(): Promise<void> {
		const connections = await listPaymentConnections(plugin);
		if (disposed) return;
		listEl.empty();
		if (!connections) {
			setting.setName(t('payments_heading'));
			setting.setDesc(t('payments_load_failed'));
			addBtn?.setDisabled(false);
			return;
		}
		const active = connections.filter((c) => c.status !== 'disconnected');
		setting.setName(t('payments_heading'));
		setting.setDesc(active.length === 0 ? '' : t('payments_count', { n: active.length }));
		addBtn?.setDisabled(false);
		addBtn?.setButtonText(t('payments_add'));
		if (active.length === 0) {
			listEl.createDiv({
				text: t('payments_empty'),
				cls: 'setting-item-description mdfriday-settings-list-empty',
			});
			return;
		}
		for (const conn of active) renderConnectionRow(conn);
	}

	function renderConnectionRow(conn: PaymentConnectionSummary): void {
		const name = providerLabel((key, params) => plugin.i18n?.t?.(key, params) ?? key, conn.provider);
		const mode =
			conn.mode === 'live'
				? t('sales_mode_live')
				: conn.mode === 'test'
					? t('sales_mode_test')
					: '';
		const status =
			conn.status === 'active' ? t('sales_setup_connected') : conn.status || t('sales_setup_missing');
		const hintParts = [
			mode,
			status,
			conn.credentialHint ? `…${conn.credentialHint}` : '',
			conn.webhookVerified ? t('payments_webhook_ok') : t('payments_webhook_pending'),
		].filter(Boolean);
		const row = new Setting(listEl).setName(name).setDesc(hintParts.join(' · '));
		row.addExtraButton((btn) => {
			btn.setIcon('trash').setTooltip(t('payments_disconnect'));
			btn.onClick(() => void disconnect(conn));
		});
	}

	async function disconnect(conn: PaymentConnectionSummary): Promise<void> {
		const ok = await confirmModal(plugin.app, {
			title: t('payments_disconnect_title'),
			message: t('payments_disconnect_body'),
			confirmText: t('payments_disconnect'),
			cancelText: t('payments_cancel'),
			warning: true,
		});
		if (!ok) return;
		const result = await disconnectPaymentConnection(plugin, conn.id);
		if (result.ok === false) {
			new Notice(t('payments_action_failed', { error: result.message }), 5000);
			return;
		}
		new Notice(t('payments_disconnected'), 3000);
		await load();
	}

	void load();

	return () => {
		disposed = true;
		listEl.remove();
	};
}

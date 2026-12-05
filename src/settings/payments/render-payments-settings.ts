import { Setting, type SettingDefinitionItem } from 'obsidian';
import type FridayPlugin from '../../main';
import { listPaymentConnections } from '../../commerce/commerce-service';
import { canUseCommerce, uiT } from '../domains/domain-view';
import { PaymentsListModal } from './payments-list-modal';

/**
 * Settings ▸ Payments — account-level payment provider overview.
 * Full inventory opens in a DataTable manage modal (same pattern as Domains / Projects).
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
					render: (setting) => renderPaymentsOverview(plugin, setting),
				},
			],
		},
	];
}

function renderPaymentsOverview(plugin: FridayPlugin, setting: Setting): () => void {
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

	setting.setName(t('payments_heading'));
	setting.setDesc(t('payments_loading'));
	setting.addButton((btn) => {
		btn.setButtonText(t('payments_manage_btn')).setCta();
		btn.onClick(() => {
			new PaymentsListModal(plugin, { onChanged: () => void load() }).open();
		});
	});

	async function load(): Promise<void> {
		const connections = await listPaymentConnections(plugin);
		if (disposed) return;
		if (!connections) {
			setting.setDesc(t('payments_load_failed'));
			return;
		}
		const active = connections.filter((c) => c.status !== 'disconnected');
		setting.setDesc(
			active.length === 0
				? t('payments_empty')
				: t('payments_overview', { count: active.length }),
		);
	}

	void load();

	return () => {
		disposed = true;
	};
}

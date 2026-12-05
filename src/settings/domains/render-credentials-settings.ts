import { Setting, type SettingDefinitionItem } from 'obsidian';
import type FridayPlugin from '../../main';
import { CredentialsListModal } from './credentials-list-modal';
import { uiT } from './domain-view';

/** Single Domains-group item (overview + Manage modal). */
export function getDnsCredentialsSettingItem(plugin: FridayPlugin): SettingDefinitionItem {
	const t = uiT(plugin);
	return {
		name: t('domains_credentials_heading'),
		desc: t('domains_credentials_desc'),
		aliases: ['dns', 'credential', 'access key', 'api token', 'aliyun', 'cloudflare', 'dnspod'],
		render: (setting) => renderCredentialsOverview(plugin, setting),
	};
}

/** @deprecated Prefer Domains group via {@link getDnsCredentialsSettingItem}. */
export function getDnsCredentialsSettingDefinitions(plugin: FridayPlugin): SettingDefinitionItem[] {
	const t = uiT(plugin);
	return [
		{
			type: 'group',
			heading: t('domains_credentials_heading'),
			cls: 'mdfriday-dns-credentials-group',
			items: [getDnsCredentialsSettingItem(plugin)],
		},
	];
}

function renderCredentialsOverview(plugin: FridayPlugin, setting: Setting): () => void {
	const t = uiT(plugin);
	let disposed = false;

	setting.setName(t('domains_credentials_heading'));
	setting.setDesc(t('domains_credentials_desc'));
	setting.addButton((btn) => {
		btn.setButtonText(t('domains_credentials_manage')).setCta();
		btn.onClick(() => {
			new CredentialsListModal(plugin, { onChanged: () => void load() }).open();
		});
	});

	async function load(): Promise<void> {
		const service = plugin.foundryCustomDomainService;
		if (!service) return;
		const res = await service.listCredentials();
		if (disposed) return;
		const items = res.success && res.data ? res.data : [];
		setting.setDesc(
			items.length === 0
				? t('domains_credentials_empty')
				: t('domains_credentials_overview', { count: items.length }),
		);
	}

	void load();

	return () => {
		disposed = true;
	};
}

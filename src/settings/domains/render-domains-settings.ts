import { Setting, type SettingDefinitionItem } from 'obsidian';
import type FridayPlugin from '../../main';
import { getDnsCredentialsSettingItem } from './render-credentials-settings';
import { DomainsListModal } from './domains-list-modal';
import { canUseCustomDomains, uiT } from './domain-view';

/**
 * Settings ▸ Domains group: domain overview + DNS credentials overview.
 * Full lists open in DataTable manage modals.
 */
export function getDomainsSettingDefinitions(plugin: FridayPlugin): SettingDefinitionItem[] {
	const t = uiT(plugin);
	return [
		{
			type: 'group',
			heading: t('domains_heading'),
			cls: 'mdfriday-domains-group',
			items: [
				{
					name: t('domains_heading'),
					desc: t('domains_empty'),
					aliases: ['domain', 'custom domain', 'dns', 'hostname', 'cname'],
					render: (setting) => renderDomainsOverview(plugin, setting),
				},
				getDnsCredentialsSettingItem(plugin),
			],
		},
	];
}

function renderDomainsOverview(plugin: FridayPlugin, setting: Setting): () => void {
	const t = uiT(plugin);
	let disposed = false;

	if (!canUseCustomDomains(plugin)) {
		setting.setName(t('domains_upgrade_desc'));
		setting.setDesc('');
		setting.addButton((btn) => {
			btn.setButtonText(t('domains_upgrade_btn')).setCta();
			btn.onClick(() => void plugin.openAccountInBrowser({ intent: 'upgrade' }));
		});
		return () => {
			disposed = true;
		};
	}

	setting.setName(t('domains_heading'));
	setting.setDesc(t('domains_loading'));
	setting.addButton((btn) => {
		btn.setButtonText(t('domains_manage_btn')).setCta();
		btn.onClick(() => {
			new DomainsListModal(plugin, { onChanged: () => void load() }).open();
		});
	});

	async function load(): Promise<void> {
		const service = plugin.foundryCustomDomainService;
		if (!service) {
			setting.setDesc(t('domains_empty'));
			return;
		}
		plugin.syncCloudflareSession();
		const res = await service.list();
		if (disposed) return;
		if (!res.success || !res.data) {
			if (res.code === 'unauthenticated') {
				setting.setName(t('domains_quota_unlimited', { used: 0 }));
				setting.setDesc(t('domains_empty'));
				return;
			}
			setting.setName(t('domains_heading'));
			setting.setDesc(t('domains_load_failed', { error: res.error || 'unknown' }));
			return;
		}
		const domains = res.data.filter((d) => d.status !== 'removed');
		const max = plugin.settings.mdfQuotaMaxCustomDomains;
		const used = domains.length;
		const full = typeof max === 'number' && used >= max;
		setting.setName(
			typeof max === 'number'
				? t('domains_quota', { used, max })
				: t('domains_quota_unlimited', { used }),
		);
		setting.setDesc(
			full && typeof max === 'number'
				? t('domains_quota_full', { used, max })
				: domains.length === 0
					? t('domains_empty')
					: t('domains_overview', { count: used }),
		);
	}

	void load();

	return () => {
		disposed = true;
	};
}

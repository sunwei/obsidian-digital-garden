import { Setting, type SettingDefinitionItem } from 'obsidian';
import type FridayPlugin from '../../main';
import { getNewsletterService } from '../../newsletter/newsletter-service';
import { NewsletterSetupModal } from './newsletter-setup-modal';

/**
 * Settings ▸ Newsletter — account-level newsletter email infrastructure overview.
 */
export function getNewsletterSettingDefinitions(plugin: FridayPlugin): SettingDefinitionItem[] {
	return [
		{
			type: 'group',
			heading: 'Newsletter',
			cls: 'mdfriday-newsletter-group',
			items: [
				{
					name: 'Newsletter email',
					desc: 'Configure sending domains, DNS records, and verified senders for newsletters.',
					aliases: ['newsletter', 'email', 'dkim', 'sender', 'campaign', 'ses'],
					render: (setting) => renderNewsletterOverview(plugin, setting),
				},
			],
		},
	];
}

function renderNewsletterOverview(plugin: FridayPlugin, setting: Setting): () => void {
	let disposed = false;

	setting.setName('Newsletter email');
	setting.setDesc('Loading newsletter status…');
	setting.addButton((btn) => {
		btn.setButtonText('Manage').setCta();
		btn.onClick(() => {
			new NewsletterSetupModal(plugin, { onChanged: () => void load() }).open();
		});
	});

	async function load(): Promise<void> {
		const svc = getNewsletterService(plugin);
		if (!svc) {
			if (!disposed) setting.setDesc('Sign in to your account to configure newsletters.');
			return;
		}
		const res = await svc.getStatus();
		if (disposed) return;
		if (!res.success || !res.data) {
			setting.setDesc(res.error || 'Sign in with a paid plan to enable newsletter sending.');
			return;
		}
		const st = res.data;
		if (!st.tenant) {
			setting.setDesc('Not enabled yet. Click manage to activate newsletter sending.');
			return;
		}
		const [domainsRes, sendersRes] = await Promise.all([svc.listDomains(), svc.listSenders()]);
		if (disposed) return;
		const verifiedDomains = (domainsRes.data ?? []).filter(
			(d) => d.verificationStatus === 'verified',
		).length;
		const senderCount = (sendersRes.data ?? []).length;
		const quota = st.newsletterQuota;
		setting.setDesc(
			`Active · ${verifiedDomains} verified domain(s) · ${senderCount} sender(s) · ${quota.used}/${quota.limit} sent this month`,
		);
	}

	void load();

	return () => {
		disposed = true;
	};
}

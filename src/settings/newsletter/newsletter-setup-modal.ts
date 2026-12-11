/**
 * Newsletter Email Infrastructure Setup Modal (Settings ▸ Newsletter).
 *
 * Covers the full setup loop:
 * 1. Enable newsletter email on account (`POST /v1/email/enable`)
 * 2. Register sending domain (e.g. `newsletter.example.com`) & show full DNS bundle
 *    (SaaS CNAME, Verify TXT, 3 DKIM CNAMEs, DMARC TXT) with copy buttons + Verify button
 * 3. Create verified sender identities (`fromLocalPart`, `fromName`, optional `replyTo`)
 * 4. Display monthly sending quota & tenant status
 */
import { Modal, Notice, Setting } from 'obsidian';
import type {
	NewsletterDomainInfo,
	NewsletterSenderInfo,
	NewsletterStatus,
} from '@mdfriday/core';
import type FridayPlugin from '../../main';
import { getNewsletterService } from '../../newsletter/newsletter-service';

export class NewsletterSetupModal extends Modal {
	private status: NewsletterStatus | null = null;
	private domains: NewsletterDomainInfo[] = [];
	private senders: NewsletterSenderInfo[] = [];
	private loading = false;
	private errorText: string | null = null;
	private domainInput = '';
	private selectedDomainId = '';
	private fromLocalPart = 'newsletter';
	private fromName = '';
	private replyTo = '';

	constructor(
		private readonly plugin: FridayPlugin,
		private readonly opts: { onChanged?: () => void } = {},
	) {
		super(plugin.app);
	}

	onOpen(): void {
		this.modalEl.addClass('mdf-newsletter-modal');
		this.setTitle('Newsletter email settings');
		void this.refresh();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private async refresh(): Promise<void> {
		this.loading = true;
		this.errorText = null;
		this.render();

		const svc = getNewsletterService(this.plugin);
		if (!svc) {
			this.loading = false;
			this.errorText = 'Newsletter service is not initialized yet.';
			this.render();
			return;
		}

		const statusRes = await svc.getStatus();
		if (!statusRes.success || !statusRes.data) {
			this.loading = false;
			this.errorText = statusRes.error || 'Could not load newsletter email status.';
			this.render();
			return;
		}

		this.status = statusRes.data;
		if (statusRes.data.tenant) {
			const [domainsRes, sendersRes] = await Promise.all([
				svc.listDomains(),
				svc.listSenders(),
			]);
			this.domains = domainsRes.success && domainsRes.data ? domainsRes.data : [];
			this.senders = sendersRes.success && sendersRes.data ? sendersRes.data : [];
			if (!this.selectedDomainId) {
				const verified = this.domains.find((d) => d.verificationStatus === 'verified');
				this.selectedDomainId = verified?.id ?? this.domains[0]?.id ?? '';
			}
		} else {
			this.domains = [];
			this.senders = [];
		}

		this.loading = false;
		this.render();
	}

	private render(): void {
		const { contentEl } = this;
		contentEl.empty();

		if (this.loading) {
			contentEl.createEl('p', { text: 'Loading email status…', cls: 'mdf-nl-muted' });
			return;
		}

		if (this.errorText) {
			contentEl.createEl('p', { text: this.errorText, cls: 'mdf-nl-error' });
			new Setting(contentEl).addButton((btn) =>
				btn.setButtonText('Retry').onClick(() => void this.refresh()),
			);
			return;
		}

		const st = this.status;
		if (!st) return;

		// 1. Account activation & quota summary
		if (!st.tenant) {
			contentEl.createEl('p', {
				text: 'Enable newsletter email sending to register a custom sending domain and deliver issues directly to your subscribers.',
			});
			new Setting(contentEl)
				.setName('Enable email sending')
				.setDesc('Creates an isolated sending tenant for your account.')
				.addButton((btn) =>
					btn
						.setButtonText('Enable newsletter email')
						.setCta()
						.onClick(async () => {
							const svc = getNewsletterService(this.plugin);
							if (!svc) return;
							btn.setDisabled(true);
							const res = await svc.enable();
							if (!res.success) {
								new Notice(res.error || 'Failed to enable email.', 4000);
								btn.setDisabled(false);
								return;
							}
							new Notice('Newsletter email enabled.', 2500);
							this.opts.onChanged?.();
							await this.refresh();
						}),
				);
			return;
		}

		const quota = st.newsletterQuota;
		const summary = contentEl.createDiv({ cls: 'mdf-nl-card' });
		summary.createDiv({
			text: `Status: ${st.tenant.status} · Monthly quota (${quota.month}): ${quota.used} / ${quota.limit} sent (${quota.remaining} remaining)`,
			cls: 'mdf-nl-summary-line',
		});
		if (st.tenant.pauseReason) {
			summary.createDiv({
				text: `Paused: ${st.tenant.pauseReason}`,
				cls: 'mdf-nl-error',
			});
		}

		// 2. Sending domains
		contentEl.createEl('h3', { text: 'Sending domains' });
		new Setting(contentEl)
			.setName('Register domain')
			.setDesc('Use a dedicated subdomain such as newsletter.yourdomain.com.')
			.addText((text) =>
				text
					.setPlaceholder('newsletter.example.com')
					.setValue(this.domainInput)
					.onChange((v) => {
						this.domainInput = v;
					}),
			)
			.addButton((btn) =>
				btn
					.setButtonText('Add domain')
					.setCta()
					.onClick(async () => {
						const host = this.domainInput.trim().toLowerCase();
						if (!host) {
							new Notice('Enter a sending domain first.', 2500);
							return;
						}
						const svc = getNewsletterService(this.plugin);
						if (!svc) return;
						btn.setDisabled(true);
						const res = await svc.registerDomain(host);
						if (!res.success) {
							new Notice(res.error || 'Failed to register sending domain.', 4000);
							btn.setDisabled(false);
							return;
						}
						this.domainInput = '';
						if (res.data?.id) this.selectedDomainId = res.data.id;
						new Notice(`Registered ${host}. Add the DNS records below, then verify.`, 4000);
						this.opts.onChanged?.();
						await this.refresh();
					}),
			);

		if (this.domains.length === 0) {
			contentEl.createEl('p', { text: 'No sending domains registered yet.', cls: 'mdf-nl-muted' });
		} else {
			for (const domain of this.domains) {
				this.renderDomainCard(contentEl, domain);
			}
		}

		// 3. Verified senders
		contentEl.createEl('h3', { text: 'Senders' });
		const verifiedDomains = this.domains.filter((d) => d.verificationStatus === 'verified');
		if (verifiedDomains.length === 0) {
			contentEl.createEl('p', {
				text: 'Verify at least one sending domain above before creating a sender address.',
				cls: 'mdf-nl-muted',
			});
		} else {
			if (!verifiedDomains.some((d) => d.id === this.selectedDomainId)) {
				this.selectedDomainId = verifiedDomains[0]?.id ?? '';
			}
			new Setting(contentEl)
				.setName('Domain')
				.addDropdown((dd) => {
					for (const d of verifiedDomains) {
						dd.addOption(d.id, d.domain);
					}
					dd.setValue(this.selectedDomainId).onChange((v) => {
						this.selectedDomainId = v;
					});
				});

			new Setting(contentEl)
				.setName('From address (local part)')
				.setDesc('The part before @ (for example: hello or newsletter).')
				.addText((t) =>
					t
						.setPlaceholder('Newsletter')
						.setValue(this.fromLocalPart)
						.onChange((v) => {
							this.fromLocalPart = v;
						}),
				);

			new Setting(contentEl)
				.setName('Display name')
				.addText((t) =>
					t
						.setPlaceholder('Alice weekly')
						.setValue(this.fromName)
						.onChange((v) => {
							this.fromName = v;
						}),
				);

			new Setting(contentEl)
				.setName('Reply-to email (optional)')
				.addText((t) =>
					t
						.setPlaceholder('alice@example.com')
						.setValue(this.replyTo)
						.onChange((v) => {
							this.replyTo = v;
						}),
				)
				.addButton((btn) =>
					btn
						.setButtonText('Create sender')
						.setCta()
						.onClick(async () => {
							const svc = getNewsletterService(this.plugin);
							if (!svc || !this.selectedDomainId) return;
							if (!this.fromLocalPart.trim() || !this.fromName.trim()) {
								new Notice('Enter both a local part and a display name.', 3000);
								return;
							}
							btn.setDisabled(true);
							const res = await svc.createSender({
								domainId: this.selectedDomainId,
								fromLocalPart: this.fromLocalPart.trim(),
								fromName: this.fromName.trim(),
								replyTo: this.replyTo.trim() || null,
							});
							if (!res.success) {
								new Notice(res.error || 'Failed to create sender.', 4000);
								btn.setDisabled(false);
								return;
							}
							new Notice(`Sender ${res.data?.fromEmail ?? ''} created.`, 2500);
							this.fromName = '';
							this.replyTo = '';
							this.opts.onChanged?.();
							await this.refresh();
						}),
				);
		}

		if (this.senders.length > 0) {
			const listEl = contentEl.createDiv({ cls: 'mdf-nl-card' });
			for (const sender of this.senders) {
				const row = listEl.createDiv({ cls: 'mdf-nl-sender-row' });
				row.createEl('strong', { text: `${sender.fromName} <${sender.fromEmail}>` });
				if (sender.replyTo) {
					row.createSpan({ text: ` · Reply-to: ${sender.replyTo}`, cls: 'mdf-nl-muted' });
				}
			}
		}
	}

	private renderDomainCard(container: HTMLElement, domain: NewsletterDomainInfo): void {
		const card = container.createDiv({ cls: 'mdf-nl-card' });
		const header = new Setting(card)
			.setName(domain.domain)
			.setDesc(
				`DKIM/Email: ${domain.verificationStatus}` +
					(domain.hostingStatus ? ` · Hosting: ${domain.hostingStatus}` : '') +
					(domain.certStatus ? ` · TLS: ${domain.certStatus}` : ''),
			);

		header.addButton((btn) =>
			btn.setButtonText('Verify DNS').onClick(async () => {
				const svc = getNewsletterService(this.plugin);
				if (!svc) return;
				btn.setDisabled(true);
				const res = await svc.verifyDomain(domain.id);
				if (!res.success) {
					new Notice(res.error || 'Verification check failed.', 4000);
					btn.setDisabled(false);
					return;
				}
				new Notice(`Domain ${domain.domain}: ${res.data?.verificationStatus ?? 'checked'}`, 3000);
				this.opts.onChanged?.();
				await this.refresh();
			}),
		);

		const records = domain.dnsRecords ?? [];
		if (records.length > 0) {
			const table = card.createEl('table', { cls: 'mdf-nl-dns-table' });
			const thead = table.createEl('thead');
			const headRow = thead.createEl('tr');
			headRow.createEl('th', { text: 'Type' });
			headRow.createEl('th', { text: 'Host / name' });
			headRow.createEl('th', { text: 'Value' });
			headRow.createEl('th', { text: '' });

			const tbody = table.createEl('tbody');
			for (const rec of records) {
				const tr = tbody.createEl('tr');
				tr.createEl('td', { text: rec.type });
				tr.createEl('td', { text: rec.name, cls: 'mdf-nl-mono' });
				tr.createEl('td', { text: rec.value, cls: 'mdf-nl-mono' });
				const actionTd = tr.createEl('td');
				const copyBtn = actionTd.createEl('button', { text: 'Copy' });
				copyBtn.addEventListener('click', () => {
					void navigator.clipboard.writeText(`${rec.name} ${rec.type} ${rec.value}`).then(() => {
						new Notice(`Copied ${rec.type} record.`, 1500);
					});
				});
			}
		}
	}
}

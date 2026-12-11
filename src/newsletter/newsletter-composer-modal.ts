/**
 * Newsletter Composer, Preflight, Preview, Send & Live Stats Modal.
 *
 * End-to-end creator workflow inside Obsidian:
 * 1. Compose settings (subject, preview text, slug, web visibility, verified sender, audience source sites)
 * 2. Local SSG build + CSS inline + preflight + sandboxed local preview ("Preview as: Alex")
 * 3. Upload assets to R2 + create/update campaign draft + send [TEST] email
 * 4. Confirm & send to subscribers -> auto-poll 3s for delivery, opens (total/unique/machine),
 *    clicks (total/unique/top links), bounces, complaints, unsubscribes
 * 5. Switch to recent campaigns to restore live progress & full stats after reopening Obsidian
 */
import { Modal, Notice, Setting, type TFile } from 'obsidian';
import {
	renderPreviewEmail,
	type NewsletterAudienceEstimate,
	type NewsletterCampaign,
	type NewsletterCampaignDetail,
	type NewsletterDomainInfo,
	type NewsletterSenderInfo,
	type NewsletterStatus,
	type NewsletterWebVisibility,
} from '@mdfriday/core';
import type FridayPlugin from '../main';
import { confirmModal } from '../settings/domains/confirm-modal';
import { NewsletterSetupModal } from '../settings/newsletter/newsletter-setup-modal';
import {
	computeCampaignRates,
	parseNoteForNewsletter,
	parseTestEmailsInput,
	slugifyNewsletterIssue,
} from './newsletter-core';
import {
	buildNewsletterIssue,
	ensureRemoteNewsletterProject,
	getNewsletterService,
	listAudienceSiteOptions,
	publishNewsletterAssets,
	type AudienceSiteOption,
	type BuiltNewsletterResult,
} from './newsletter-service';

type ViewMode = 'compose' | 'stats';

export class NewsletterComposerModal extends Modal {
	private viewMode: ViewMode = 'compose';
	private loading = true;
	private errorText: string | null = null;

	// Remote state
	private status: NewsletterStatus | null = null;
	private domains: NewsletterDomainInfo[] = [];
	private senders: NewsletterSenderInfo[] = [];
	private remoteProjectId: string | null = null;
	private audienceSites: AudienceSiteOption[] = [];
	private campaigns: NewsletterCampaign[] = [];

	// Form state
	private subject = '';
	private previewText = '';
	private issueSlug = '';
	private webVisibility: NewsletterWebVisibility = 'protected';
	private selectedSenderId = '';
	private selectedSourceIds = new Set<string>();
	private audienceEstimate: NewsletterAudienceEstimate | null = null;
	private estimatingAudience = false;
	private testEmailsRaw = '';
	private previewSubscriberName = 'Alex';

	// Build / Draft / Active campaign state
	private building = false;
	private sendingTest = false;
	private sendingFormal = false;
	private built: BuiltNewsletterResult | null = null;
	private activeCampaignId: string | null = null;
	private activeCampaignDetail: NewsletterCampaignDetail | null = null;
	private pollTimer: number | null = null;

	constructor(
		private readonly plugin: FridayPlugin,
		private readonly note: TFile,
	) {
		super(plugin.app);
	}

	onOpen(): void {
		this.modalEl.addClass('mdf-newsletter-modal');
		this.modalEl.addClass('mdf-newsletter-composer');
		this.setTitle(`Send newsletter — ${this.note.basename}`);
		void this.bootstrap();
	}

	onClose(): void {
		this.stopPolling();
		this.contentEl.empty();
	}

	private stopPolling(): void {
		if (this.pollTimer !== null) {
			window.clearInterval(this.pollTimer);
			this.pollTimer = null;
		}
	}

	private startPolling(): void {
		this.stopPolling();
		this.pollTimer = window.setInterval(() => {
			void this.refreshActiveCampaign(true);
		}, 3000);
	}

	private async bootstrap(): Promise<void> {
		this.loading = true;
		this.errorText = null;
		this.render();

		try {
			const rawMd = await this.plugin.app.vault.read(this.note);
			const parsed = parseNoteForNewsletter(rawMd, this.note.basename);
			this.subject = parsed.subject;
			this.previewText = parsed.previewText;
			this.issueSlug = slugifyNewsletterIssue(parsed.title || this.note.basename);

			const svc = getNewsletterService(this.plugin);
			if (!svc) {
				this.errorText = 'Newsletter service is not initialized yet.';
				this.loading = false;
				this.render();
				return;
			}

			const [statusRes, sites] = await Promise.all([
				svc.getStatus(),
				listAudienceSiteOptions(this.plugin),
			]);
			this.audienceSites = sites;

			if (!statusRes.success || !statusRes.data) {
				this.errorText = statusRes.error || 'Could not load newsletter status. Sign in first.';
				this.loading = false;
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
			} else {
				this.domains = [];
				this.senders = [];
			}

			const firstSender = this.senders[0];
			if (firstSender) {
				this.selectedSenderId = firstSender.id;
			}

			if (sites.length > 0 && this.selectedSourceIds.size === 0) {
				const firstSite = sites[0];
				if (firstSite) this.selectedSourceIds.add(firstSite.id);
			}

			const projRes = await svc.listNewsletterProjects();
			const existingProj =
				(projRes.data ?? []).find((p) => p.workspaceId === this.plugin.settings.workspaceId) ??
				(projRes.data ?? [])[0];
			if (existingProj?.id) {
				this.remoteProjectId = existingProj.id;
				const campRes = await svc.listCampaigns(existingProj.id);
				if (campRes.success && campRes.data) {
					this.campaigns = campRes.data;
					const running = this.campaigns.find(
						(c) => c.status === 'queueing' || c.status === 'sending',
					);
					if (running) {
						this.activeCampaignId = running.id;
						this.viewMode = 'stats';
						await this.refreshActiveCampaign(false);
						this.startPolling();
					}
				}
			}

			this.loading = false;
			this.render();
			if (this.selectedSourceIds.size > 0 && this.status.tenant) {
				void this.refreshAudienceEstimate();
			}
		} catch (err) {
			this.loading = false;
			this.errorText = err instanceof Error ? err.message : String(err);
			this.render();
		}
	}

	private selectedSender(): NewsletterSenderInfo | null {
		return this.senders.find((s) => s.id === this.selectedSenderId) ?? null;
	}

	private selectedDomainHost(): string {
		const sender = this.selectedSender();
		if (sender) {
			const dom = this.domains.find((d) => d.id === sender.domainId);
			if (dom?.domain) return dom.domain;
		}
		const verified = this.domains.find((d) => d.verificationStatus === 'verified');
		return verified?.domain ?? '';
	}

	private async refreshAudienceEstimate(): Promise<void> {
		const svc = getNewsletterService(this.plugin);
		if (!svc) return;
		const ids = Array.from(this.selectedSourceIds);
		if (ids.length === 0) {
			this.audienceEstimate = null;
			this.render();
			return;
		}
		this.estimatingAudience = true;
		this.render();
		const res = await svc.estimateAudience(ids);
		this.estimatingAudience = false;
		if (res.success && res.data) {
			this.audienceEstimate = res.data;
		}
		this.render();
	}

	private async handleBuildAndPreview(): Promise<void> {
		const host = this.selectedDomainHost();
		if (!host) {
			new Notice('Configure and verify a sending domain in email settings first.', 4000);
			return;
		}
		if (!this.subject.trim()) {
			new Notice('Enter a subject line before building.', 3000);
			return;
		}
		this.building = true;
		this.render();
		try {
			const sender = this.selectedSender();
			this.built = await buildNewsletterIssue(this.plugin, this.note, {
				newsletterHost: host,
				issueSlug: slugifyNewsletterIssue(this.issueSlug || this.subject),
				webVisibility: this.webVisibility,
				siteName: sender?.fromName || this.plugin.app.vault.getName() || 'Newsletter',
				subject: this.subject.trim(),
				...(this.previewText.trim() ? { previewText: this.previewText.trim() } : {}),
				senderId: sender?.id ?? null,
			});
			new Notice(
				this.built.preflight.ok
					? `Built successfully (${Math.ceil(this.built.artifact.bytes / 1024)} KB).`
					: 'Build complete — review preflight issues below.',
				3000,
			);
		} catch (err) {
			new Notice(err instanceof Error ? err.message : String(err), 5000);
		} finally {
			this.building = false;
			this.render();
		}
	}

	private async publishAndSaveDraft(): Promise<{ projectId: string; campaignId: string }> {
		const svc = getNewsletterService(this.plugin);
		if (!svc) throw new Error('Newsletter service unavailable.');
		const sender = this.selectedSender();
		if (!sender) throw new Error('Select a verified sender first.');
		const host = this.selectedDomainHost();
		if (!host) throw new Error('Verify a sending domain first.');

		if (!this.built) {
			await this.handleBuildAndPreview();
		}
		if (!this.built) throw new Error('Build failed — fix errors before publishing.');
		if (!this.built.preflight.ok) {
			const firstErr = this.built.preflight.issues.find((i) => i.severity === 'error');
			throw new Error(firstErr?.message || 'Preflight check failed.');
		}

		let projectId = this.remoteProjectId;
		if (!projectId) {
			const proj = await ensureRemoteNewsletterProject(this.plugin, sender.fromName);
			if (!proj.success) throw new Error(String(proj.error || 'Failed to create newsletter project.'));
			projectId = proj.projectId;
			this.remoteProjectId = projectId;
		}

		const slug = slugifyNewsletterIssue(this.issueSlug || this.subject);
		const published = await publishNewsletterAssets(this.plugin, {
			localProjectName: this.built.projectName,
			remoteProjectId: projectId,
			newsletterHost: host,
			issueSlug: slug,
			webVisibility: this.webVisibility,
			theme: this.built.theme,
		});

		const payload = {
			senderId: sender.id,
			releaseId: published.releaseId,
			subject: this.subject.trim(),
			...(this.previewText.trim() ? { previewText: this.previewText.trim() } : {}),
			emailHtml: this.built.artifact.emailHtml,
			emailText: this.built.artifact.emailText,
			webVisibility: this.webVisibility,
			webUrl: this.webVisibility === 'email_only' ? null : published.newsletterUrl,
			audienceFilter: {
				sourceProjectIds: Array.from(this.selectedSourceIds),
			},
			trackOpens: true,
			trackClicks: true,
		};

		const existingDraft = this.campaigns.find(
			(c) => c.id === this.activeCampaignId && c.status === 'draft',
		);
		const res = existingDraft
			? await svc.updateCampaign(projectId, existingDraft.id, payload)
			: await svc.createCampaign(projectId, payload);

		if (!res.success || !res.data?.campaign?.id) {
			throw new Error(res.error || 'Failed to save campaign draft.');
		}

		this.activeCampaignId = res.data.campaign.id;
		const listed = await svc.listCampaigns(projectId);
		if (listed.success && listed.data) {
			this.campaigns = listed.data;
		}
		return { projectId, campaignId: res.data.campaign.id };
	}

	private async handleSendTest(): Promise<void> {
		const parsed = parseTestEmailsInput(this.testEmailsRaw);
		if (parsed.valid.length === 0) {
			new Notice('Enter at least one valid test email address.', 3000);
			return;
		}
		if (parsed.invalid.length > 0) {
			new Notice(`Ignored invalid address(es): ${parsed.invalid.join(', ')}`, 3500);
		}
		this.sendingTest = true;
		this.render();
		try {
			const { projectId, campaignId } = await this.publishAndSaveDraft();
			const svc = getNewsletterService(this.plugin);
			if (!svc) throw new Error('Newsletter service unavailable.');
			const res = await svc.sendTest(projectId, campaignId, parsed.valid);
			if (!res.success || !res.data) {
				throw new Error(res.error || 'Test send failed.');
			}
			const okCount = res.data.results.filter((r) => r.outcome === 'sent').length;
			new Notice(`Sent [TEST] email to ${okCount}/${parsed.valid.length} recipient(s).`, 4000);
		} catch (err) {
			new Notice(err instanceof Error ? err.message : String(err), 5000);
		} finally {
			this.sendingTest = false;
			this.render();
		}
	}

	private async handleFormalSend(): Promise<void> {
		if (this.selectedSourceIds.size === 0) {
			new Notice('Select at least one audience source site.', 3500);
			return;
		}
		const count = this.audienceEstimate?.recipients ?? 0;
		const confirmed = await confirmModal(this.plugin.app, {
			title: 'Send newsletter now?',
			message: [
				`Subject: ${this.subject.trim()}`,
				`Estimated recipients: ${count} active subscriber(s).`,
				'Once queued, emails will be dispatched through your verified sending domain.',
			],
			confirmText: `Send to ${count} subscriber(s)`,
			cancelText: 'Cancel',
		});
		if (!confirmed) return;

		this.sendingFormal = true;
		this.render();
		try {
			const { projectId, campaignId } = await this.publishAndSaveDraft();
			const svc = getNewsletterService(this.plugin);
			if (!svc) throw new Error('Newsletter service unavailable.');
			const sendRes = await svc.send(projectId, campaignId);
			if (!sendRes.success || !sendRes.data) {
				throw new Error(sendRes.error || 'Failed to enqueue newsletter send.');
			}
			new Notice(
				`Queued newsletter for ${sendRes.data.totalRecipients} recipient(s).`,
				4000,
			);
			this.viewMode = 'stats';
			await this.refreshActiveCampaign(false);
			this.startPolling();
		} catch (err) {
			new Notice(err instanceof Error ? err.message : String(err), 5000);
		} finally {
			this.sendingFormal = false;
			this.render();
		}
	}

	private async refreshActiveCampaign(silent: boolean): Promise<void> {
		if (!this.remoteProjectId || !this.activeCampaignId) return;
		const svc = getNewsletterService(this.plugin);
		if (!svc) return;
		const res = await svc.getCampaign(this.remoteProjectId, this.activeCampaignId);
		if (!res.success || !res.data) {
			if (!silent) new Notice(res.error || 'Failed to load campaign stats.', 3000);
			return;
		}
		this.activeCampaignDetail = res.data;
		const st = res.data.campaign.status;
		if (st !== 'queueing' && st !== 'sending') {
			this.stopPolling();
		}
		this.render();
	}

	private render(): void {
		const { contentEl } = this;
		contentEl.empty();

		const nav = contentEl.createDiv({ cls: 'mdf-nl-toolbar' });
		const composeTab = nav.createEl('button', {
			text: 'Compose & send',
			cls: this.viewMode === 'compose' ? 'mod-cta' : '',
		});
		composeTab.addEventListener('click', () => {
			this.viewMode = 'compose';
			this.render();
		});

		const statsTab = nav.createEl('button', {
			text: `Campaign stats (${this.campaigns.length})`,
			cls: this.viewMode === 'stats' ? 'mod-cta' : '',
		});
		statsTab.addEventListener('click', () => {
			this.viewMode = 'stats';
			if (!this.activeCampaignId && this.campaigns[0]?.id) {
				this.activeCampaignId = this.campaigns[0].id;
			}
			void this.refreshActiveCampaign(true);
			this.render();
		});

		const setupBtn = nav.createEl('button', { text: 'Email settings' });
		setupBtn.addEventListener('click', () => {
			new NewsletterSetupModal(this.plugin, { onChanged: () => void this.bootstrap() }).open();
		});

		if (this.loading) {
			contentEl.createEl('p', { text: 'Loading newsletter state…', cls: 'mdf-nl-muted' });
			return;
		}

		if (this.errorText) {
			contentEl.createEl('p', { text: this.errorText, cls: 'mdf-nl-error' });
			return;
		}

		if (!this.status?.tenant || this.senders.length === 0) {
			const banner = contentEl.createDiv({ cls: 'mdf-nl-card' });
			banner.createEl('p', {
				text: !this.status?.tenant
					? 'Newsletter email is not enabled on this account yet.'
					: 'Add and verify a sending domain + sender address before sending.',
			});
			new Setting(banner).addButton((btn) =>
				btn
					.setButtonText('Open email settings')
					.setCta()
					.onClick(() => {
						new NewsletterSetupModal(this.plugin, {
							onChanged: () => void this.bootstrap(),
						}).open();
					}),
			);
			return;
		}

		if (this.viewMode === 'stats') {
			this.renderStatsView(contentEl);
		} else {
			this.renderComposeView(contentEl);
		}
	}

	private renderComposeView(container: HTMLElement): void {
		new Setting(container)
			.setName('Subject')
			.addText((t) =>
				t
					.setPlaceholder('Issue subject line')
					.setValue(this.subject)
					.onChange((v) => {
						this.subject = v;
					}),
			);

		new Setting(container)
			.setName('Preview text')
			.setDesc('Shown next to the subject line in inbox lists.')
			.addText((t) =>
				t
					.setPlaceholder('Optional teaser text')
					.setValue(this.previewText)
					.onChange((v) => {
						this.previewText = v;
					}),
			);

		new Setting(container)
			.setName('Issue slug')
			.setDesc(`Hosted at https://${this.selectedDomainHost()}/i/${this.issueSlug || '…'}/`)
			.addText((t) =>
				t.setValue(this.issueSlug).onChange((v) => {
					this.issueSlug = v;
				}),
			);

		new Setting(container)
			.setName('Sender')
			.addDropdown((dd) => {
				for (const s of this.senders) {
					dd.addOption(s.id, `${s.fromName} <${s.fromEmail}>`);
				}
				dd.setValue(this.selectedSenderId).onChange((v) => {
					this.selectedSenderId = v;
					this.render();
				});
			});

		new Setting(container)
			.setName('Web edition visibility')
			.setDesc('Controls whether the browser link serves a hosted web copy.')
			.addDropdown((dd) => {
				dd.addOption('protected', 'Subscribers link only (noindex)');
				dd.addOption('public', 'Public web archive');
				dd.addOption('email_only', 'Email only (no web page, images still hosted)');
				dd.setValue(this.webVisibility).onChange((v) => {
					this.webVisibility = v as NewsletterWebVisibility;
				});
			});

		container.createEl('h4', { text: 'Audience sources' });
		if (this.audienceSites.length === 0) {
			container.createEl('p', {
				text: 'No published site projects found yet. You can still send a test email.',
				cls: 'mdf-nl-muted',
			});
		} else {
			const box = container.createDiv({ cls: 'mdf-nl-card' });
			for (const site of this.audienceSites) {
				new Setting(box)
					.setName(site.title)
					.setDesc(site.publicUrl || site.id)
					.addToggle((toggle) =>
						toggle.setValue(this.selectedSourceIds.has(site.id)).onChange((checked) => {
							if (checked) this.selectedSourceIds.add(site.id);
							else this.selectedSourceIds.delete(site.id);
							void this.refreshAudienceEstimate();
						}),
					);
			}
			const estLine = box.createDiv({ cls: 'mdf-nl-summary-line' });
			if (this.estimatingAudience) {
				estLine.setText('Estimating deduplicated subscribers…');
			} else if (this.audienceEstimate) {
				const rem = this.audienceEstimate.quota.remaining;
				estLine.setText(
					`Estimated recipients: ${this.audienceEstimate.recipients} · Monthly quota remaining: ${rem}`,
				);
			} else {
				const rem = this.status?.newsletterQuota.remaining ?? 0;
				estLine.setText(`Select one or more sites to estimate recipients · Monthly remaining: ${rem}`);
			}
		}

		container.createEl('h4', { text: 'Build, preflight & preview' });
		new Setting(container)
			.setName('Preview as subscriber')
			.setDesc('Replaces {{subscriber.name}} locally without sending any email.')
			.addText((t) =>
				t
					.setPlaceholder('Alex')
					.setValue(this.previewSubscriberName)
					.onChange((v) => {
						this.previewSubscriberName = v;
						if (this.built) this.render();
					}),
			)
			.addButton((btn) =>
				btn
					.setButtonText(this.building ? 'Building…' : 'Build & preview')
					.setCta()
					.setDisabled(this.building)
					.onClick(() => void this.handleBuildAndPreview()),
			);

		if (this.built) {
			const pf = this.built.preflight;
			const pfBox = container.createDiv({ cls: 'mdf-nl-card' });
			const kb = (pf.bytes / 1024).toFixed(1);
			pfBox.createDiv({
				text: `Preflight: ${pf.level.toUpperCase()} · Size: ${kb} KB · Theme: ${this.built.theme.slug}@${this.built.theme.version} · Inlined CSS: ${this.built.inlinedStylesheets.length}`,
				cls: pf.ok ? 'mdf-nl-ok' : 'mdf-nl-error',
			});
			for (const issue of pf.issues) {
				pfBox.createDiv({
					text: `[${issue.severity}] ${issue.message}`,
					cls: issue.severity === 'error' ? 'mdf-nl-error' : 'mdf-nl-warn',
				});
			}

			const previewHtml = renderPreviewEmail(this.built.artifact.emailHtml, {
				subscriberName: this.previewSubscriberName || 'Alex',
				siteName: this.selectedSender()?.fromName || this.plugin.app.vault.getName(),
				viewInBrowserUrl: this.built.artifact.webUrl,
			});
			const iframe = container.createEl('iframe', { cls: 'mdf-nl-preview-frame' });
			iframe.setAttr('sandbox', 'allow-same-origin');
			iframe.setAttr('srcdoc', previewHtml);
		}

		container.createEl('h4', { text: 'Send' });
		new Setting(container)
			.setName('Test email recipient(s)')
			.setDesc('Comma-separated emails (up to 10). Uploads assets and sends a test email.')
			.addText((t) =>
				t
					.setPlaceholder('you@example.com')
					.setValue(this.testEmailsRaw)
					.onChange((v) => {
						this.testEmailsRaw = v;
					}),
			)
			.addButton((btn) =>
				btn
					.setButtonText(this.sendingTest ? 'Sending test…' : 'Send [TEST]')
					.setDisabled(this.sendingTest || this.sendingFormal)
					.onClick(() => void this.handleSendTest()),
			);

		const recipientCount = this.audienceEstimate?.recipients ?? 0;
		new Setting(container)
			.setName('Formal dispatch')
			.setDesc(
				`Uploads assets, freezes snapshot, and dispatches to ${recipientCount} subscriber(s).`,
			)
			.addButton((btn) =>
				btn
					.setButtonText(
						this.sendingFormal ? 'Queuing…' : `Send to ${recipientCount} subscriber(s)`,
					)
					.setCta()
					.setDisabled(
						this.sendingFormal ||
							this.sendingTest ||
							this.selectedSourceIds.size === 0,
					)
					.onClick(() => void this.handleFormalSend()),
			);
	}

	private renderStatsView(container: HTMLElement): void {
		if (this.campaigns.length === 0) {
			container.createEl('p', {
				text: 'No campaigns sent from this vault yet.',
				cls: 'mdf-nl-muted',
			});
			return;
		}

		new Setting(container)
			.setName('Campaign')
			.addDropdown((dd) => {
				for (const c of this.campaigns) {
					dd.addOption(c.id, `[${c.status}] ${c.subject}`);
				}
				dd.setValue(this.activeCampaignId ?? this.campaigns[0]?.id ?? '').onChange((v) => {
					this.activeCampaignId = v;
					void this.refreshActiveCampaign(false);
				});
			})
			.addButton((btn) =>
				btn.setButtonText('Refresh').onClick(() => void this.refreshActiveCampaign(false)),
			);

		const detail = this.activeCampaignDetail;
		if (!detail) {
			container.createEl('p', { text: 'Loading campaign statistics…', cls: 'mdf-nl-muted' });
			return;
		}

		const c = detail.campaign;
		const p = detail.progress;
		const rates = computeCampaignRates(detail);

		const headerCard = container.createDiv({ cls: 'mdf-nl-card' });
		headerCard.createDiv({
			text: `${c.subject} — Status: ${c.status.toUpperCase()}`,
			cls: 'mdf-nl-summary-line',
		});
		if (c.webUrl) {
			const linkRow = headerCard.createDiv({ cls: 'mdf-nl-muted' });
			linkRow.createSpan({ text: 'Web edition: ' });
			const a = linkRow.createEl('a', { text: c.webUrl, href: c.webUrl });
			a.setAttr('target', '_blank');
		}
		headerCard.createDiv({
			text: `Progress: ${p.sent}/${c.totalRecipients} sent · ${p.delivered} delivered · ${p.queued} queued · ${p.sending} sending · ${p.failed} failed`,
			cls: 'mdf-nl-muted',
		});

		if (c.status === 'queueing' || c.status === 'sending') {
			new Setting(headerCard).addButton((btn) =>
				btn
					.setButtonText('Pause sending')
					.onClick(async () => {
						if (!this.remoteProjectId) return;
						const svc = getNewsletterService(this.plugin);
						if (!svc) return;
						const res = await svc.pause(this.remoteProjectId, c.id);
						if (!res.success) {
							new Notice(res.error || 'Could not pause campaign.', 3500);
							return;
						}
						new Notice('Campaign paused.', 2500);
						await this.refreshActiveCampaign(false);
					}),
			);
		}

		const grid = container.createDiv({ cls: 'mdf-nl-stats-grid' });
		const metrics: Array<[string, string]> = [
			['Sent', `${c.sentCount} / ${c.totalRecipients}`],
			['Delivered', `${c.deliveredCount} (${rates.deliveredPct})`],
			['Unique opens', `${c.uniqueOpenCount} (${rates.uniqueOpenPct})`],
			['Total opens', `${c.openCount} (human ~${rates.humanUniqueOpens}, machine ${c.machineOpenCount})`],
			['Unique clicks', `${c.uniqueClickCount} (${rates.uniqueClickPct})`],
			['Total clicks', `${c.clickCount}`],
			['Unsubscribes', `${c.unsubscribeCount}`],
			['Bounces / Complaints', `${c.bounceCount} / ${c.complaintCount}`],
		];
		for (const [label, value] of metrics) {
			const tile = grid.createDiv({ cls: 'mdf-nl-stat-tile' });
			tile.createDiv({ text: label, cls: 'mdf-nl-muted' });
			tile.createEl('strong', { text: value });
		}

		if (detail.topLinks.length > 0) {
			container.createEl('h4', { text: 'Top clicked links' });
			const linkList = container.createDiv({ cls: 'mdf-nl-card' });
			for (const link of detail.topLinks) {
				const row = linkList.createDiv({ cls: 'mdf-nl-link-row' });
				row.createSpan({ text: link.url, cls: 'mdf-nl-mono' });
				row.createEl('strong', {
					text: ` ${link.uniqueClickCount} unique (${link.clickCount} total)`,
				});
			}
		}
	}
}

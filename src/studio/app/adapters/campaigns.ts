/**
 * Studio Campaigns adapter — newsletter build, preview, send, and sending-domain setup.
 */
import {
	campaignSendPhases,
	campaignStatusLabel,
	emptyDeliveryStats,
	formatCampaignFromAddress,
	type CampaignComposerOptions,
	type CampaignDeliveryStats,
	type CampaignDraft,
	type CampaignEmailDomainOption,
	type CampaignJobDetail,
	type CampaignOverview,
	type CampaignRow,
	type CampaignSendPhase,
	type CampaignSenderOption,
	type CampaignStatus
} from '@mdfriday/ui/campaigns-shared';
import {
	formatNewsletterDate,
	normalizeNewsletterUrl,
	type NewsletterMetadata,
	type ThemeCatalogEntry,
	type WorkspaceCampaignAudience,
	type WorkspaceCampaignDetail
} from '@mdfriday/core';
import type { AddDomainChoice } from '@mdfriday/ui/add-domain-flow';
import {
	registerStudioDomain,
	runStudioAutomaticSetup,
	verifyDomainCredential,
	verifyStudioOwnership
} from './add-domain';
import type { DomainAutoPhase, DomainDnsRecord } from '@mdfriday/ui/domains-shared';
import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';
import { TFile } from 'obsidian';
import {
	buildNewsletterIssue,
	ensureRemoteNewsletterProject,
	getNewsletterService,
	publishNewsletterAssets,
	readNewsletterNote,
	renderLocalNewsletterPreview,
	withNewsletterBuildLock
} from '../../../newsletter/newsletter-service';
import {
	NEWSLETTER_DRAFT_FIELDS,
	newsletterFromName,
	slugifyNewsletterIssue,
	type NewsletterDraftDefaults
} from '../../../newsletter/newsletter-core';
import { NOTE_MEDIA_EXT } from '../../../media/note-media';
import { normalizeStoreProfile } from '../../../commerce/commerce-core';
import { vaultImageSrc } from '../../../branding/pick-vault-image';
import { loadStudioProjectContext } from './project-run';
import { loadStudioProjectStates, readCachedStudioProjectStates } from './project-state';
import { asNumber, asString, formatDay } from './studio-api';
import { authToken, manageOperations, workspacePath } from './manage-data';

const jobs = new Map<string, JobRecord>();
const previewCache = new Map<string, CampaignPreview>();
const PREVIEW_CACHE_LIMIT = 8;
const PREVIEW_TEXT_LIMIT = 200;
const campaignProject = new Map<string, string>();
let lastEmailDomainId = '';

type JobRecord = CampaignJobDetail & {
	plugin: FridayPlugin;
	projectId: string;
	listeners: Set<(job: CampaignJobDetail) => void>;
	timer?: ReturnType<typeof setTimeout>;
};

function campaignStatusCopy(plugin: FridayPlugin) {
	return {
		sending: studioT(plugin, 'campaigns_status_sending'),
		delivered: studioT(plugin, 'campaigns_status_delivered'),
		failed: studioT(plugin, 'campaigns_status_failed'),
		paused: studioT(plugin, 'campaigns_status_paused'),
		draft: studioT(plugin, 'campaigns_status_draft')
	};
}

function localizedSendPhases(plugin: FridayPlugin) {
	return campaignSendPhases().map((phase) => ({
		...phase,
		label:
			phase.id === 'prepare'
				? studioT(plugin, 'campaigns_phase_prepare')
				: phase.id === 'render'
					? studioT(plugin, 'campaigns_phase_render')
					: phase.id === 'upload'
						? studioT(plugin, 'campaigns_phase_upload')
						: phase.id === 'enqueue'
							? studioT(plugin, 'campaigns_phase_enqueue')
							: phase.id === 'deliver'
								? studioT(plugin, 'campaigns_phase_deliver')
								: studioT(plugin, 'campaigns_phase_ready')
	}));
}

function mapStatus(status: string): CampaignStatus {
	if (status === 'queueing' || status === 'sending') return 'sending';
	if (status === 'sent') return 'delivered';
	if (status === 'failed') return 'failed';
	if (status === 'paused') return 'paused';
	return 'draft';
}

function snapshotJob(job: JobRecord): CampaignJobDetail {
	return {
		id: job.id,
		name: job.name,
		subject: job.subject,
		sourceLabel: job.sourceLabel,
		fromEmail: job.fromEmail,
		status: job.status,
		phases: job.phases.map((p) => ({ ...p })),
		percentage: job.percentage,
		message: job.message,
		delivery: { ...job.delivery }
	};
}

function notify(job: JobRecord) {
	const snap = snapshotJob(job);
	for (const listener of job.listeners) listener(snap);
}

function deliveryFrom(row: Record<string, unknown> | { totalRecipients?: number; sentCount?: number; deliveredCount?: number }, progress?: Record<string, unknown>): CampaignDeliveryStats {
	const source = row as Record<string, unknown>;
	const total = asNumber(source.totalRecipients);
	const sent = progress ? asNumber(progress.sent) + asNumber(progress.delivered) : asNumber(source.sentCount);
	const delivered = progress ? asNumber(progress.delivered) : asNumber(source.deliveredCount);
	const failed = progress ? asNumber(progress.failed) + asNumber(progress.bounced) : 0;
	return {
		total,
		sent,
		delivered,
		failed,
		queued: progress ? asNumber(progress.queued) : Math.max(0, total - sent - failed),
		sending: progress ? asNumber(progress.sending) : 0
	};
}

function workspaceId(plugin: FridayPlugin): string | null {
	return plugin.getWorkspaceId?.() ?? plugin.settings.workspaceId ?? null;
}

function toCampaignOverview(plugin: FridayPlugin, source: Record<string, unknown>[]): CampaignOverview {
	const campaigns: CampaignRow[] = source.map((row) => {
		const status = mapStatus(asString(row.status));
		return {
			id: asString(row.id),
			name: asString(row.subject),
			sourceLabel: studioT(plugin, 'campaigns_audience'),
			sentAtLabel:
				formatDay(row.completedAt || row.queuedAt || row.createdAt) || studioT(plugin, 'campaigns_status_draft'),
			recipientsCount: asNumber(row.totalRecipients),
			status,
			statusLabel: campaignStatusLabel(status, campaignStatusCopy(plugin)),
			delivery: deliveryFrom(row)
		};
	});
	const live = [...jobs.values()].map((job) => ({
		id: job.id,
		name: job.name,
		sourceLabel: job.sourceLabel,
		sentAtLabel: job.status === 'sending' ? studioT(plugin, 'campaigns_status_sending') : studioT(plugin, 'audience_just_now'),
		recipientsCount: job.delivery.total,
		status: job.status,
		statusLabel: campaignStatusLabel(job.status, campaignStatusCopy(plugin)),
		delivery: { ...job.delivery }
	}));
	const liveIds = new Set(live.map((c) => c.id));
	const merged = [...live, ...campaigns.filter((c) => !liveIds.has(c.id))];
	const deliveredRecipients = merged.reduce(
		(sum, c) => sum + (c.status === 'delivered' ? c.recipientsCount : 0),
		0
	);
	return {
		metrics: [
			{
				id: 'sent',
				label: studioT(plugin, 'campaigns_metric_sent'),
				value: String(merged.filter((c) => c.status !== 'draft').length),
				hint: studioT(plugin, 'campaigns_metric_sent_hint'),
				tone: 'up'
			},
			{
				id: 'recipients',
				label: studioT(plugin, 'campaigns_metric_recipients'),
				value: deliveredRecipients.toLocaleString(),
				hint: studioT(plugin, 'campaigns_metric_recipients_hint'),
				tone: 'neutral'
			}
		],
		campaigns: merged
	};
}

/**
 * Campaign list loaded through the core service and its workspace cache.
 * `force` asks the remote service for the latest delivery progress while a campaign is sending.
 */
export async function loadCampaignOverview(
	plugin: FridayPlugin,
	options: { force?: boolean } = {}
): Promise<CampaignOverview> {
	const ops = manageOperations(plugin);
	const list = ops
		? await ops.listWorkspaceCampaigns(workspacePath(plugin), await authToken(plugin), {
				force: options.force === true,
				workspaceId: workspaceId(plugin)
			})
		: null;
	return toCampaignOverview(plugin, list?.campaigns ?? []);
}

/** Campaign list already stored in the workspace cache. Null when nothing is cached. */
export async function loadCachedCampaignOverview(plugin: FridayPlugin): Promise<CampaignOverview | null> {
	const ops = manageOperations(plugin);
	if (!ops) return null;
	const list = await ops.listWorkspaceCampaigns(workspacePath(plugin), null, { cachedOnly: true });
	return list ? toCampaignOverview(plugin, list.campaigns) : null;
}

/** Public address of each audience's site. Unpublished sites have none. */
async function loadAudienceSiteUrls(
	plugin: FridayPlugin,
	audiences: WorkspaceCampaignAudience[],
	cachedOnly: boolean
): Promise<Map<string, string>> {
	const urls = new Map<string, string>();
	if (audiences.length === 0) return urls;
	try {
		const states = cachedOnly
			? await readCachedStudioProjectStates(plugin)
			: await loadStudioProjectStates(plugin);
		await Promise.all(
			audiences.map(async ({ projectName }) => {
				if (!projectName) return;
				// The context loader selects the project synchronously; keep the user's selection.
				const previous = plugin.currentProjectName;
				const pending = loadStudioProjectContext(plugin, projectName, { cachedOnly, states });
				plugin.currentProjectName = previous;
				urls.set(projectName, normalizeNewsletterUrl((await pending).liveUrl));
			})
		);
	} catch {
		// The site URL is optional; the user can still enter one.
	}
	return urls;
}

export async function loadCampaignComposerOptions(
	plugin?: FridayPlugin,
	options: { cachedOnly?: boolean } = {}
): Promise<CampaignComposerOptions | null> {
	if (!plugin) return { forms: [], themes: [], files: [], senders: [], emailDomains: [] };
	const ops = manageOperations(plugin);
	const cachedOnly = options.cachedOnly === true;
	const token = cachedOnly ? null : await authToken(plugin);
	const path = workspacePath(plugin);
	const [audiences, catalog, senders, emailDomains] = await Promise.all([
		ops ? ops.listWorkspaceAudiences(path, token, { cachedOnly }) : ([] as WorkspaceCampaignAudience[]),
		ops ? ops.listThemes(path, token, cachedOnly) : ([] as ThemeCatalogEntry[]),
		listStudioSenders(plugin, { cachedOnly }),
		listStudioEmailDomains(plugin, { cachedOnly })
	]);
	if (cachedOnly && audiences === null) return null;
	const forms: CampaignComposerOptions['forms'] = [];
	const siteUrls = await loadAudienceSiteUrls(plugin, audiences ?? [], cachedOnly);
	for (const project of audiences ?? []) {
		const count = project.subscriberCount;
		const site = {
			siteName: project.projectTitle || project.projectName,
			siteUrl: siteUrls.get(project.projectName) ?? ''
		};
		const rows = project.forms;
		if (rows.length === 0) {
			forms.push({
				id: project.projectId,
				title: project.projectTitle || project.projectName,
				subscriberCount: count,
				siteLabel: project.projectTitle || project.projectName,
				...site
			});
			continue;
		}
		for (const row of rows) {
			forms.push({
				id: `${project.projectId}:${asString(row.id)}`,
				title: asString(row.title) || project.projectTitle || project.projectName,
				subscriberCount: count,
				siteLabel: project.projectTitle || project.projectName,
				...site
			});
		}
	}
	const themes = (catalog ?? [])
		.map((entry) => ({ slug: asString(entry.slug), name: asString(entry.name) }))
		.filter((entry) => /email|newsletter|essay/i.test(`${entry.slug} ${entry.name}`))
		.slice(0, 8)
		.map((entry) => ({ id: entry.slug, label: entry.name || entry.slug }));
	if (themes.length === 0) themes.push({ id: 'essay', label: studioT(plugin, 'campaigns_theme') });
	const files = plugin.app.vault
		.getMarkdownFiles()
		.filter((file) => !file.path.startsWith('_mdf_'))
		.slice(0, 80)
		.map((file) => ({ id: file.path, path: file.path, title: file.basename }));
	return { forms, themes, files, senders, emailDomains };
}

function sourceProjectId(formId: string): string {
	return formId.includes(':') ? formId.split(':')[0] : formId;
}

function noteFromDraft(plugin: FridayPlugin, draft: CampaignDraft): TFile | null {
	const file = plugin.app.vault.getAbstractFileByPath(draft.fileId);
	return file instanceof TFile ? file : null;
}

const LOCAL_PART_RE = /^[a-z0-9][a-z0-9._+-]{0,63}$/;

function campaignIdentity(
	plugin: FridayPlugin,
	draft: CampaignDraft,
	options: CampaignComposerOptions,
	opts?: { allowFallbackHost?: boolean }
): { domainId: string; domain: string; localPart: string; fromName: string; replyTo: string } {
	const selected = options.emailDomains.find((row) => row.id === draft.senderDomainId);
	const localPart = (draft.senderLocalPart.trim() || 'newsletter').toLowerCase();
	if (!LOCAL_PART_RE.test(localPart)) {
		throw new Error(studioT(plugin, 'campaigns_invalid_mailbox'));
	}
	if (!selected) {
		if (opts?.allowFallbackHost) {
			return {
				domainId: '',
				domain: 'mail.example.com',
				localPart,
				fromName: newsletterFromName(draft.authorName, draft.siteName),
				replyTo: draft.replyTo.trim()
			};
		}
		throw new Error(studioT(plugin, 'campaigns_need_domain'));
	}
	return {
		domainId: selected.id,
		domain: selected.domain,
		localPart,
		fromName: newsletterFromName(draft.authorName, draft.siteName),
		replyTo: draft.replyTo.trim()
	};
}

export function campaignSiteDefaults(
	formId: string,
	options: CampaignComposerOptions
): NewsletterDraftDefaults {
	const form = options.forms.find((row) => row.id === formId);
	return { siteName: form?.siteName ?? '', siteUrl: form?.siteUrl ?? '' };
}

export function campaignAuthorDefaults(plugin: FridayPlugin): NewsletterDraftDefaults {
	const profile = normalizeStoreProfile(plugin.settings.storeProfile);
	return {
		authorName: profile.displayName,
		authorAvatar: campaignAvatarSrc(plugin, profile.avatar) ? profile.avatar : '',
		address: plugin.settings.newsletterPostalAddress ?? '',
		date: formatNewsletterDate(new Date())
	};
}

export async function campaignNoteDefaults(
	plugin: FridayPlugin,
	fileId: string
): Promise<NewsletterDraftDefaults> {
	const file = plugin.app.vault.getAbstractFileByPath(fileId);
	if (!(file instanceof TFile)) return {};
	const note = await readNewsletterNote(plugin, file);
	return { subject: note.subject, description: note.description, date: note.date };
}

export function campaignAvatarSrc(plugin: FridayPlugin, avatar: string): string {
	const raw = avatar.trim();
	if (!raw) return '';
	if (/^https?:\/\//i.test(raw)) return normalizeNewsletterUrl(raw);
	return vaultImageSrc(plugin.app, raw.replace(/^\/+/, ''));
}

/** One mapping from draft to build input, shared by preview and send. */
function campaignBuildInput(
	draft: CampaignDraft,
	note: TFile,
	identity: ReturnType<typeof campaignIdentity>
) {
	const subject = draft.subject.trim() || draft.name.trim() || note.basename;
	const metadata: Partial<NewsletterMetadata> = {};
	for (const key of NEWSLETTER_DRAFT_FIELDS) metadata[key] = (draft[key] ?? '').trim();
	metadata.subject = subject;
	return {
		newsletterHost: identity.domain,
		issueSlug: slugifyNewsletterIssue(subject),
		webVisibility: 'email_only' as const,
		siteName: metadata.siteName || identity.fromName,
		subject,
		previewText: (metadata.description ?? '').slice(0, PREVIEW_TEXT_LIMIT).trim(),
		themeSlug: draft.themeId,
		metadata,
		fromLocalPart: identity.localPart
	};
}

function vaultMediaStamp(plugin: FridayPlugin): string {
	let latest = 0;
	let count = 0;
	for (const file of plugin.app.vault.getFiles()) {
		if (!NOTE_MEDIA_EXT.has(file.extension.toLowerCase())) continue;
		count += 1;
		if (file.stat.mtime > latest) latest = file.stat.mtime;
	}
	return `${count}:${latest}`;
}

export type CampaignPreview = { url: string; warning: string };

export async function runFakeEmailPreviewBuild(
	plugin: FridayPlugin,
	draft: CampaignDraft,
	options: CampaignComposerOptions,
	onProgress?: (pct: number, message: string) => void,
	isStale: () => boolean = () => false
): Promise<CampaignPreview> {
	if (!draft.fileId || !draft.themeId) throw new Error(studioT(plugin, 'campaigns_preview_need_note'));
	const note = noteFromDraft(plugin, draft);
	if (!note) throw new Error(studioT(plugin, 'campaigns_preview_need_note'));
	const identity = campaignIdentity(plugin, draft, options, { allowFallbackHost: true });
	// The preview does not depend on the mailbox or the issue slug.
	const input = { ...campaignBuildInput(draft, note, identity), issueSlug: 'preview', fromLocalPart: 'newsletter' };
	const key = JSON.stringify([note.path, note.stat.mtime, vaultMediaStamp(plugin), input]);
	const cached = previewCache.get(key);
	if (cached) {
		onProgress?.(100, studioT(plugin, 'campaigns_preview_cached'));
		return cached;
	}
	onProgress?.(20, studioT(plugin, 'campaigns_preview_resolving'));
	const result = await withNewsletterBuildLock(async () => {
		if (isStale()) return { url: '', warning: '' };
		onProgress?.(55, studioT(plugin, 'campaigns_preview_rendering'));
		const built = await buildNewsletterIssue(plugin, note, input);
		const html = await renderLocalNewsletterPreview(built);
		return {
			url: URL.createObjectURL(new Blob([html], { type: 'text/html' })),
			warning: [
				missingMediaMessage(plugin, built.missingMedia),
				built.unrenderedBlocks
					? studioT(plugin, 'campaigns_unrendered_blocks', { count: built.unrenderedBlocks })
					: ''
			]
				.filter(Boolean)
				.join(' ')
		};
	});
	if (!result.url) return result;
	previewCache.set(key, result);
	for (const [oldKey, old] of previewCache) {
		if (previewCache.size <= PREVIEW_CACHE_LIMIT) break;
		previewCache.delete(oldKey);
		URL.revokeObjectURL(old.url);
	}
	onProgress?.(100, studioT(plugin, 'campaigns_preview_ready'));
	return result;
}

function missingMediaMessage(plugin: FridayPlugin, missing: string[]): string {
	return missing.length ? studioT(plugin, 'campaigns_missing_media', { files: missing.join(', ') }) : '';
}

export async function fakeCampaignTestSend(draft: CampaignDraft, plugin?: FridayPlugin): Promise<void> {
	if (!plugin) throw new Error('plugin required');
	const options = await loadCampaignComposerOptions(plugin);
	if (!options) throw new Error(studioT(plugin, 'campaigns_test_failed'));
	const job = await prepareCampaign(plugin, draft, options);
	const svc = getNewsletterService(plugin);
	if (!svc) throw new Error(studioT(plugin, 'campaigns_test_failed'));
	const email = draft.testEmail.trim();
	if (!email) throw new Error(studioT(plugin, 'campaigns_test_failed'));
	const res = await svc.sendTest(job.projectId, job.campaignId, [email]);
	if (!res.success) throw new Error(res.error || studioT(plugin, 'campaigns_test_failed'));
	const failed = res.data?.results?.find((row) => row.outcome === 'failed');
	if (failed) throw new Error(failed.error || studioT(plugin, 'campaigns_test_failed'));
}

async function prepareCampaign(
	plugin: FridayPlugin,
	draft: CampaignDraft,
	options: CampaignComposerOptions
): Promise<{ projectId: string; campaignId: string; builtHtml: string }> {
	const svc = getNewsletterService(plugin);
	if (!svc) throw new Error(studioT(plugin, 'campaigns_preview_failed'));
	const identity = campaignIdentity(plugin, draft, options);
	const note = noteFromDraft(plugin, draft);
	if (!note) throw new Error(studioT(plugin, 'campaigns_preview_need_note'));
	const sourceId = sourceProjectId(draft.formId);
	if (!sourceId) throw new Error(studioT(plugin, 'campaigns_select_form'));
	const input = campaignBuildInput(draft, note, identity);
	const project = await ensureRemoteNewsletterProject(plugin, identity.fromName);
	if (project.success === false) throw new Error(project.error);
	const { built, published } = await withNewsletterBuildLock(async () => {
		const built = await buildNewsletterIssue(plugin, note, input);
		if (built.missingMedia.length) throw new Error(missingMediaMessage(plugin, built.missingMedia));
		const published = await publishNewsletterAssets(plugin, {
			localProjectName: built.projectName,
			remoteProjectId: project.projectId,
			newsletterHost: input.newsletterHost,
			issueSlug: input.issueSlug,
			webVisibility: input.webVisibility,
			theme: built.theme
		});
		return { built, published };
	});
	const created = await svc.createCampaign(project.projectId, {
		domainId: identity.domainId,
		fromLocalPart: identity.localPart,
		fromName: identity.fromName,
		replyTo: identity.replyTo || null,
		releaseId: published.releaseId,
		subject: input.subject,
		previewText: input.previewText,
		emailHtml: built.artifact.emailHtml,
		emailText: built.artifact.emailText,
		webVisibility: 'email_only',
		webUrl: null,
		audienceFilter: { sourceProjectIds: [sourceId] },
		trackOpens: true,
		trackClicks: true
	});
	if (!created.success || !created.data?.campaign?.id) {
		throw new Error(created.error || studioT(plugin, 'campaigns_test_failed'));
	}
	campaignProject.set(created.data.campaign.id, project.projectId);
	await manageOperations(plugin)?.invalidateWorkspaceCampaigns(workspacePath(plugin));
	return {
		projectId: project.projectId,
		campaignId: created.data.campaign.id,
		builtHtml: built.artifact.emailHtml
	};
}

function completedPhases(plugin: FridayPlugin, failed = false): CampaignSendPhase[] {
	const phases = localizedSendPhases(plugin);
	if (!failed) return phases.map((phase) => ({ ...phase, status: 'complete' as const }));
	return phases.map((phase, index) => ({
		...phase,
		status:
			index < phases.length - 2
				? ('complete' as const)
				: index === phases.length - 2
					? ('failed' as const)
					: ('skipped' as const)
	}));
}

async function pollJob(job: JobRecord) {
	const svc = getNewsletterService(job.plugin);
	if (!svc) return;
	const detail = await svc.getCampaign(job.projectId, job.id);
	if (!detail.success || !detail.data) {
		job.timer = window.setTimeout(() => void pollJob(job), 3000);
		return;
	}
	const status = mapStatus(detail.data.campaign.status);
	job.status = status;
	job.delivery = deliveryFrom(detail.data.campaign, detail.data.progress);
	job.percentage = status === 'sending' ? Math.min(96, 40 + Math.round((job.delivery.sent / Math.max(1, job.delivery.total)) * 55)) : 100;
	job.message =
		status === 'sending'
			? studioT(job.plugin, 'campaigns_progress_line', {
					sent: job.delivery.sent,
					total: job.delivery.total,
					delivered: job.delivery.delivered,
					failed: job.delivery.failed
				})
			: status === 'failed'
				? studioT(job.plugin, 'campaigns_status_failed')
				: studioT(job.plugin, 'campaigns_complete');
	if (status !== 'sending') {
		job.phases = completedPhases(job.plugin, status === 'failed');
		notify(job);
		return;
	}
	notify(job);
	job.timer = window.setTimeout(() => void pollJob(job), 3000);
}

export function startCampaignSendJob(
	plugin: FridayPlugin,
	draft: CampaignDraft,
	options: CampaignComposerOptions
): CampaignJobDetail {
	const form = options.forms.find((f) => f.id === draft.formId);
	const sender = options.senders.find((s) => s.id === draft.senderId);
	const selectedDomain = options.emailDomains.find((d) => d.id === draft.senderDomainId);
	const id = `camp-pending-${Date.now()}`;
	const job: JobRecord = {
		id,
		name: draft.name.trim() || draft.subject.trim() || studioT(plugin, 'campaigns_untitled'),
		subject: draft.subject.trim() || studioT(plugin, 'campaigns_untitled_subject'),
		sourceLabel: form?.title || studioT(plugin, 'campaigns_audience'),
		fromEmail: selectedDomain
			? formatCampaignFromAddress(draft.senderLocalPart, selectedDomain.domain)
			: sender?.fromEmail || '',
		status: 'sending',
		phases: localizedSendPhases(plugin),
		percentage: 4,
		message: studioT(plugin, 'campaigns_queued'),
		delivery: emptyDeliveryStats(form?.subscriberCount ?? 0),
		plugin,
		projectId: '',
		listeners: new Set()
	};
	jobs.set(id, job);
	void (async () => {
		try {
			const prepared = await prepareCampaign(plugin, draft, options);
			const svc = getNewsletterService(plugin);
			if (!svc) throw new Error(studioT(plugin, 'campaigns_preview_failed'));
			const sent = await svc.send(prepared.projectId, prepared.campaignId);
			if (!sent.success) throw new Error(sent.error || studioT(plugin, 'campaigns_status_failed'));
			await manageOperations(plugin)?.invalidateWorkspaceCampaigns(workspacePath(plugin));
			jobs.delete(id);
			job.id = prepared.campaignId;
			job.projectId = prepared.projectId;
			job.delivery = emptyDeliveryStats(sent.data?.totalRecipients ?? job.delivery.total);
			jobs.set(job.id, job);
			notify(job);
			void pollJob(job);
		} catch (error) {
			job.status = 'failed';
			job.percentage = 100;
			job.message = error instanceof Error ? error.message : studioT(plugin, 'campaigns_status_failed');
			job.phases = completedPhases(plugin, true);
			notify(job);
		}
	})();
	return snapshotJob(job);
}

export function getCampaignJob(plugin: FridayPlugin, id: string): CampaignJobDetail | null {
	const job = jobs.get(id);
	if (job) return snapshotJob(job);
	void plugin;
	return null;
}

function remoteCampaignJob(plugin: FridayPlugin, detail: WorkspaceCampaignDetail): CampaignJobDetail {
	const campaign = detail.campaign;
	const status = mapStatus(asString(campaign.status));
	const hasProgress = Object.keys(detail.progress).length > 0;
	const delivery = deliveryFrom(campaign, hasProgress ? detail.progress : undefined);
	if (!hasProgress) delivery.failed = asNumber(campaign.bounceCount);
	const subject = asString(campaign.subject) || studioT(plugin, 'campaigns_untitled_subject');
	let phases: CampaignSendPhase[];
	if (status === 'draft') {
		phases = localizedSendPhases(plugin);
	} else if (status === 'sending') {
		phases = localizedSendPhases(plugin).map((phase, index) => ({
			...phase,
			status: index < 4 ? 'complete' : index === 4 ? 'running' : 'pending'
		}));
	} else {
		phases = completedPhases(plugin, status === 'failed');
	}
	const percentage =
		status === 'sending'
			? Math.min(96, 40 + Math.round((delivery.sent / Math.max(1, delivery.total)) * 55))
			: status === 'draft'
				? 0
				: 100;
	const message =
		status === 'sending'
			? studioT(plugin, 'campaigns_progress_line', {
					sent: delivery.sent,
					total: delivery.total,
					delivered: delivery.delivered,
					failed: delivery.failed
				})
			: status === 'failed'
				? studioT(plugin, 'campaigns_status_failed')
				: status === 'draft'
					? studioT(plugin, 'campaigns_status_draft')
					: studioT(plugin, 'campaigns_complete');
	return {
		id: asString(campaign.id),
		name: subject,
		subject,
		sourceLabel: detail.audienceNames.length ? detail.audienceNames.join(', ') : studioT(plugin, 'campaigns_audience'),
		fromEmail: detail.fromEmail,
		status,
		phases,
		percentage,
		message,
		delivery
	};
}

/**
 * Detail shown when a campaign is opened from the list.
 * A send started in this session uses its live job; other campaigns are loaded through the core service.
 */
export async function loadCampaignJob(
	plugin: FridayPlugin,
	id: string,
	options: { cachedOnly?: boolean; force?: boolean } = {}
): Promise<CampaignJobDetail | null> {
	const live = getCampaignJob(plugin, id);
	if (live) return live;
	const ops = manageOperations(plugin);
	if (!ops) return null;
	const detail = await ops.getWorkspaceCampaign(
		workspacePath(plugin),
		id,
		options.cachedOnly ? null : await authToken(plugin),
		{
			cachedOnly: options.cachedOnly === true,
			force: options.force === true,
			workspaceId: workspaceId(plugin)
		}
	);
	return detail ? remoteCampaignJob(plugin, detail) : null;
}

export function subscribeCampaignJob(
	id: string,
	listener: (job: CampaignJobDetail) => void
): () => void {
	const pending = [...jobs.values()].find((job) => job.id === id) ?? jobs.get(id);
	if (!pending) return () => {};
	pending.listeners.add(listener);
	listener(snapshotJob(pending));
	return () => {
		pending.listeners.delete(listener);
	};
}

export async function verifySenderCredential(choice: AddDomainChoice, plugin?: FridayPlugin): Promise<void> {
	if (!plugin) throw new Error('plugin required');
	await verifyDomainCredential(plugin, choice);
}

export async function registerSenderDomain(
	hostname: string,
	choice: AddDomainChoice,
	plugin?: FridayPlugin
): Promise<{ ownership: DomainDnsRecord[]; autoPhases?: DomainAutoPhase[] }> {
	if (!plugin) throw new Error('plugin required');
	const records = await registerStudioDomain(plugin, hostname, { ...choice, purpose: 'email' });
	lastEmailDomainId = '';
	await manageOperations(plugin)?.invalidateEmailSenders(workspacePath(plugin));
	const svc = getNewsletterService(plugin);
	const listed = svc ? await svc.listDomains() : null;
	const match = listed?.success ? listed.data?.find((row) => row.domain === hostname.trim().toLowerCase()) : undefined;
	if (match) lastEmailDomainId = match.id;
	return { ownership: records.ownership };
}

export async function verifySenderOwnership(
	plugin?: FridayPlugin
): Promise<{ ready: boolean; records: DomainDnsRecord[]; error: string }> {
	if (!plugin) throw new Error('plugin required');
	const result = await verifyStudioOwnership(plugin);
	if (result.ready) await manageOperations(plugin)?.invalidateEmailSenders(workspacePath(plugin));
	return result;
}

export async function runSenderAutomaticSetup(
	plugin: FridayPlugin,
	hostname: string,
	handlers: {
		onProgress: (state: {
			phases: DomainAutoPhase[];
			percentage: number;
			message: string;
		}) => void;
	},
	choice?: AddDomainChoice
): Promise<void> {
	await runStudioAutomaticSetup(
		plugin,
		'email',
		hostname,
		choice ?? {
			purpose: 'email',
			method: 'automatic',
			provider: 'cloudflare',
			credential: { label: '', values: {} },
			credentialVerified: true
		},
		handlers
	);
	await manageOperations(plugin)?.invalidateEmailSenders(workspacePath(plugin));
}

export async function addStudioSender(
	sender: CampaignSenderOption,
	plugin?: FridayPlugin
): Promise<CampaignSenderOption> {
	if (!plugin) return sender;
	const svc = getNewsletterService(plugin);
	if (!svc) return sender;
	const localPart = sender.fromEmail.split('@')[0] || 'newsletter';
	const domainId =
		lastEmailDomainId ||
		(await svc.listDomains()).data?.find((row) => row.domain === sender.domainHost)?.id ||
		'';
	if (!domainId) return sender;
	const created = await svc.createSender({
		domainId,
		fromLocalPart: localPart,
		fromName: sender.fromName || studioT(plugin, 'sender_display_default'),
		replyTo: sender.replyTo || null
	});
	if (!created.success || !created.data) return sender;
	await manageOperations(plugin)?.invalidateEmailSenders(workspacePath(plugin));
	return {
		id: created.data.id,
		fromEmail: created.data.fromEmail,
		fromName: created.data.fromName,
		replyTo: created.data.replyTo || '',
		domainHost: sender.domainHost
	};
}

export async function listStudioEmailDomains(
	plugin?: FridayPlugin,
	options: { cachedOnly?: boolean } = {}
): Promise<CampaignEmailDomainOption[]> {
	if (!plugin) return [];
	const ops = manageOperations(plugin);
	if (!ops) return [];
	const domains = await ops.listEmailDomains(
		workspacePath(plugin),
		options.cachedOnly ? null : await authToken(plugin),
		{ cachedOnly: options.cachedOnly === true }
	);
	return domains
		.filter((row) => row.verificationStatus === 'verified' || Boolean(row.verifiedAt))
		.map((row) => ({ id: asString(row.id), domain: asString(row.domain) }));
}

export async function listStudioSenders(
	plugin?: FridayPlugin,
	options: { cachedOnly?: boolean } = {}
): Promise<CampaignSenderOption[]> {
	if (!plugin) return [];
	const ops = manageOperations(plugin);
	if (!ops) return [];
	const token = options.cachedOnly ? null : await authToken(plugin);
	const [senders, domains] = await Promise.all([
		ops.listEmailSenders(workspacePath(plugin), token, { cachedOnly: options.cachedOnly === true }),
		ops.listEmailDomains(workspacePath(plugin), token, { cachedOnly: options.cachedOnly === true })
	]);
	return senders.map((row) => ({
		id: asString(row.id),
		fromEmail: asString(row.fromEmail),
		fromName: asString(row.fromName),
		replyTo: asString(row.replyTo),
		domainHost: asString(domains.find((d) => d.id === row.domainId)?.domain)
	}));
}

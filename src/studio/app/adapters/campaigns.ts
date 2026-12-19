/**
 * Fake Campaigns adapter for Studio UI development.
 * Includes a long-running send queue (resume from list) and Agent-style preview builds.
 */
import {
	campaignSendPhases,
	campaignStatusLabel,
	emptyDeliveryStats,
	type CampaignComposerOptions,
	type CampaignDeliveryStats,
	type CampaignDraft,
	type CampaignJobDetail,
	type CampaignOverview,
	type CampaignRow,
	type CampaignSendPhase,
	type CampaignSenderOption
} from '@mdfriday/ui/campaigns-shared';
import type { AddDomainChoice } from '@mdfriday/ui/add-domain-flow';
import {
	fakeOwnershipRecords,
	fakeRegisterDomain,
	fakeVerifyCredential,
	fakeVerifyOwnership,
	runFakeAutomaticSetup
} from './add-domain';
import type { DomainAutoPhase, DomainDnsRecord } from '@mdfriday/ui/domains-shared';
import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let senders: CampaignSenderOption[] = [
	{
		id: 'snd-1',
		fromEmail: 'newsletter@mail.example.com',
		fromName: 'MDFriday Notes',
		replyTo: 'editor@example.com',
		domainHost: 'mail.example.com'
	}
];

const historyCampaigns: CampaignRow[] = [
	{
		id: 'camp-1',
		name: 'March essay',
		sourceLabel: 'Homepage subscribe',
		sentAtLabel: '12 Mar 2026, 09:40',
		recipientsCount: 512,
		status: 'delivered',
		statusLabel: undefined
	},
	{
		id: 'camp-2',
		name: 'Product update',
		sourceLabel: 'Docs sidebar form',
		sentAtLabel: '28 Feb 2026, 16:12',
		recipientsCount: 388,
		status: 'delivered',
		statusLabel: undefined
	},
	{
		id: 'camp-3',
		name: 'Welcome series #1',
		sourceLabel: 'Homepage subscribe + Import',
		sentAtLabel: '4 Jan 2026, 11:05',
		recipientsCount: 384,
		status: 'delivered',
		statusLabel: undefined
	}
];

type JobRecord = CampaignJobDetail & {
	draft: CampaignDraft;
	plugin: FridayPlugin;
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

const jobs = new Map<string, JobRecord>();
const previewUrls = new Map<string, string>();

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

function jobToRow(job: JobRecord): CampaignRow {
	return {
		id: job.id,
		name: job.name,
		sourceLabel: job.sourceLabel,
		sentAtLabel:
			job.status === 'sending'
				? studioT(job.plugin, 'campaigns_status_sending')
				: studioT(job.plugin, 'audience_just_now'),
		recipientsCount: job.delivery.total,
		status: job.status,
		statusLabel: campaignStatusLabel(job.status, campaignStatusCopy(job.plugin)),
		delivery: { ...job.delivery }
	};
}

export async function loadCampaignOverview(plugin: FridayPlugin): Promise<CampaignOverview> {
	await sleep(120);
	const live = [...jobs.values()].map(jobToRow);
	const liveIds = new Set(live.map((c) => c.id));
	const campaigns = [
		...live,
		...historyCampaigns
			.filter((c) => !liveIds.has(c.id))
			.map((c) => ({
				...c,
				statusLabel: campaignStatusLabel(c.status, campaignStatusCopy(plugin))
			}))
	];
	const deliveredRecipients =
		campaigns.reduce((sum, c) => sum + (c.status === 'delivered' ? c.recipientsCount : 0), 0) ||
		1284;
	return {
		metrics: [
			{
				id: 'sent',
				label: studioT(plugin, 'campaigns_metric_sent'),
				value: String(campaigns.filter((c) => c.status !== 'draft').length),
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
		campaigns
	};
}

export async function loadCampaignComposerOptions(): Promise<CampaignComposerOptions> {
	await sleep(100);
	return {
		forms: [
			{
				id: 'form-home',
				title: 'Homepage subscribe',
				subscriberCount: 512,
				siteLabel: 'Personal site'
			},
			{
				id: 'form-docs',
				title: 'Docs sidebar form',
				subscriberCount: 388,
				siteLabel: 'Docs'
			},
			{
				id: 'form-course',
				title: 'Course waitlist',
				subscriberCount: 96,
				siteLabel: 'Course hub'
			}
		],
		themes: [
			{ id: 'theme-essay', label: 'Essay' },
			{ id: 'theme-digest', label: 'Digest' },
			{ id: 'theme-plain', label: 'Plain' }
		],
		files: [
			{ id: 'note-march', path: 'Newsletters/2026-03-essay.md', title: '2026-03-essay' },
			{ id: 'note-update', path: 'Newsletters/product-update.md', title: 'product-update' },
			{ id: 'note-welcome', path: 'Writing/welcome.md', title: 'welcome' },
			{ id: 'note-deep', path: 'Projects/ship-notes.md', title: 'ship-notes' }
		],
		senders: [...senders]
	};
}

function escapeHtml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

function buildPreviewDocument(
	plugin: FridayPlugin,
	draft: CampaignDraft,
	options: CampaignComposerOptions
): string {
	const file = options.files.find((f) => f.id === draft.fileId);
	const theme = options.themes.find((t) => t.id === draft.themeId);
	const sender = options.senders.find((s) => s.id === draft.senderId);
	const title = draft.subject || file?.title || file?.path || studioT(plugin, 'campaigns_untitled_subject');
	const noteTitle = file?.title || file?.path || studioT(plugin, 'campaigns_preview_note_fallback');
	const body = studioT(plugin, 'campaigns_preview_body', { title: noteTitle });
	return `<!doctype html><html><head><meta charset="utf-8"><style>
body{margin:0;font-family:Georgia,serif;color:#111;background:#fff}
.wrap{padding:28px 24px;max-width:560px;margin:0 auto}
h1{font-size:22px;line-height:1.3;margin:0 0 12px}
p{font-size:15px;line-height:1.6;margin:0 0 12px;color:#333}
.meta{font-size:12px;color:#64748b;margin-bottom:18px}
</style></head><body><div class="wrap">
<p class="meta">${escapeHtml(studioT(plugin, 'campaigns_preview_theme'))}: ${escapeHtml(theme?.label || '—')} · ${escapeHtml(studioT(plugin, 'campaigns_preview_source'))}: ${escapeHtml(file?.path || '—')}</p>
<h1>${escapeHtml(title)}</h1>
<p>${escapeHtml(body)}</p>
<p>${escapeHtml(studioT(plugin, 'campaigns_preview_thanks'))}<br/>${escapeHtml(sender?.fromName || studioT(plugin, 'campaigns_from_fallback'))}</p>
</div></body></html>`;
}

/** Agent-style local preview: progress callbacks, then a blob URL for the iframe. */
export async function runFakeEmailPreviewBuild(
	plugin: FridayPlugin,
	draft: CampaignDraft,
	options: CampaignComposerOptions,
	onProgress?: (pct: number, message: string) => void
): Promise<{ url: string }> {
	if (!draft.fileId || !draft.themeId) throw new Error(studioT(plugin, 'campaigns_preview_need_note'));
	const key = `${draft.fileId}:${draft.themeId}:${draft.subject}`;
	const existing = previewUrls.get(key);
	if (existing) {
		onProgress?.(100, studioT(plugin, 'campaigns_preview_cached'));
		return { url: existing };
	}

	const steps = [
		{ pct: 12, message: studioT(plugin, 'campaigns_preview_resolving') },
		{ pct: 34, message: studioT(plugin, 'campaigns_preview_loading_theme') },
		{ pct: 58, message: studioT(plugin, 'campaigns_preview_rendering') },
		{ pct: 78, message: studioT(plugin, 'campaigns_preview_inlining') },
		{ pct: 92, message: studioT(plugin, 'campaigns_preview_starting') }
	];
	for (const step of steps) {
		onProgress?.(step.pct, step.message);
		await sleep(280);
	}

	const html = buildPreviewDocument(plugin, draft, options);
	const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
	previewUrls.set(key, url);
	onProgress?.(100, studioT(plugin, 'campaigns_preview_ready'));
	return { url };
}

export async function fakeCampaignTestSend(_draft: CampaignDraft): Promise<void> {
	await sleep(700);
}

function advanceDelivery(
	delivery: CampaignDeliveryStats,
	chunk: number
): CampaignDeliveryStats {
	const remaining = Math.max(0, delivery.total - delivery.sent - delivery.failed);
	const take = Math.min(remaining, chunk);
	const failTake = take > 8 ? 1 : 0;
	const sentTake = take - failTake;
	const nextSent = delivery.sent + sentTake;
	const nextFailed = delivery.failed + failTake;
	const nextDelivered = Math.min(nextSent, delivery.delivered + Math.max(0, sentTake - 1));
	const done = nextSent + nextFailed;
	return {
		total: delivery.total,
		sent: nextSent,
		failed: nextFailed,
		delivered: nextDelivered,
		queued: Math.max(0, delivery.total - done),
		sending: done < delivery.total ? Math.min(12, delivery.total - done) : 0
	};
}

async function tickJob(job: JobRecord) {
	const phases = job.phases;
	const runningIdx = phases.findIndex((p) => p.status === 'running');
	const pendingIdx = phases.findIndex((p) => p.status === 'pending');
	const idx = runningIdx >= 0 ? runningIdx : pendingIdx;
	if (idx < 0) return;

	if (phases[idx].status === 'pending') {
		phases[idx] = { ...phases[idx], status: 'running' };
		job.message =
			phases[idx].id === 'deliver'
				? studioT(job.plugin, 'campaigns_delivering')
				: `${phases[idx].label}…`;
		job.percentage = Math.round((idx / phases.length) * 100);
		notify(job);
		job.timer = setTimeout(() => void tickJob(job), phases[idx].id === 'deliver' ? 450 : 380);
		return;
	}

	if (phases[idx].id === 'deliver') {
		job.delivery = advanceDelivery(job.delivery, 48);
		const done = job.delivery.sent + job.delivery.failed >= job.delivery.total;
		job.message = studioT(job.plugin, 'campaigns_progress_line', {
			sent: job.delivery.sent,
			total: job.delivery.total,
			delivered: job.delivery.delivered,
			failed: job.delivery.failed
		});
		job.percentage = Math.min(
			96,
			Math.round(55 + (job.delivery.sent / Math.max(1, job.delivery.total)) * 40)
		);
		notify(job);
		if (!done) {
			job.timer = setTimeout(() => void tickJob(job), 420);
			return;
		}
	}

	phases[idx] = { ...phases[idx], status: 'complete' };
	const nextPending = phases.findIndex((p) => p.status === 'pending');
	if (nextPending < 0) {
		job.status = 'delivered';
		job.percentage = 100;
		job.message = studioT(job.plugin, 'campaigns_complete');
		job.delivery = {
			...job.delivery,
			queued: 0,
			sending: 0,
			delivered: Math.max(job.delivery.delivered, job.delivery.sent)
		};
		notify(job);
		historyCampaigns.unshift(jobToRow(job));
		return;
	}

	job.timer = setTimeout(() => void tickJob(job), 120);
}

export function startCampaignSendJob(
	plugin: FridayPlugin,
	draft: CampaignDraft,
	options: CampaignComposerOptions
): CampaignJobDetail {
	const form = options.forms.find((f) => f.id === draft.formId);
	const sender = options.senders.find((s) => s.id === draft.senderId);
	const total = form?.subscriberCount ?? 0;
	const id = `camp-live-${Date.now()}`;
	const job: JobRecord = {
		id,
		name: draft.name.trim() || draft.subject.trim() || studioT(plugin, 'campaigns_untitled'),
		subject: draft.subject.trim() || studioT(plugin, 'campaigns_untitled_subject'),
		sourceLabel: form?.title || studioT(plugin, 'campaigns_audience'),
		fromEmail: sender?.fromEmail || 'newsletter@example.com',
		status: 'sending',
		phases: localizedSendPhases(plugin),
		percentage: 0,
		message: studioT(plugin, 'campaigns_queued'),
		delivery: emptyDeliveryStats(total),
		draft: { ...draft },
		plugin,
		listeners: new Set()
	};
	jobs.set(id, job);
	job.timer = setTimeout(() => void tickJob(job), 200);
	return snapshotJob(job);
}

function completedPhases(plugin: FridayPlugin, failed = false): CampaignSendPhase[] {
	const phases = localizedSendPhases(plugin);
	if (!failed) {
		return phases.map((phase) => ({ ...phase, status: 'complete' as const }));
	}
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

/** History / completed rows are not always in the live job map — materialize for the progress sheet. */
function rowToJobDetail(plugin: FridayPlugin, row: CampaignRow): CampaignJobDetail {
	const failed = row.status === 'failed';
	const total = row.recipientsCount;
	const delivery =
		row.delivery ??
		(failed
			? {
					total,
					sent: Math.max(0, total - Math.ceil(total * 0.08)),
					delivered: Math.max(0, total - Math.ceil(total * 0.12)),
					failed: Math.ceil(total * 0.08),
					queued: 0,
					sending: 0
				}
			: {
					total,
					sent: total,
					delivered: total,
					failed: 0,
					queued: 0,
					sending: 0
				});

	return {
		id: row.id,
		name: row.name,
		subject: row.name,
		sourceLabel: row.sourceLabel,
		fromEmail: senders[0]?.fromEmail || 'newsletter@mail.example.com',
		status: row.status,
		phases: completedPhases(plugin, failed),
		percentage: 100,
		message: failed ? studioT(plugin, 'campaigns_status_failed') : studioT(plugin, 'campaigns_complete'),
		delivery
	};
}

export function getCampaignJob(plugin: FridayPlugin, id: string): CampaignJobDetail | null {
	const job = jobs.get(id);
	if (job) return snapshotJob(job);
	const history = historyCampaigns.find((row) => row.id === id);
	return history ? rowToJobDetail(plugin, history) : null;
}

export function subscribeCampaignJob(
	id: string,
	listener: (job: CampaignJobDetail) => void
): () => void {
	const job = jobs.get(id);
	if (!job) return () => {};
	job.listeners.add(listener);
	listener(snapshotJob(job));
	return () => {
		job.listeners.delete(listener);
	};
}

/** Domain helpers reused by AddSendingAddressDialog (email purpose). */
export async function verifySenderCredential(choice: AddDomainChoice): Promise<void> {
	await fakeVerifyCredential(choice);
}

export async function registerSenderDomain(
	hostname: string,
	choice: AddDomainChoice
): Promise<{ ownership: DomainDnsRecord[]; autoPhases?: DomainAutoPhase[] }> {
	if (choice.method === 'automatic') {
		return { ownership: fakeOwnershipRecords(hostname) };
	}
	const records = await fakeRegisterDomain(hostname, choice);
	return { ownership: records.ownership };
}

export async function verifySenderOwnership(): Promise<void> {
	await fakeVerifyOwnership();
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
	}
): Promise<void> {
	await runFakeAutomaticSetup(plugin, 'email', hostname, handlers);
}

export function addStudioSender(sender: CampaignSenderOption): CampaignSenderOption {
	senders = [sender, ...senders];
	return sender;
}

export function listStudioSenders(): CampaignSenderOption[] {
	return [...senders];
}

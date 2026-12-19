import { requestUrl } from 'obsidian';
import type {
	CreateProductDraft,
	CreateProductOptions,
	PaymentConnectionSummary,
	PaymentCredentialDraft,
	PaymentProviderId,
	ProductPublishPhase,
	ProductResourceChoice
} from '@mdfriday/ui/store-shared';
import { productPublishPhases } from '@mdfriday/ui/store-shared';
import type FridayPlugin from '../../../main';
import { studioT } from '../i18n';
import { loadStudioResources, resourceIdBySlug } from './resources';
import { listStudioRemoteProjects, resolveStudioProjectId, studioApi, studioError } from './studio-api';

const COVER_IMAGES = [
	{
		path: 'Assets/covers/masterclass.png',
		src:
			'data:image/svg+xml,' +
			encodeURIComponent(
				`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="250"><rect fill="#0f766e" width="400" height="250"/><text x="24" y="130" fill="#ecfdf5" font-family="Georgia,serif" font-size="28">Masterclass</text></svg>`
			)
	}
];

export function coverPreviewSrc(path: string): string {
	return COVER_IMAGES.find((i) => i.path === path)?.src || '';
}

function creemBase(mode: string): string {
	return mode === 'live' ? 'https://api.creem.io' : 'https://test-api.creem.io';
}

async function currentProjectName(plugin: FridayPlugin): Promise<string | null> {
	if (plugin.currentProjectName) return plugin.currentProjectName;
	const projects = await listStudioRemoteProjects(plugin);
	return projects[0]?.name ?? null;
}

async function loadPaymentSummary(plugin: FridayPlugin): Promise<PaymentConnectionSummary | null> {
	const res = await studioApi(plugin, 'GET', '/v1/payment-connections');
	const connections = Array.isArray(res.json?.connections) ? res.json!.connections : [];
	const first = connections[0] as Record<string, unknown> | undefined;
	if (!first) return null;
	const mode = String(first.mode ?? 'test');
	return {
		id: String(first.id ?? ''),
		providerId: 'creem',
		providerLabel: 'Creem',
		modeLabel: mode === 'live' ? studioT(plugin, 'store_mode_live') : studioT(plugin, 'store_mode_test')
	};
}

export async function loadCreateProductOptions(plugin?: FridayPlugin): Promise<CreateProductOptions> {
	if (!plugin) {
		return { resources: [], paymentConnection: null, coverImages: COVER_IMAGES.map((i) => ({ ...i })) };
	}
	const projectName = await currentProjectName(plugin);
	const resources = projectName ? await loadStudioResources(plugin, projectName) : [];
	return {
		resources: resources.map(
			(r): ProductResourceChoice => ({
				id: r.slug,
				slug: r.slug,
				name: r.name,
				pageCount: r.pageCount,
				inProject: true
			})
		),
		paymentConnection: await loadPaymentSummary(plugin),
		coverImages: COVER_IMAGES.map((i) => ({ ...i }))
	};
}

export async function verifyPaymentCredential(
	plugin: FridayPlugin,
	input: {
		provider: PaymentProviderId;
		credential: PaymentCredentialDraft;
	}
): Promise<PaymentConnectionSummary> {
	const apiKey = (input.credential.values.apiKey ?? '').trim();
	if (!apiKey) throw new Error(studioT(plugin, 'store_need_api_key'));
	if (apiKey.length < 8) throw new Error(studioT(plugin, 'store_api_key_short'));
	const mode = input.credential.values.mode === 'live' ? 'live' : 'test';
	const webhookSecret = (input.credential.values.webhookSecret ?? '').trim();
	const probe = await requestUrl({
		url: `${creemBase(mode)}/v1/products/search?page_size=1`,
		method: 'GET',
		headers: { 'x-api-key': apiKey, Accept: 'application/json' },
		throw: false
	});
	if (probe.status < 200 || probe.status >= 300) {
		throw new Error(studioT(plugin, 'store_verify_failed'));
	}
	plugin.settings.paymentApiKey = apiKey;
	plugin.settings.paymentMode = mode;
	plugin.settings.paymentWebhookSecret = webhookSecret || null;
	await plugin.saveSettings();
	const saved = await studioApi(plugin, 'POST', '/v1/payment-connections', {
		provider: input.provider === 'creem' ? 'creem' : 'fake',
		mode,
		webhookSecret: webhookSecret || undefined
	});
	if (saved.status !== 200 && saved.status !== 201) {
		throw new Error(studioError(saved.json, studioT(plugin, 'store_verify_failed')));
	}
	plugin.settings.paymentConnectionId = String(saved.json?.id ?? '');
	await plugin.saveSettings();
	return {
		id: plugin.settings.paymentConnectionId,
		providerId: 'creem',
		providerLabel: 'Creem',
		modeLabel: mode === 'live' ? studioT(plugin, 'store_mode_live') : studioT(plugin, 'store_mode_test')
	};
}

export type CreateProductResult =
	| { ok: true; productId: string }
	| { ok: false; message: string };

export async function saveProductDraft(
	plugin: FridayPlugin,
	draft: CreateProductDraft
): Promise<CreateProductResult> {
	if (!draft.name.trim()) return { ok: false, message: studioT(plugin, 'store_need_name') };
	return { ok: true, productId: `draft-${Date.now()}` };
}

function validateDraft(plugin: FridayPlugin, draft: CreateProductDraft): string | null {
	if (!draft.name.trim()) return studioT(plugin, 'store_need_name');
	if (!draft.grantAll && draft.resourceIds.length === 0) {
		return studioT(plugin, 'store_need_resources');
	}
	if (draft.billing !== 'free') {
		const major = Number(draft.amount);
		if (!Number.isFinite(major) || major < 1) return studioT(plugin, 'store_need_price');
		if (!plugin.settings.paymentApiKey || !plugin.settings.paymentConnectionId) {
			return studioT(plugin, 'store_need_provider');
		}
	}
	return null;
}

export type PublishProgress = {
	phases: ProductPublishPhase[];
	percentage: number;
	message: string;
};

export function localizePublishPhases(
	plugin: FridayPlugin,
	needsSync: boolean
): ProductPublishPhase[] {
	return productPublishPhases(needsSync).map((phase) => ({
		...phase,
		label:
			phase.id === 'validate'
				? studioT(plugin, 'store_phase_validate')
				: phase.id === 'create'
					? studioT(plugin, 'store_phase_create')
					: phase.id === 'queue'
						? studioT(plugin, 'store_phase_queue')
						: phase.id === 'sync'
							? studioT(plugin, 'store_phase_sync')
							: studioT(plugin, 'store_phase_ready')
	}));
}

async function resolveResourceIds(
	plugin: FridayPlugin,
	projectName: string,
	draft: CreateProductDraft
): Promise<string[]> {
	const resources = await loadStudioResources(plugin, projectName);
	const slugs = draft.grantAll ? resources.map((r) => r.slug) : draft.resourceIds;
	const ids: string[] = [];
	for (const slug of slugs) {
		const id = await resourceIdBySlug(plugin, projectName, slug);
		if (id) ids.push(id);
	}
	return ids;
}

export async function runPublishProduct(
	plugin: FridayPlugin,
	draft: CreateProductDraft,
	handlers: { onProgress: (state: PublishProgress) => void },
	projectName?: string
): Promise<CreateProductResult> {
	const needsSync = draft.billing !== 'free';
	const phases = localizePublishPhases(plugin, needsSync);
	const push = (message: string, percentage: number) => {
		handlers.onProgress({
			phases: phases.map((p) => ({ ...p })),
			percentage,
			message
		});
	};
	const failAt = (id: ProductPublishPhase['id'], message: string): CreateProductResult => {
		const idx = phases.findIndex((p) => p.id === id);
		if (idx >= 0) phases[idx] = { ...phases[idx], status: 'failed' };
		push(message, Math.max(8, Math.round((idx / phases.length) * 100)));
		return { ok: false, message };
	};
	const runPhase = async (
		id: ProductPublishPhase['id'],
		message: string,
		pct: number,
		work: () => Promise<void>
	) => {
		const idx = phases.findIndex((p) => p.id === id);
		if (idx < 0 || phases[idx].status === 'skipped') return;
		phases[idx] = { ...phases[idx], status: 'running' };
		push(message, pct);
		await work();
		phases[idx] = { ...phases[idx], status: 'complete' };
	};

	const invalid = validateDraft(plugin, draft);
	if (invalid) return failAt('validate', invalid);
	const name = projectName || (await currentProjectName(plugin));
	if (!name) return failAt('validate', studioT(plugin, 'project_unavailable'));
	const projectId = await resolveStudioProjectId(plugin, name);
	if (!projectId) return failAt('validate', studioT(plugin, 'project_unavailable'));

	await runPhase('validate', studioT(plugin, 'store_progress_validate'), 12, async () => undefined);

	let productId = '';
	try {
		await runPhase('create', studioT(plugin, 'store_progress_create'), 38, async () => {
			const resourceIds = await resolveResourceIds(plugin, name, draft);
			if (resourceIds.length === 0) throw new Error(studioT(plugin, 'store_need_resources'));
			const amountMinor = draft.billing === 'free' ? 0 : Math.round(Number(draft.amount) * 100);
			const created = await studioApi(plugin, 'POST', `/v1/projects/${encodeURIComponent(projectId)}/products`, {
				name: draft.name.trim(),
				summary: draft.description.trim(),
				resourceIds,
				amountMinor,
				currency: draft.currency
			});
			if (created.status !== 201) throw new Error(studioError(created.json, studioT(plugin, 'store_create_failed_options')));
			productId = String(created.json?.id ?? '');
		});
	} catch (error) {
		return failAt('create', error instanceof Error ? error.message : studioT(plugin, 'store_create_failed_options'));
	}

	if (needsSync) {
		await runPhase('queue', studioT(plugin, 'store_progress_queue'), 58, async () => undefined);
		try {
			await runPhase('sync', studioT(plugin, 'store_progress_sync'), 82, async () => {
				const mode = plugin.settings.paymentMode === 'live' ? 'live' : 'test';
				const apiKey = plugin.settings.paymentApiKey || '';
				const created = await requestUrl({
					url: `${creemBase(mode)}/v1/products`,
					method: 'POST',
					headers: {
						'x-api-key': apiKey,
						Accept: 'application/json',
						'Content-Type': 'application/json'
					},
					body: JSON.stringify({
						name: draft.name.trim(),
						description: draft.description.trim() || draft.name.trim(),
						price: Math.round(Number(draft.amount) * 100),
						currency: draft.currency,
						billing_type: draft.billing === 'recurring' ? 'recurring' : 'onetime',
						...(draft.billing === 'recurring'
							? { billing_period: draft.interval === 'year' ? 'every-year' : 'every-month' }
							: {}),
						tax_category: 'digital-goods-service',
						tax_mode: 'inclusive'
					}),
					throw: false
				});
				if (created.status < 200 || created.status >= 300) {
					throw new Error(studioT(plugin, 'store_verify_failed'));
				}
				const body = (created.json ?? {}) as Record<string, unknown>;
				const externalProductId = String(body.id ?? '');
				const checkoutUrl =
					typeof body.product_url === 'string'
						? body.product_url
						: typeof (body.product as { product_url?: unknown } | undefined)?.product_url === 'string'
							? String((body.product as { product_url: string }).product_url)
							: '';
				const synced = await studioApi(
					plugin,
					'POST',
					`/v1/projects/${encodeURIComponent(projectId)}/products/${encodeURIComponent(productId)}/sync`,
					{
						connectionId: plugin.settings.paymentConnectionId,
						externalProductId,
						checkoutUrl: checkoutUrl || undefined
					}
				);
				if (synced.status !== 200) throw new Error(studioError(synced.json, studioT(plugin, 'store_verify_failed')));
			});
		} catch (error) {
			return failAt('sync', error instanceof Error ? error.message : studioT(plugin, 'store_verify_failed'));
		}
	} else if (productId) {
		await studioApi(
			plugin,
			'PATCH',
			`/v1/projects/${encodeURIComponent(projectId)}/products/${encodeURIComponent(productId)}`,
			{ status: 'active' }
		);
	}

	await runPhase('ready', studioT(plugin, 'store_progress_ready'), 100, async () => undefined);
	push(studioT(plugin, 'store_progress_published'), 100);
	return { ok: true, productId };
}

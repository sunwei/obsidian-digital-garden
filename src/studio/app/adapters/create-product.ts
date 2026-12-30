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
import { loadStudioProjectResourceChoices, loadStudioResources } from './resources';
import { authToken, manageOperations, workspacePath } from './manage-data';
import { listStudioRemoteProjects } from './studio-api';
import { listVaultImageChoices } from '../../../branding/pick-vault-image';
import { isCommerceEnabled } from '../../../commerce/commerce-core';
import { resolveStudioBrandSrc } from './branding';

/** Preview URL for a product cover. Local covers are vault paths, resolved like logo and favicon. */
export function coverPreviewSrc(path: string, plugin?: FridayPlugin): string {
	const value = path.trim();
	if (!value) return '';
	if (/^https?:\/\//i.test(value) || value.startsWith('data:') || value.startsWith('app:') || value.startsWith('blob:')) {
		return value;
	}
	if (!plugin) return '';
	return resolveStudioBrandSrc(plugin, value.replace(/^\/+/, '')) ?? '';
}

export function listProductCoverImages(plugin: FridayPlugin): Array<{ path: string; src: string }> {
	return listVaultImageChoices(plugin.app);
}

async function currentProjectName(plugin: FridayPlugin): Promise<string | null> {
	if (plugin.currentProjectName) return plugin.currentProjectName;
	const projects = await listStudioRemoteProjects(plugin);
	return projects[0]?.name ?? null;
}

export function savedPaymentCredential(plugin: FridayPlugin, label = ''): PaymentCredentialDraft | null {
	const apiKey = plugin.settings.paymentApiKey?.trim() ?? '';
	if (!apiKey) return null;
	return {
		label,
		values: {
			mode: plugin.settings.paymentMode === 'live' ? 'live' : 'test',
			apiKey,
			webhookSecret: plugin.settings.paymentWebhookSecret ?? ''
		}
	};
}

function paymentSummary(plugin: FridayPlugin, id: string, mode: string, webhookUrl: string): PaymentConnectionSummary {
	const s = plugin.settings;
	return {
		id,
		providerId: 'creem',
		providerLabel: 'Creem',
		modeLabel: mode === 'live' ? studioT(plugin, 'store_mode_live') : studioT(plugin, 'store_mode_test'),
		webhookUrl,
		ready: Boolean(s.paymentApiKey && s.paymentWebhookSecret && s.paymentConnectionId === id && s.paymentMode === mode)
	};
}

async function loadPayment(plugin: FridayPlugin) {
	const ops = manageOperations(plugin);
	const connections = ops
		? ((await ops.listPaymentConnections(workspacePath(plugin), await authToken(plugin))) ?? [])
		: [];
	const row = connections.find((item) => item.id === plugin.settings.paymentConnectionId) ?? connections[0];
	return {
		paymentConnection: row
			? paymentSummary(plugin, String(row.id ?? ''), String(row.mode ?? 'test'), String(row.webhookUrl ?? ''))
			: null,
		savedPaymentCredential: savedPaymentCredential(plugin, String(row?.merchantName ?? ''))
	};
}

export async function loadCreateProductOptions(plugin?: FridayPlugin): Promise<CreateProductOptions> {
	if (!plugin) {
		return { resources: [], paymentConnection: null, savedPaymentCredential: null, coverImages: [] };
	}
	const projectName = await currentProjectName(plugin);
	const resources = projectName ? await loadStudioProjectResourceChoices(plugin, projectName) : [];
	return {
		resources: resources.map(
			(r): ProductResourceChoice => ({
				id: r.slug,
				slug: r.slug,
				name: r.name,
				pageCount: r.pageCount,
				inProject: true,
				projectTitle: r.projectTitle
			})
		),
		...(await loadPayment(plugin)),
		coverImages: listProductCoverImages(plugin)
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
	const mode = input.credential.values.mode === 'live' ? 'live' : 'test';
	const webhookSecret = (input.credential.values.webhookSecret ?? '').trim();
	const ops = manageOperations(plugin);
	if (!ops) throw new Error(studioT(plugin, 'store_verify_failed'));
	const verified = await ops.verifyPaymentConnection(workspacePath(plugin), await authToken(plugin), {
		provider: input.provider,
		apiKey,
		mode,
		webhookSecret,
		label: input.credential.label
	});
	if (!verified.ok || !verified.data) {
		if (verified.code === 'need_webhook_secret') {
			throw new Error(studioT(plugin, 'store_need_webhook_secret', { url: verified.data?.webhookUrl ?? '' }));
		}
		if (verified.code === 'need_api_key') throw new Error(studioT(plugin, 'store_need_api_key'));
		if (verified.code === 'api_key_short') throw new Error(studioT(plugin, 'store_api_key_short'));
		throw new Error(verified.message || studioT(plugin, 'store_verify_failed'));
	}
	plugin.settings.paymentApiKey = apiKey;
	plugin.settings.paymentMode = mode;
	plugin.settings.paymentWebhookSecret = verified.data.webhookSecret || null;
	plugin.settings.paymentConnectionId = verified.data.id;
	await plugin.saveSettings();
	return paymentSummary(plugin, verified.data.id, mode, verified.data.webhookUrl);
}

export type CreateProductResult =
	| { ok: true; productId: string }
	| { ok: false; message: string };

/** Creating a product turns on the project's store. */
async function enableProjectCommerce(plugin: FridayPlugin, projectName: string): Promise<void> {
	const mgr = plugin.projectServiceManager;
	if (!mgr) return;
	try {
		const config = await mgr.getConfig(projectName);
		if (isCommerceEnabled(config)) return;
		await mgr.saveConfig(projectName, 'commerce', { enable: true });
	} catch (error) {
		console.warn('[commerce] enable after product create failed', error);
	}
}

export async function saveProductDraft(
	plugin: FridayPlugin,
	draft: CreateProductDraft,
	projectName?: string
): Promise<CreateProductResult> {
	if (!draft.name.trim()) return { ok: false, message: studioT(plugin, 'store_need_name') };
	if (!draft.grantAll && draft.resourceIds.length === 0) {
		return { ok: false, message: studioT(plugin, 'store_need_resources') };
	}
	const name = projectName || (await currentProjectName(plugin));
	const ops = manageOperations(plugin);
	if (!name || !ops) return { ok: false, message: studioT(plugin, 'project_unavailable') };
	const created = await ops.saveProductDraft(workspacePath(plugin), name, await authToken(plugin), {
		name: draft.name,
		description: draft.description,
		resourceIds: draft.resourceIds,
		grantAll: draft.grantAll,
		amountMinor: draft.billing === 'free' ? 0 : Math.round(Number(draft.amount) * 100) || 0,
		currency: draft.currency,
		billing: draft.billing,
		interval: draft.interval
	});
	if (!created.ok || !created.data?.id) {
		return {
			ok: false,
			message:
				created.code === 'need_resources'
					? studioT(plugin, 'store_need_resources')
					: created.message || studioT(plugin, 'store_create_failed_options')
		};
	}
	await enableProjectCommerce(plugin, name);
	return { ok: true, productId: created.data.id };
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
	const opsForProject = manageOperations(plugin);
	const projectId = opsForProject
		? await opsForProject.resolveProjectId(workspacePath(plugin), name, await authToken(plugin))
		: null;
	if (!projectId) return failAt('validate', studioT(plugin, 'project_unavailable'));

	await runPhase('validate', studioT(plugin, 'store_progress_validate'), 12, async () => undefined);

	let productId = '';
	try {
		await runPhase('create', studioT(plugin, 'store_progress_create'), 38, async () => {
			const amountMinor = draft.billing === 'free' ? 0 : Math.round(Number(draft.amount) * 100);
			const ops = manageOperations(plugin);
			if (!ops) throw new Error(studioT(plugin, 'project_unavailable'));
			const existingDraft = ops.takeProductDraft(workspacePath(plugin), name);
			if (existingDraft) {
				const updated = await ops.saveProduct(workspacePath(plugin), name, await authToken(plugin), {
					id: existingDraft,
					name: draft.name,
					description: draft.description,
					resourceIds: draft.grantAll
						? (await loadStudioResources(plugin, name)).map((resource) => resource.slug)
						: draft.resourceIds,
					amount: String(amountMinor / 100),
					currency: draft.currency,
					billing: draft.billing,
					interval: draft.interval,
					imageUrl: draft.imagePath
				});
				if (!updated.ok) throw new Error(updated.message || studioT(plugin, 'store_create_failed_options'));
				productId = existingDraft;
				return;
			}
			const created = await ops.createProduct(workspacePath(plugin), name, await authToken(plugin), {
				name: draft.name,
				description: draft.description,
				resourceIds: draft.resourceIds,
				grantAll: draft.grantAll,
				amountMinor,
				currency: draft.currency,
				billing: draft.billing,
				interval: draft.interval,
				imageUrl: draft.imagePath
			});
			if (!created.ok) {
				throw new Error(
					created.code === 'need_resources'
						? studioT(plugin, 'store_need_resources')
						: created.message || studioT(plugin, 'store_create_failed_options')
				);
			}
			productId = created.data?.id ?? '';
		});
	} catch (error) {
		return failAt('create', error instanceof Error ? error.message : studioT(plugin, 'store_create_failed_options'));
	}
	await enableProjectCommerce(plugin, name);

	if (needsSync) {
		await runPhase('queue', studioT(plugin, 'store_progress_queue'), 58, async () => undefined);
		try {
			await runPhase('sync', studioT(plugin, 'store_progress_sync'), 82, async () => {
				const ops = manageOperations(plugin);
				if (!ops) throw new Error(studioT(plugin, 'store_verify_failed'));
				const synced = await ops.syncProductWithPaymentProvider(
					workspacePath(plugin),
					name,
					await authToken(plugin),
					{
						projectId,
						productId,
						name: draft.name,
						description: draft.description,
						amount: draft.amount,
						currency: draft.currency,
						billing: draft.billing,
						interval: draft.interval,
						apiKey: plugin.settings.paymentApiKey || '',
						mode: plugin.settings.paymentMode === 'live' ? 'live' : 'test',
						connectionId: plugin.settings.paymentConnectionId || ''
					}
				);
				if (!synced.ok) throw new Error(synced.message || studioT(plugin, 'store_verify_failed'));
			});
		} catch (error) {
			return failAt('sync', error instanceof Error ? error.message : studioT(plugin, 'store_verify_failed'));
		}
	} else if (productId) {
		const activated = await manageOperations(plugin)?.activateProduct(
			workspacePath(plugin),
			name,
			await authToken(plugin),
			projectId,
			productId
		);
		if (!activated?.ok) return failAt('ready', activated?.message || studioT(plugin, 'store_save_failed'));
	}

	await runPhase('ready', studioT(plugin, 'store_progress_ready'), 100, async () => undefined);
	push(studioT(plugin, 'store_progress_published'), 100);
	return { ok: true, productId };
}

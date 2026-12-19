/**
 * Fake Create Product adapter for Studio UI development.
 * Mirrors CreateOfferModal + listScopes + createOffer + syncOffer.
 */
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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Mirrors ScopeListItem from access-service.listScopes */
const RESOURCES: ProductResourceChoice[] = [
	{
		id: 'member-guide',
		slug: 'member-guide',
		name: 'Member guide',
		pageCount: 3,
		inProject: true
	},
	{
		id: 'library',
		slug: 'library',
		name: 'Library',
		pageCount: 12,
		inProject: true
	},
	{
		id: 'welcome',
		slug: 'welcome',
		name: 'Welcome',
		pageCount: 1,
		inProject: true
	},
	{
		id: 'templates',
		slug: 'templates',
		name: 'Publish templates',
		pageCount: 0,
		inProject: false
	},
	{
		id: 'essay-pack',
		slug: 'essay-pack',
		name: 'Essay pack',
		pageCount: 4,
		inProject: true
	},
	{
		id: 'vip',
		slug: 'vip',
		name: 'VIP archive',
		pageCount: 0,
		inProject: false
	}
];

const COVER_IMAGES = [
	{
		path: 'Assets/covers/masterclass.png',
		src:
			'data:image/svg+xml,' +
			encodeURIComponent(
				`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="250"><rect fill="#0f766e" width="400" height="250"/><text x="24" y="130" fill="#ecfdf5" font-family="Georgia,serif" font-size="28">Masterclass</text></svg>`
			)
	},
	{
		path: 'Assets/covers/productivity.png',
		src:
			'data:image/svg+xml,' +
			encodeURIComponent(
				`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="250"><rect fill="#1e3a5f" width="400" height="250"/><text x="24" y="130" fill="#e2e8f0" font-family="Georgia,serif" font-size="28">Productivity</text></svg>`
			)
	},
	{
		path: 'Assets/covers/guidebook.png',
		src:
			'data:image/svg+xml,' +
			encodeURIComponent(
				`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="250"><rect fill="#111827" width="400" height="250"/><text x="24" y="130" fill="#f8fafc" font-family="Georgia,serif" font-size="28">Guidebook</text></svg>`
			)
	},
	{
		path: 'Assets/covers/vip.png',
		src:
			'data:image/svg+xml,' +
			encodeURIComponent(
				`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="250"><rect fill="#92400e" width="400" height="250"/><text x="24" y="130" fill="#fffbeb" font-family="Georgia,serif" font-size="28">VIP</text></svg>`
			)
	}
];

let paymentConnection: PaymentConnectionSummary | null = null;

export function coverPreviewSrc(path: string): string {
	return COVER_IMAGES.find((i) => i.path === path)?.src || '';
}

export async function loadCreateProductOptions(): Promise<CreateProductOptions> {
	await sleep(120);
	return {
		resources: RESOURCES.map((r) => ({ ...r })),
		paymentConnection: paymentConnection ? { ...paymentConnection } : null,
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
	await sleep(650);
	const apiKey = (input.credential.values.apiKey ?? '').trim();
	if (!apiKey) throw new Error(studioT(plugin, 'store_need_api_key'));
	if (apiKey.length < 8) throw new Error(studioT(plugin, 'store_api_key_short'));
	const mode = input.credential.values.mode === 'live' ? 'live' : 'test';
	paymentConnection = {
		id: `pay-${Date.now()}`,
		providerId: input.provider,
		providerLabel: input.provider === 'creem' ? 'Creem' : input.provider,
		modeLabel: mode === 'live' ? studioT(plugin, 'store_mode_live') : studioT(plugin, 'store_mode_test')
	};
	return { ...paymentConnection };
}

export type CreateProductResult =
	| { ok: true; productId: string }
	| { ok: false; message: string };

export async function saveProductDraft(
	plugin: FridayPlugin,
	draft: CreateProductDraft
): Promise<CreateProductResult> {
	await sleep(350);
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
		if (!paymentConnection) return studioT(plugin, 'store_need_provider');
	}
	return null;
}

export type PublishProgress = {
	phases: ProductPublishPhase[];
	percentage: number;
	message: string;
};

/**
 * Local createOffer + queueListings + syncOffer — same stages as real commerce.
 */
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
	handlers: { onProgress: (state: PublishProgress) => void }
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

	await runPhase('validate', studioT(plugin, 'store_progress_validate'), 12, async () => {
		await sleep(320);
	});

	let productId = '';
	await runPhase('create', studioT(plugin, 'store_progress_create'), 38, async () => {
		await sleep(520);
		productId = `prod-${Date.now()}`;
	});

	if (needsSync) {
		await runPhase('queue', studioT(plugin, 'store_progress_queue'), 58, async () => {
			await sleep(420);
		});
		await runPhase('sync', studioT(plugin, 'store_progress_sync'), 82, async () => {
			await sleep(780);
		});
	}

	await runPhase('ready', studioT(plugin, 'store_progress_ready'), 100, async () => {
		await sleep(220);
	});

	push(studioT(plugin, 'store_progress_published'), 100);
	return { ok: true, productId: productId || `prod-${Date.now()}` };
}

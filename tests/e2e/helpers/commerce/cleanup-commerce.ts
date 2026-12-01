/**
 * Shared commerce cleanup: disconnect payment accounts → delete project → delete user.
 * Clears FK blockers (commerce_connections) that previously left e2e users/keys behind.
 */
import type { StagingCreator } from '../../staging-creator.ts';
import { cleanupStagingCreator } from '../../staging-creator.ts';
import type { CommerceApi } from './api.ts';
import { cleanupCreemWebhooks } from './creem.ts';

export async function disconnectAllPaymentConnections(
	api: CommerceApi,
	token: string,
): Promise<string[]> {
	const ids: string[] = [];
	try {
		const listed = await api<{ connections: { id?: string; status?: string }[] }>(
			'GET',
			'/v1/commerce/connections',
			{ token },
		);
		for (const c of listed.body.connections || []) {
			if (!c.id || c.status === 'disconnected') continue;
			ids.push(c.id);
			try {
				await api('DELETE', `/v1/commerce/connections/${encodeURIComponent(c.id)}`, {
					token,
					ok: [200, 204],
				});
			} catch (err) {
				console.warn(
					'disconnect connection failed',
					c.id,
					err instanceof Error ? err.message.slice(0, 120) : err,
				);
			}
		}
	} catch (err) {
		console.warn(
			'list connections for cleanup failed',
			err instanceof Error ? err.message.slice(0, 120) : err,
		);
	}
	return ids;
}

/**
 * Full commerce author cleanup for staging e2e.
 * Order: disconnect connections → Creem webhooks → delete project → delete user row.
 */
export async function cleanupCommerceAuthor(opts: {
	api: CommerceApi;
	creator: StagingCreator;
	projectId?: string | null;
	creemApiKey?: string | null;
	/** Preferred connection id for webhook cleanup (falls back to disconnected ids). */
	connectionId?: string | null;
	clientHeader?: string;
	keepData?: boolean;
}): Promise<void> {
	if (opts.keepData) return;

	const disconnectedIds = await disconnectAllPaymentConnections(opts.api, opts.creator.token);

	try {
		if (opts.creemApiKey) {
			const hookId = opts.connectionId || disconnectedIds[0] || null;
			await cleanupCreemWebhooks(opts.creemApiKey, hookId);
		}
	} catch (err) {
		console.warn('creem webhook cleanup', err instanceof Error ? err.message : err);
	}

	await cleanupStagingCreator(opts.creator, {
		projectId: opts.projectId || undefined,
		clientHeader: opts.clientHeader,
		keepData: false,
	});
}

import { App, Notice } from 'obsidian';
import { confirmModal } from '../settings/domains/confirm-modal';
import type FridayPlugin from '../main';

/** Show a one-time secret and offer to copy it (create / reissue). */
export async function showAccessSecretOnce(
	plugin: FridayPlugin,
	opts: {
		title: string;
		secret: string;
		secretGrouped?: string;
		shareLink?: string;
		bodyExtra?: string;
	},
): Promise<void> {
	const app: App = plugin.app;
	const display = opts.secretGrouped || opts.secret;
	const message = [
		display,
		opts.shareLink || '',
		opts.bodyExtra || '',
	].filter((s) => !!s && String(s).trim());

	const copyLabel =
		plugin.i18n?.t?.('ui.access_secret_copy') ?? 'Copy secret';
	const ok = await confirmModal(app, {
		title: opts.title,
		message,
		confirmText: copyLabel,
		cancelText: plugin.i18n?.t?.('ui.cancel') ?? 'Cancel',
	});
	if (!ok) return;
	try {
		await navigator.clipboard.writeText(opts.secret);
		new Notice(plugin.i18n?.t?.('ui.access_secret_copied') ?? 'Secret copied', 2500);
	} catch {
		new Notice(plugin.i18n?.t?.('ui.access_secret_copy_failed') ?? 'Could not copy secret', 4000);
	}
}

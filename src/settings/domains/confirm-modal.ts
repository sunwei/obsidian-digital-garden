import { mount, unmount } from 'svelte';
import type { App } from 'obsidian';
import ConfirmDialogHost from '../../studio/app/ConfirmDialogHost.svelte';

export interface ConfirmOptions {
	title: string;
	/** Paragraphs shown under the title. */
	message: string | string[];
	confirmText: string;
	cancelText: string;
	/** Styles the confirm button as destructive. */
	warning?: boolean;
	/** User must type this text before the confirm button enables (e.g. project title). */
	requireText?: string;
	requireTextLabel?: string;
}

/** Confirmation dialog built from the shared UI dialog. Resolves false on cancel or dismiss. */
export function confirmModal(_app: App, options: ConfirmOptions): Promise<boolean> {
	return new Promise((resolve) => {
		const target = document.body.createDiv();
		let settled = false;
		let component: ReturnType<typeof mount> | null = null;

		const finish = (ok: boolean) => {
			if (settled) return;
			settled = true;
			resolve(ok);
			if (component) {
				const mounted = component;
				component = null;
				void unmount(mounted);
			}
			target.remove();
		};

		component = mount(ConfirmDialogHost, {
			target,
			props: {
				title: options.title,
				message: options.message,
				confirmText: options.confirmText,
				cancelText: options.cancelText,
				warning: options.warning ?? false,
				requireText: options.requireText ?? '',
				requireTextLabel: options.requireTextLabel,
				onResult: finish
			}
		});
	});
}

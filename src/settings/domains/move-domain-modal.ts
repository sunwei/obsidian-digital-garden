import type { ObsidianMoveImpact } from '@mdfriday/core';
import { mount, unmount } from 'svelte';
import type FridayPlugin from '../../main';
import ConfirmDialogHost from '../../studio/app/ConfirmDialogHost.svelte';
import { siteUrlOrHost, uiT, type UiT } from './domain-view';

/** Impact lines for a move (arch 05 §4.1 cases A / B / C). Shared by the move confirm dialog. */
export function moveImpactLines(
	t: UiT,
	host: string,
	impact: ObsidianMoveImpact,
): { lines: string[]; warning: boolean } {
	const title = impact.fromProject.title;
	const lines: string[] = [];
	if (impact.case === 'A') {
		lines.push(t('domains_move_offline', { title }));
	} else if (impact.case === 'B' && impact.nextPrimary) {
		lines.push(t('domains_move_primary_switch', { title, next: impact.nextPrimary.hostname }));
	} else {
		lines.push(
			t('domains_move_secondary', {
				title,
				host,
				url: siteUrlOrHost(impact.fromProject.url, host),
			}),
		);
	}
	lines.push(t('domains_move_visitors', { host }));
	if (impact.sellsOrProtects) lines.push(t('domains_move_commerce', { title }));
	if (impact.fromProject.otherVault) lines.push(t('domains_move_other_vault', { title }));
	return { lines, warning: impact.case === 'A' };
}

/** "Use {host} for this site?" — resolves true when the user agrees to move the domain on publish. */
export function confirmMoveDomain(
	plugin: FridayPlugin,
	host: string,
	impact: ObsidianMoveImpact,
): Promise<boolean> {
	const t = uiT(plugin);
	const { lines, warning } = moveImpactLines(t, host, impact);
	const message = [
		t('domains_move_current', {
			host,
			title: impact.fromProject.title,
			url: siteUrlOrHost(impact.fromProject.url, host),
		}),
		t('domains_move_nothing_yet'),
		t('domains_move_after'),
	];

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
				title: t('domains_move_title', { host }),
				message,
				items: lines,
				confirmText: t('domains_move_confirm_btn'),
				cancelText: t('domains_cancel'),
				warning,
				onResult: finish
			}
		});
	});
}

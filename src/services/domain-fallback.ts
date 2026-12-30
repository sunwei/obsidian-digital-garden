/** Moves a site off a custom domain its plan no longer includes. The domain stays on the account. */
import type FridayPlugin from '../main';
import { confirmModal } from '../settings/domains/confirm-modal';
import { canUseCustomDomains, notifyDomainsChanged } from '../settings/domains/domain-view';
import { studioT } from '../studio/app/i18n';
import { resolveDomainEntitlement, selectedDomainIds } from './publish-base-url';

const SHARE_SELECTION = { domainIds: [], primaryDomainId: null, allowMoveFrom: [] };

function manageOps(plugin: FridayPlugin) {
	const service = plugin.foundryPublishService;
	if (!service || !plugin.absWorkspacePath || typeof service.workspaceManageOperations !== 'function') return null;
	return service.workspaceManageOperations();
}

/** Save the share selection remotely and locally. False when only the local copy could be saved. */
export async function saveShareSelection(
	plugin: FridayPlugin,
	projectName: string,
	token: string,
): Promise<boolean> {
	try {
		const saved = await manageOps(plugin)?.saveDomainSelection(plugin.absWorkspacePath, projectName, token, {
			...SHARE_SELECTION,
		});
		if (saved?.ok) {
			notifyDomainsChanged(plugin);
			return true;
		}
	} catch (error) {
		console.warn('[domain-fallback] Could not save the share selection remotely', error);
	}
	return false;
}

export async function resolvePublishDomainEntitlement(
	plugin: FridayPlugin,
	projectName: string,
	opts: { token: string; shareUrl: string; ask: boolean },
): Promise<'unchanged' | 'share' | 'cancelled'> {
	const mgr = plugin.projectServiceManager;
	if (!mgr) return 'unchanged';
	const config = await mgr.getConfig(projectName);
	const t = (key: string, params?: Record<string, string>) => studioT(plugin, key, params);
	return resolveDomainEntitlement({
		selectedIds: selectedDomainIds(config.domainSelection),
		refreshAccount: () => mgr.refreshCloudflareAccount(),
		canUseCustomDomains: () => canUseCustomDomains(plugin),
		lookupHostnames: async (ids) => {
			const listed = await plugin.foundryCustomDomainService?.list();
			if (!listed?.success || !listed.data) return null;
			return listed.data.filter((domain) => ids.includes(domain.id)).map((domain) => domain.hostname);
		},
		...(opts.ask
			? {
					confirm: (hostnames: string[]) =>
						confirmModal(plugin.app, {
							title: t('domain_fallback_title'),
							message: [
								hostnames.length > 0
									? t('domain_fallback_message', { host: hostnames.join(', ') })
									: t('domain_fallback_message_generic'),
								...(opts.shareUrl ? [t('domain_fallback_address', { url: opts.shareUrl })] : []),
								t('domain_fallback_kept'),
							],
							confirmText: t('domain_fallback_confirm'),
							cancelText: t('cancel'),
						}),
				}
			: {}),
		selectShare: async () => {
			if (await saveShareSelection(plugin, projectName, opts.token)) return;
			await mgr.saveConfig(projectName, 'domainSelection', { ...SHARE_SELECTION });
		},
	});
}

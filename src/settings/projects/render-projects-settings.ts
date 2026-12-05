import { Setting, type SettingDefinitionItem } from 'obsidian';
import type FridayPlugin from '../../main';
import { canUseCustomDomains, uiT } from '../domains/domain-view';
import { isGardenSettingsProject } from './project-list-filter';
import { ProjectsListModal } from './projects-list-modal';

export { isGardenSettingsProject } from './project-list-filter';

/** Settings ▸ Projects — overview + Manage modal (arch 05 §2.3). */
export function getProjectsSettingDefinitions(plugin: FridayPlugin): SettingDefinitionItem[] {
	const t = uiT(plugin);
	return [
		{
			type: 'group',
			heading: t('projects_heading'),
			cls: 'mdfriday-projects-group',
			items: [
				{
					name: t('projects_heading'),
					desc: t('projects_empty'),
					aliases: ['projects', 'sites', 'published', 'unpublish'],
					render: (setting) => renderProjectsOverview(plugin, setting),
				},
			],
		},
	];
}

function renderProjectsOverview(plugin: FridayPlugin, setting: Setting): () => void {
	const t = uiT(plugin);
	let disposed = false;

	setting.setName(t('projects_heading'));
	setting.setDesc(t('domains_loading'));
	setting.addButton((btn) => {
		btn.setButtonText(t('projects_manage')).setCta();
		btn.onClick(() => {
			new ProjectsListModal(plugin, { onChanged: () => void load() }).open();
		});
	});

	async function load(): Promise<void> {
		const projects = plugin.foundryRemoteProjectService;
		if (!projects) {
			setting.setDesc(t('projects_empty'));
			return;
		}
		plugin.syncCloudflareSession();
		const res = await projects.list();
		if (disposed) return;
		if (!res.success || !res.data) {
			setting.setDesc(
				res.code === 'unauthenticated'
					? t('projects_empty')
					: t('projects_load_failed', { error: res.error || 'unknown' }),
			);
			return;
		}
		const vaultWorkspaceId = plugin.getWorkspaceId();
		const rows = res.data.filter((p) => isGardenSettingsProject(p, vaultWorkspaceId));
		setting.setDesc(
			rows.length === 0 ? t('projects_empty') : t('projects_overview', { count: rows.length }),
		);

		// Warm domain counts so the manage modal opens faster when Personal+.
		if (canUseCustomDomains(plugin) && plugin.foundryCustomDomainService) {
			void plugin.foundryCustomDomainService.list();
		}
	}

	void load();

	return () => {
		disposed = true;
	};
}

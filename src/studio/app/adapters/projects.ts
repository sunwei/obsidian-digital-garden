import type { AppCardStatus } from '@mdfriday/ui/app-card';
import type FridayPlugin from '../../../main';
import type { ProjectInfo } from '../../../services/project';
import { studioT } from '../i18n';

export type StudioAppItem = {
	id: string;
	name: string;
	url: string;
	published: string;
	previewSrc?: string;
	favorited: boolean;
	status: AppCardStatus;
};

const HIDDEN_PREFIX = '_mdf_';

function formatPublished(plugin: FridayPlugin, value?: number | string): string {
	if (value == null || value === '') return studioT(plugin, 'apps_not_published');
	const date = typeof value === 'number' ? new Date(value) : new Date(value);
	if (Number.isNaN(date.getTime())) return studioT(plugin, 'apps_not_published');
	return studioT(plugin, 'apps_updated', {
		date: date.toLocaleDateString(undefined, {
			month: 'short',
			day: 'numeric'
		})
	});
}

export function mapProjectToApp(plugin: FridayPlugin, project: ProjectInfo): StudioAppItem {
	const updated = project.updatedAt ?? project.createdAt;
	const hasUpdate = updated != null && updated !== '';
	return {
		id: project.name,
		name: project.name,
		url: project.path || project.name,
		published: formatPublished(plugin, updated),
		favorited: false,
		status: hasUpdate ? 'live' : 'local'
	};
}

export async function listStudioApps(plugin: FridayPlugin): Promise<StudioAppItem[]> {
	try {
		const manager = plugin.projectServiceManager;
		if (!manager) {
			console.log('[studio]', 'list-projects', 'projectServiceManager missing');
			return [];
		}
		const projects = await manager.listProjects();
		const visible = projects.filter((p) => p.name && !p.name.startsWith(HIDDEN_PREFIX));
		console.log('[studio]', 'list-projects', visible.length);
		return visible.map((project) => mapProjectToApp(plugin, project));
	} catch (error) {
		console.log('[studio]', 'list-projects-failed', error);
		return [];
	}
}

import type { AppCardStatus } from '@mdfriday/ui/app-card';
import type FridayPlugin from '../../../main';
import type { ProjectInfo } from '../../../services/project';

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

function formatPublished(value?: number | string): string {
	if (value == null || value === '') return 'Not published yet';
	const date = typeof value === 'number' ? new Date(value) : new Date(value);
	if (Number.isNaN(date.getTime())) return 'Not published yet';
	return `Updated ${date.toLocaleDateString(undefined, {
		month: 'short',
		day: 'numeric'
	})}`;
}

export function mapProjectToApp(project: ProjectInfo): StudioAppItem {
	const updated = project.updatedAt ?? project.createdAt;
	const hasUpdate = updated != null && updated !== '';
	return {
		id: project.name,
		name: project.name,
		url: project.path || project.name,
		published: formatPublished(updated),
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
		return visible.map(mapProjectToApp);
	} catch (error) {
		console.log('[studio]', 'list-projects-failed', error);
		return [];
	}
}

import type { AppCardStatus } from '@mdfriday/ui/app-card';
import type FridayPlugin from '../../../main';
import type { ProjectInfo } from '../../../services/project';
import {
	projectPrimaryVaultPath,
	toVaultRelativePath,
	type LocalProjectPathInfo
} from '../../../services/project-path';
import { studioT } from '../i18n';
import { loadStudioProjectContext } from './project-run';

export type StudioAppItem = {
	id: string;
	name: string;
	url: string;
	path: string;
	siteUrl: string;
	published: string;
	previewSrc?: string;
	favorited: boolean;
	status: AppCardStatus;
};

type ListedProject = ProjectInfo & LocalProjectPathInfo;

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

export function vaultRelativeProjectPath(plugin: FridayPlugin, project: ListedProject): string {
	return (
		projectPrimaryVaultPath(plugin, project) ||
		toVaultRelativePath(plugin, project.path) ||
		project.name
	);
}

export function mapProjectToApp(
	plugin: FridayPlugin,
	project: ListedProject,
	siteUrl = ''
): StudioAppItem {
	const updated = project.updatedAt ?? project.createdAt;
	const path = vaultRelativeProjectPath(plugin, project);
	return {
		id: project.name,
		name: project.name,
		url: path,
		path,
		siteUrl,
		published: formatPublished(plugin, updated),
		favorited: false,
		status: siteUrl ? 'live' : 'local'
	};
}

async function listedProject(
	plugin: FridayPlugin,
	project: ListedProject
): Promise<ListedProject> {
	const manager = plugin.projectServiceManager;
	if (!manager) return project;
	if (project.fileLink?.sourcePath || project.contentLinks?.[0]?.sourcePath) return project;
	const info = (await manager.getProjectInfo(project.name)) as ListedProject | null;
	return info ? { ...project, ...info } : project;
}

export async function listStudioApps(plugin: FridayPlugin): Promise<StudioAppItem[]> {
	try {
		const manager = plugin.projectServiceManager;
		if (!manager) {
			console.log('[studio]', 'list-projects', 'projectServiceManager missing');
			return [];
		}
		const projects = (await manager.listProjects()) as ListedProject[];
		const visible = projects.filter((p) => p.name && !p.name.startsWith(HIDDEN_PREFIX));
		console.log('[studio]', 'list-projects', visible.length);
		const previousProject = plugin.currentProjectName;
		try {
			return await Promise.all(
				visible.map(async (project) => {
					const info = await listedProject(plugin, project);
					const ctx = await loadStudioProjectContext(plugin, project.name);
					return mapProjectToApp(plugin, info, ctx.liveUrl);
				})
			);
		} finally {
			plugin.currentProjectName = previousProject;
		}
	} catch (error) {
		console.log('[studio]', 'list-projects-failed', error);
		return [];
	}
}

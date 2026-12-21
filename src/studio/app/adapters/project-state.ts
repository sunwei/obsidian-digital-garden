import type { WorkspaceProjectState } from '@mdfriday/core';
import type FridayPlugin from '../../../main';

async function authToken(plugin: FridayPlugin): Promise<string | null> {
	const auth = await plugin.projectServiceManager?.resolveAuthToken();
	return auth?.token ?? null;
}

export async function readCachedStudioProjectStates(plugin: FridayPlugin): Promise<WorkspaceProjectState[]> {
	const service = plugin.foundryPublishService;
	if (!service || !plugin.absWorkspacePath) return [];
	const result = await service.readWorkspaceProjectStates(plugin.absWorkspacePath);
	return result.data ?? [];
}

export async function loadStudioProjectStates(
	plugin: FridayPlugin,
	options: { force?: boolean } = {}
): Promise<WorkspaceProjectState[]> {
	const service = plugin.foundryPublishService;
	if (!service || !plugin.absWorkspacePath) return [];
	const token = await authToken(plugin);
	const result = await service.getWorkspaceProjectStates(plugin.absWorkspacePath, token, options);
	return result.data ?? [];
}

export async function disableStudioProject(
	plugin: FridayPlugin,
	projectName: string
): Promise<{ ok: boolean; error?: string }> {
	const service = plugin.foundryPublishService;
	if (!service || !plugin.absWorkspacePath) return { ok: false, error: 'Project service is unavailable' };
	const result = await service.disableWorkspaceProject(
		plugin.absWorkspacePath,
		projectName,
		await authToken(plugin)
	);
	return result.success ? { ok: true } : { ok: false, error: result.error };
}

export async function deleteStudioProject(
	plugin: FridayPlugin,
	projectName: string
): Promise<{ ok: boolean; error?: string }> {
	const service = plugin.foundryPublishService;
	if (!service || !plugin.absWorkspacePath) return { ok: false, error: 'Project service is unavailable' };
	const result = await service.deleteWorkspaceProject(
		plugin.absWorkspacePath,
		projectName,
		await authToken(plugin)
	);
	return result.success ? { ok: true } : { ok: false, error: result.error };
}

export async function setStudioProjectFavorite(
	plugin: FridayPlugin,
	projectName: string,
	favorite: boolean
): Promise<{ ok: boolean; error?: string }> {
	const service = plugin.foundryPublishService;
	if (!service || !plugin.absWorkspacePath) return { ok: false, error: 'Project service is unavailable' };
	const result = await service.setWorkspaceProjectFavorite(
		plugin.absWorkspacePath,
		projectName,
		favorite,
		await authToken(plugin)
	);
	return result.success ? { ok: true } : { ok: false, error: result.error };
}
